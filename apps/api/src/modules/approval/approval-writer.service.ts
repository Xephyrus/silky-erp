import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import { ApprovalRequestEntity } from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { RequestContext } from '../../common/request-context.js';

export interface CreatePendingApprovalInput {
  documentType: ApprovalDocumentType;
  documentId: string;
  comment?: string | null;
  submittedByUserId?: string;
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
      throw new BadRequestException(
        'Document already has a pending approval request',
      );
    }
    const submittedByUserId =
      input.submittedByUserId?.trim() ||
      RequestContext.tryCurrent()?.userId ||
      '';
    if (!submittedByUserId) {
      throw new BadRequestException('submittedByUserId is required');
    }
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
    });
    return repo.save(row);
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
    row.decisionNote = this.normalizeNote(decisionNote) ?? 'Cancelled with document';
    await repo.save(row);
  }

  private assertDocumentType(value: string): void {
    if (
      !Object.values(ApprovalDocumentType).includes(
        value as ApprovalDocumentType,
      )
    ) {
      throw new BadRequestException(`Invalid documentType: ${value}`);
    }
  }

  private normalizeNote(value?: string | null): string | null {
    if (value == null) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed.slice(0, 500) : null;
  }
}
