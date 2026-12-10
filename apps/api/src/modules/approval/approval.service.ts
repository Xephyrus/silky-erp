import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  ApprovalRequestDto,
  DecideApprovalRequestRequest,
  ListApprovalRequestsQuery,
  PageMeta,
} from '@silky/contracts';
import { ApprovalRequestEntity, RoleEntity } from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { RequestContext } from '../../common/request-context.js';
import { HrService } from '../hr/hr.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { ManufacturingService } from '../manufacturing/manufacturing.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { SalesService } from '../sales/sales.service.js';
import { ApprovalWriterService } from './approval-writer.service.js';

@Injectable()
export class ApprovalService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(ApprovalRequestEntity)
    private readonly approvals: Repository<ApprovalRequestEntity>,
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListApprovalRequestsQuery = {},
  ): Promise<{ items: ApprovalRequestDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.approvals
      .createQueryBuilder('ar')
      .where('ar.tenantId = :tenantId', { tenantId });
    if (query.status) {
      this.assertStatus(query.status);
      qb.andWhere('ar.status = :status', { status: query.status });
    }
    if (query.documentType) {
      this.assertDocumentType(query.documentType);
      qb.andWhere('ar.documentType = :documentType', {
        documentType: query.documentType,
      });
    }
    if (query.documentId?.trim()) {
      qb.andWhere('ar.documentId = :documentId', {
        documentId: query.documentId.trim(),
      });
    }
    qb.orderBy('ar.submittedAt', 'DESC').addOrderBy('ar.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    return {
      items: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async get(tenantId: string, id: string): Promise<ApprovalRequestDto> {
    const row = await this.approvals.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('approval.notFound');
    return this.toDto(row);
  }

  async approve(
    tenantId: string,
    id: string,
    input: DecideApprovalRequestRequest = {},
  ): Promise<ApprovalRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ApprovalRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('approval.notFound');
      if (row.status !== ApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          message: 'approval.cannotApproveStatus',
          args: { status: row.status },
        });
      }

      await this.assertApproverRole(tenantId, row.approverRoleId, manager);

      const steps = await this.approvalWriter.resolveApplicableSteps(
        tenantId,
        row.documentType,
        row.documentAmount == null ? null : Number(row.documentAmount),
        manager,
      );
      const hasNext = steps.some((s) => s.stepOrder > row.stepOrder);

      row.status = ApprovalRequestStatus.APPROVED;
      row.decidedByUserId = RequestContext.currentUserId();
      row.decidedAt = new Date();
      row.decisionNote = this.normalizeNote(input.decisionNote);
      await repo.save(row);

      if (hasNext) {
        await this.approvalWriter.createNextPending(tenantId, row, manager);
        return this.toDto(row);
      }

      await this.applyApproved(
        tenantId,
        row.documentType,
        row.documentId,
        manager,
      );
      return this.toDto(row);
    });
  }

  async reject(
    tenantId: string,
    id: string,
    input: DecideApprovalRequestRequest = {},
  ): Promise<ApprovalRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ApprovalRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('approval.notFound');
      if (row.status !== ApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          message: 'approval.cannotRejectStatus',
          args: { status: row.status },
        });
      }

      await this.revertDocument(
        tenantId,
        row.documentType,
        row.documentId,
        manager,
      );

      row.status = ApprovalRequestStatus.REJECTED;
      row.decidedByUserId = RequestContext.currentUserId();
      row.decidedAt = new Date();
      row.decisionNote = this.normalizeNote(input.decisionNote);
      await repo.save(row);
      return this.toDto(row);
    });
  }

  async cancel(
    tenantId: string,
    id: string,
    input: DecideApprovalRequestRequest = {},
  ): Promise<ApprovalRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ApprovalRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('approval.notFound');
      if (row.status !== ApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          message: 'approval.cannotCancelStatus',
          args: { status: row.status },
        });
      }

      await this.revertDocument(
        tenantId,
        row.documentType,
        row.documentId,
        manager,
      );

      row.status = ApprovalRequestStatus.CANCELLED;
      row.decidedByUserId = RequestContext.currentUserId();
      row.decidedAt = new Date();
      row.decisionNote = this.normalizeNote(input.decisionNote);
      await repo.save(row);
      return this.toDto(row);
    });
  }

  private async assertApproverRole(
    tenantId: string,
    approverRoleId: string | null,
    manager: EntityManager,
  ): Promise<void> {
    if (!approverRoleId) return;
    const role = await manager.getRepository(RoleEntity).findOne({
      where: { id: approverRoleId, tenantId },
    });
    if (!role) {
      throw new BadRequestException('approval.roleMissing');
    }
    const actorRoles = RequestContext.current().roles ?? [];
    if (!actorRoles.includes(role.code)) {
      throw new ForbiddenException({
        message: 'approval.requiresRoleApi',
        args: { code: role.code },
      });
    }
  }

  private purchase(): PurchaseService {
    return this.moduleRef.get(PurchaseService, { strict: false });
  }

  private sales(): SalesService {
    return this.moduleRef.get(SalesService, { strict: false });
  }

  private inventory(): InventoryService {
    return this.moduleRef.get(InventoryService, { strict: false });
  }

  private manufacturing(): ManufacturingService {
    return this.moduleRef.get(ManufacturingService, { strict: false });
  }

  private hr(): HrService {
    return this.moduleRef.get(HrService, { strict: false });
  }

  private async applyApproved(
    tenantId: string,
    documentType: ApprovalDocumentType,
    documentId: string,
    manager: EntityManager,
  ): Promise<void> {
    switch (documentType) {
      case ApprovalDocumentType.PURCHASE_ORDER:
        await this.purchase().applyApprovedPurchaseOrder(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_RETURN:
        await this.purchase().applyApprovedPurchaseReturn(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_ORDER:
        await this.sales().applyApprovedSalesOrder(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_RETURN:
        await this.sales().applyApprovedSalesReturn(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.STOCK_TRANSFER:
        await this.inventory().applyApprovedStockTransfer(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.WORK_ORDER:
        await this.manufacturing().applyApprovedWorkOrder(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.LEAVE_REQUEST:
        await this.hr().applyApprovedLeaveRequest(tenantId, documentId, manager);
        return;
      case ApprovalDocumentType.OVERTIME_REQUEST:
        await this.hr().applyApprovedOvertimeRequest(
          tenantId,
          documentId,
          manager,
        );
        return;
      default:
        throw new BadRequestException({
          message: 'approval.unsupportedDocumentType',
          args: { documentType },
        });
    }
  }

  private async revertDocument(
    tenantId: string,
    documentType: ApprovalDocumentType,
    documentId: string,
    manager: EntityManager,
  ): Promise<void> {
    switch (documentType) {
      case ApprovalDocumentType.PURCHASE_ORDER:
        await this.purchase().revertPurchaseOrderApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_RETURN:
        await this.purchase().revertPurchaseReturnApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_ORDER:
        await this.sales().revertSalesOrderApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_RETURN:
        await this.sales().revertSalesReturnApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.STOCK_TRANSFER:
        await this.inventory().revertStockTransferApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.WORK_ORDER:
        await this.manufacturing().revertWorkOrderApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.LEAVE_REQUEST:
        await this.hr().revertLeaveRequestApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.OVERTIME_REQUEST:
        await this.hr().revertOvertimeRequestApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      default:
        throw new BadRequestException({
          message: 'approval.unsupportedDocumentType',
          args: { documentType },
        });
    }
  }

  private assertStatus(status: ApprovalRequestStatus): void {
    if (!Object.values(ApprovalRequestStatus).includes(status)) {
      throw new BadRequestException({
        message: 'approval.invalidStatus',
        args: { status },
      });
    }
  }

  private assertDocumentType(documentType: ApprovalDocumentType): void {
    if (!Object.values(ApprovalDocumentType).includes(documentType)) {
      throw new BadRequestException({
        message: 'approval.invalidDocumentType',
        args: { documentType },
      });
    }
  }

  private normalizeNote(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 500) : null;
  }

  private toDto(row: ApprovalRequestEntity): ApprovalRequestDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      documentType: row.documentType,
      documentId: row.documentId,
      status: row.status,
      comment: row.comment,
      submittedByUserId: row.submittedByUserId,
      submittedAt: row.submittedAt.toISOString(),
      decidedByUserId: row.decidedByUserId,
      decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
      decisionNote: row.decisionNote,
      flowId: row.flowId,
      stepOrder: row.stepOrder,
      stepCount: row.stepCount,
      documentAmount: row.documentAmount,
      approverRoleId: row.approverRoleId,
    };
  }
}
