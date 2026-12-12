import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  ApprovalStepDecisionMode,
} from '@silky/common';
import type {
  ApprovalFlowDto,
  ApprovalFlowStepDto,
  UpsertApprovalFlowRequest,
} from '@silky/contracts';
import {
  ApprovalFlowEntity,
  ApprovalFlowStepEntity,
  ApprovalRequestEntity,
  RoleEntity,
  UserEntity,
} from '@silky/database';
import {
  resolveStepRoleIds,
  resolveStepUserIds,
  serializeIdList,
} from './approval-decision.util.js';

@Injectable()
export class ApprovalFlowService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ApprovalFlowEntity)
    private readonly flows: Repository<ApprovalFlowEntity>,
    @InjectRepository(ApprovalFlowStepEntity)
    private readonly steps: Repository<ApprovalFlowStepEntity>,
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  async list(
    tenantId: string,
    documentType?: ApprovalDocumentType,
  ): Promise<ApprovalFlowDto[]> {
    const where = documentType
      ? { tenantId, documentType }
      : { tenantId };
    const flows = await this.flows.find({
      where,
      order: { documentType: 'ASC' },
    });
    const result: ApprovalFlowDto[] = [];
    for (const flow of flows) {
      result.push(await this.toDto(tenantId, flow));
    }
    return result;
  }

  async getByDocumentType(
    tenantId: string,
    documentType: ApprovalDocumentType,
  ): Promise<ApprovalFlowDto | null> {
    this.assertDocumentType(documentType);
    const flow = await this.flows.findOne({
      where: { tenantId, documentType },
    });
    if (!flow) return null;
    return this.toDto(tenantId, flow);
  }

  async upsert(
    tenantId: string,
    documentType: ApprovalDocumentType,
    input: UpsertApprovalFlowRequest,
  ): Promise<ApprovalFlowDto> {
    this.assertDocumentType(documentType);
    const stepsInput = Array.isArray(input.steps) ? input.steps : [];
    if (stepsInput.length === 0) {
      throw new BadRequestException('approval.stepsRequired');
    }
    const normalized = stepsInput.map((step, index) => {
      const stepOrder = Number(step.stepOrder);
      if (!Number.isInteger(stepOrder) || stepOrder < 1) {
        throw new BadRequestException({
          message: 'approval.stepOrderInvalid',
          args: { index },
        });
      }
      let amountMin: string | null = null;
      if (step.amountMin != null && step.amountMin !== '') {
        const n = Number(step.amountMin);
        if (!Number.isFinite(n) || n < 0) {
          throw new BadRequestException({
            message: 'approval.amountMinInvalid',
            args: { index },
          });
        }
        amountMin = n.toFixed(4);
      }
      const fromList = Array.isArray(step.approverRoleIds)
        ? step.approverRoleIds
            .map((id) => String(id ?? '').trim())
            .filter(Boolean)
        : [];
      const legacy = step.approverRoleId?.trim() || null;
      const roleIds =
        fromList.length > 0 ? [...new Set(fromList)] : legacy ? [legacy] : [];
      const userIds = Array.isArray(step.approverUserIds)
        ? [
            ...new Set(
              step.approverUserIds
                .map((id) => String(id ?? '').trim())
                .filter(Boolean),
            ),
          ]
        : [];
      const rawMode = String(step.decisionMode ?? ApprovalStepDecisionMode.ANY)
        .trim()
        .toUpperCase();
      if (
        rawMode !== ApprovalStepDecisionMode.ANY &&
        rawMode !== ApprovalStepDecisionMode.ALL
      ) {
        throw new BadRequestException({
          message: 'approval.decisionModeInvalid',
          args: { index },
        });
      }
      if (
        rawMode === ApprovalStepDecisionMode.ALL &&
        roleIds.length + userIds.length < 2
      ) {
        throw new BadRequestException({
          message: 'approval.allNeedsMultipleParties',
          args: { index },
        });
      }
      return {
        stepOrder,
        amountMin,
        approverRoleId: roleIds[0] ?? null,
        approverRoleIds: roleIds,
        approverUserIds: userIds,
        decisionMode: rawMode as ApprovalStepDecisionMode,
      };
    });
    const orders = new Set(normalized.map((s) => s.stepOrder));
    if (orders.size !== normalized.length) {
      throw new BadRequestException('approval.stepOrderUnique');
    }
    const allRoleIds = [
      ...new Set(normalized.flatMap((step) => step.approverRoleIds)),
    ];
    for (const roleId of allRoleIds) {
      const role = await this.roles.findOne({
        where: { id: roleId, tenantId },
      });
      if (!role) {
        throw new BadRequestException({
          message: 'approval.approverRoleNotFound',
          args: { roleId },
        });
      }
    }
    const allUserIds = [
      ...new Set(normalized.flatMap((step) => step.approverUserIds)),
    ];
    for (const userId of allUserIds) {
      const user = await this.users.findOne({
        where: { id: userId, tenantId },
      });
      if (!user) {
        throw new BadRequestException({
          message: 'approval.approverUserNotFound',
          args: { userId },
        });
      }
    }

    return this.dataSource.transaction(async (manager) => {
      const flows = manager.getRepository(ApprovalFlowEntity);
      const steps = manager.getRepository(ApprovalFlowStepEntity);
      const requests = manager.getRepository(ApprovalRequestEntity);
      let flow = await flows.findOne({ where: { tenantId, documentType } });

      const pendingQb = requests
        .createQueryBuilder('req')
        .where('req.tenantId = :tenantId', { tenantId })
        .andWhere('req.status = :status', {
          status: ApprovalRequestStatus.PENDING,
        });
      if (flow) {
        pendingQb.andWhere(
          '(req.documentType = :documentType OR req.flowId = :flowId)',
          { documentType, flowId: flow.id },
        );
      } else {
        pendingQb.andWhere('req.documentType = :documentType', {
          documentType,
        });
      }
      const pending = await pendingQb.getOne();
      if (pending) {
        throw new BadRequestException({
          message: 'approval.cannotChangeFlowWhilePending',
          args: { documentType },
        });
      }

      const name =
        input.name?.trim() ||
        flow?.name ||
        `${documentType} approval`;
      const isActive = input.isActive ?? flow?.isActive ?? true;
      if (!flow) {
        flow = await flows.save(
          flows.create({
            tenantId,
            documentType,
            name,
            isActive,
          }),
        );
      } else {
        flow.name = name;
        flow.isActive = isActive;
        flow = await flows.save(flow);
      }
      await steps.delete({ tenantId, flowId: flow.id });
      const sorted = [...normalized].sort((a, b) => a.stepOrder - b.stepOrder);
      await steps.save(
        sorted.map((step) =>
          steps.create({
            tenantId,
            flowId: flow!.id,
            stepOrder: step.stepOrder,
            amountMin: step.amountMin,
            approverRoleId: step.approverRoleId,
            approverRoleIdsJson: serializeIdList(step.approverRoleIds),
            approverUserIdsJson: serializeIdList(step.approverUserIds),
            decisionMode: step.decisionMode,
          }),
        ),
      );
      return this.toDto(
        tenantId,
        flow,
        sorted.map((step) => ({
          stepOrder: step.stepOrder,
          amountMin: step.amountMin,
          approverRoleId: step.approverRoleId,
          approverRoleIds: step.approverRoleIds,
          approverUserIds: step.approverUserIds,
          decisionMode: step.decisionMode,
        })),
      );
    });
  }

  private async toDto(
    tenantId: string,
    flow: ApprovalFlowEntity,
    stepsOverride?: ApprovalFlowStepDto[],
  ): Promise<ApprovalFlowDto> {
    const steps =
      stepsOverride ??
      (
        await this.steps.find({
          where: { tenantId, flowId: flow.id },
          order: { stepOrder: 'ASC' },
        })
      ).map((row) => {
        const roleIds = resolveStepRoleIds({
          approverRoleIdsJson: row.approverRoleIdsJson,
          approverRoleId: row.approverRoleId,
        });
        const userIds = resolveStepUserIds({
          approverUserIdsJson: row.approverUserIdsJson,
        });
        return {
          id: row.id,
          stepOrder: row.stepOrder,
          amountMin: row.amountMin,
          approverRoleId: roleIds[0] ?? row.approverRoleId ?? null,
          approverRoleIds: roleIds,
          approverUserIds: userIds,
          decisionMode:
            row.decisionMode === ApprovalStepDecisionMode.ALL
              ? ApprovalStepDecisionMode.ALL
              : ApprovalStepDecisionMode.ANY,
        };
      });
    return {
      id: flow.id,
      tenantId: flow.tenantId,
      documentType: flow.documentType,
      name: flow.name,
      isActive: flow.isActive,
      steps,
    };
  }

  private assertDocumentType(documentType: string): void {
    if (
      !Object.values(ApprovalDocumentType).includes(
        documentType as ApprovalDocumentType,
      )
    ) {
      throw new BadRequestException({
        message: 'approval.invalidDocumentType',
        args: { documentType },
      });
    }
  }
}
