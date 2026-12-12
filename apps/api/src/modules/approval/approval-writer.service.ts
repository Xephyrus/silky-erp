import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  ApprovalStepDecisionMode,
} from '@silky/common';
import {
  ApprovalFlowEntity,
  ApprovalFlowStepEntity,
  ApprovalRequestEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { RequestContext } from '../../common/request-context.js';
import {
  resolveStepRoleIds,
  resolveStepUserIds,
  serializeIdList,
} from './approval-decision.util.js';

export interface CreatePendingApprovalInput {
  documentType: ApprovalDocumentType;
  documentId: string;
  comment?: string | null;
  submittedByUserId?: string;
  /** Monetary total for threshold filtering; null for transfer/WO. */
  documentAmount?: number | null;
}

interface ResolvedStep {
  flowId: string | null;
  stepOrder: number;
  stepCount: number;
  documentAmount: string | null;
  approverRoleId: string | null;
  requiredRoleIds: string[];
  requiredUserIds: string[];
  decisionMode: ApprovalStepDecisionMode;
}

/**
 * Lightweight writer used by domain services to open/cancel PENDING rows.
 * Kept separate from ApprovalService so domain modules do not import facade-heavy
 * approval.service.ts (avoids ESM circular init with InventoryService).
 */
@Injectable()
export class ApprovalWriterService {
  async createPending(
    tenantId: string,
    input: CreatePendingApprovalInput,
    manager: EntityManager,
  ): Promise<ApprovalRequestEntity> {
    this.assertDocumentType(input.documentType);
    const amount =
      input.documentAmount == null || !Number.isFinite(Number(input.documentAmount))
        ? null
        : Math.round(Number(input.documentAmount) * 10000) / 10000;
    const resolved = await this.resolveFirstStep(
      tenantId,
      input.documentType,
      amount,
      manager,
    );
    return this.insertPending(tenantId, input, resolved, manager);
  }

  /**
   * Open the next PENDING step after a prior step was APPROVED (same document).
   */
  async createNextPending(
    tenantId: string,
    prior: ApprovalRequestEntity,
    manager: EntityManager,
  ): Promise<ApprovalRequestEntity> {
    const amount =
      prior.documentAmount == null ? null : Number(prior.documentAmount);
    const steps = await this.resolveApplicableSteps(
      tenantId,
      prior.documentType,
      amount,
      manager,
    );
    const next = steps.find((s) => s.stepOrder > prior.stepOrder);
    if (!next) {
      throw new BadRequestException('approval.noFurtherSteps');
    }
    return this.insertPending(
      tenantId,
      {
        documentType: prior.documentType,
        documentId: prior.documentId,
        comment: prior.comment,
        submittedByUserId: prior.submittedByUserId,
        documentAmount: amount,
      },
      {
        flowId: next.flowId,
        stepOrder: next.stepOrder,
        stepCount: steps.length,
        documentAmount: prior.documentAmount,
        approverRoleId: next.approverRoleId,
        requiredRoleIds: next.requiredRoleIds,
        requiredUserIds: next.requiredUserIds,
        decisionMode: next.decisionMode,
      },
      manager,
    );
  }

  async cancelPendingForDocument(
    tenantId: string,
    documentType: ApprovalDocumentType,
    documentId: string,
    manager: EntityManager,
    decisionNote?: string | null,
  ): Promise<void> {
    const repo = manager.getRepository(ApprovalRequestEntity);
    const row = await repo.findOne({
      where: {
        tenantId,
        documentType,
        documentId,
        status: ApprovalRequestStatus.PENDING,
      },
    });
    if (!row) return;
    row.status = ApprovalRequestStatus.CANCELLED;
    row.decidedByUserId = RequestContext.tryCurrent()?.userId ?? null;
    row.decidedAt = new Date();
    row.decisionNote =
      this.normalizeNote(decisionNote) ?? 'Cancelled with document';
    await repo.save(row);
  }

  async resolveApplicableSteps(
    tenantId: string,
    documentType: ApprovalDocumentType,
    documentAmount: number | null,
    manager: EntityManager,
  ): Promise<
    Array<{
      flowId: string | null;
      stepOrder: number;
      amountMin: string | null;
      approverRoleId: string | null;
      requiredRoleIds: string[];
      requiredUserIds: string[];
      decisionMode: ApprovalStepDecisionMode;
    }>
  > {
    const flows = manager.getRepository(ApprovalFlowEntity);
    const flow = await flows.findOne({
      where: { tenantId, documentType },
    });
    if (!flow) {
      return [
        {
          flowId: null,
          stepOrder: 1,
          amountMin: null,
          approverRoleId: null,
          requiredRoleIds: [],
          requiredUserIds: [],
          decisionMode: ApprovalStepDecisionMode.ANY,
        },
      ];
    }
    if (!flow.isActive) {
      // A disabled flow must not silently become an unrestricted one-step
      // approval that any user holding approval_request:update can pass.
      throw new BadRequestException('approval.flowInactive');
    }
    const stepRepo = manager.getRepository(ApprovalFlowStepEntity);
    const rows = await stepRepo.find({
      where: { tenantId, flowId: flow.id },
      order: { stepOrder: 'ASC' },
    });
    const filtered = rows.filter((step) => {
      if (step.amountMin == null || step.amountMin === '') {
        return true;
      }
      if (documentAmount == null) {
        return false;
      }
      return documentAmount + 1e-9 >= Number(step.amountMin);
    });
    if (filtered.length === 0) {
      throw new BadRequestException('approval.noApplicableStep');
    }
    return filtered.map((step) => {
      const requiredRoleIds = resolveStepRoleIds({
        approverRoleIdsJson: step.approverRoleIdsJson,
        approverRoleId: step.approverRoleId,
      });
      const requiredUserIds = resolveStepUserIds({
        approverUserIdsJson: step.approverUserIdsJson,
      });
      return {
        flowId: flow.id,
        stepOrder: step.stepOrder,
        amountMin: step.amountMin,
        approverRoleId: requiredRoleIds[0] ?? step.approverRoleId ?? null,
        requiredRoleIds,
        requiredUserIds,
        decisionMode:
          step.decisionMode === ApprovalStepDecisionMode.ALL
            ? ApprovalStepDecisionMode.ALL
            : ApprovalStepDecisionMode.ANY,
      };
    });
  }

  private async resolveFirstStep(
    tenantId: string,
    documentType: ApprovalDocumentType,
    documentAmount: number | null,
    manager: EntityManager,
  ): Promise<ResolvedStep> {
    const steps = await this.resolveApplicableSteps(
      tenantId,
      documentType,
      documentAmount,
      manager,
    );
    const first = steps[0]!;
    return {
      flowId: first.flowId,
      stepOrder: first.stepOrder,
      stepCount: steps.length,
      documentAmount: documentAmount == null ? null : String(documentAmount),
      approverRoleId: first.approverRoleId,
      requiredRoleIds: first.requiredRoleIds,
      requiredUserIds: first.requiredUserIds,
      decisionMode: first.decisionMode,
    };
  }

  private async insertPending(
    tenantId: string,
    input: CreatePendingApprovalInput,
    resolved: ResolvedStep,
    manager: EntityManager,
  ): Promise<ApprovalRequestEntity> {
    const repo = manager.getRepository(ApprovalRequestEntity);
    const existing = await repo.findOne({
      where: {
        tenantId,
        documentType: input.documentType,
        documentId: input.documentId,
        status: ApprovalRequestStatus.PENDING,
      },
    });
    if (existing) {
      throw new BadRequestException('approval.pendingExists');
    }
    const submittedByUserId =
      input.submittedByUserId?.trim() ||
      RequestContext.tryCurrent()?.userId ||
      '';
    if (!submittedByUserId) {
      throw new BadRequestException('approval.submittedByRequired');
    }
    const amountStr =
      resolved.documentAmount == null
        ? null
        : Number(resolved.documentAmount).toFixed(4);
    const row = repo.create({
      tenantId,
      number: nextDocumentNumber('APR'),
      documentType: input.documentType,
      documentId: input.documentId,
      status: ApprovalRequestStatus.PENDING,
      comment: this.normalizeNote(input.comment),
      submittedByUserId,
      submittedAt: new Date(),
      decidedByUserId: null,
      decidedAt: null,
      decisionNote: null,
      flowId: resolved.flowId,
      stepOrder: resolved.stepOrder,
      stepCount: resolved.stepCount,
      documentAmount: amountStr,
      approverRoleId: resolved.approverRoleId,
      requiredRoleIdsJson: serializeIdList(resolved.requiredRoleIds),
      requiredUserIdsJson: serializeIdList(resolved.requiredUserIds),
      decisionMode: resolved.decisionMode,
    });
    return repo.save(row);
  }

  private assertDocumentType(value: string): void {
    if (
      !Object.values(ApprovalDocumentType).includes(
        value as ApprovalDocumentType,
      )
    ) {
      throw new BadRequestException({
        message: 'approval.invalidDocumentType',
        args: { documentType: value },
      });
    }
  }

  private normalizeNote(value?: string | null): string | null {
    if (value == null) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed.slice(0, 500) : null;
  }
}
