import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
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
} from '@silky/database';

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
      const approverRoleId = step.approverRoleId?.trim() || null;
      return { stepOrder, amountMin, approverRoleId };
    });
    const orders = new Set(normalized.map((s) => s.stepOrder));
    if (orders.size !== normalized.length) {
      throw new BadRequestException('approval.stepOrderUnique');
    }
    for (const step of normalized) {
      if (step.approverRoleId) {
        const role = await this.roles.findOne({
          where: { id: step.approverRoleId, tenantId },
        });
        if (!role) {
          throw new BadRequestException({
            message: 'approval.approverRoleNotFound',
            args: { roleId: step.approverRoleId },
          });
        }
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
          }),
        ),
      );
      return this.toDto(tenantId, flow, sorted);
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
      ).map((row) => ({
        id: row.id,
        stepOrder: row.stepOrder,
        amountMin: row.amountMin,
        approverRoleId: row.approverRoleId,
      }));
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
