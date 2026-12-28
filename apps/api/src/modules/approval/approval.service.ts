import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  ApprovalStepDecisionMode,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  ApprovalDecisionDto,
  ApprovalRequestDto,
  DecideApprovalRequestRequest,
  ListApprovalRequestsQuery,
  PageMeta,
} from '@silky/contracts';
import {
  ApprovalDecisionEntity,
  ApprovalRequestEntity,
  RoleEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { RequestContext } from '../../common/request-context.js';
import { FinanceService } from '../finance/finance.service.js';
import { GlService } from '../finance/gl/gl.service.js';
import { HrService } from '../hr/hr.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { ManufacturingService } from '../manufacturing/manufacturing.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { SalesService } from '../sales/sales.service.js';
import {
  isStepComplete,
  parseRoleIdsJson,
  pendingRoleIds,
  pendingUserIds,
} from './approval-decision.util.js';
import { ApprovalWriterService } from './approval-writer.service.js';

@Injectable()
export class ApprovalService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(ApprovalRequestEntity)
    private readonly approvals: Repository<ApprovalRequestEntity>,
    @InjectRepository(ApprovalDecisionEntity)
    private readonly decisions: Repository<ApprovalDecisionEntity>,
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
    const decisionsByRequest = await this.loadDecisionsByRequest(
      tenantId,
      rows.map((row) => row.id),
    );
    const actorUserId = RequestContext.currentUserId();
    const actorRoleIds = await this.resolveActorRoleIds(tenantId, this.roles);
    return {
      items: rows.map((row) =>
        this.toDto(
          row,
          decisionsByRequest.get(row.id) ?? [],
          this.canActorDecide(
            row,
            decisionsByRequest.get(row.id) ?? [],
            actorUserId,
            actorRoleIds,
          ),
        ),
      ),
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
    const decisions = await this.decisions.find({
      where: { tenantId, requestId: id },
      order: { decidedAt: 'ASC' },
    });
    const actorUserId = RequestContext.currentUserId();
    const actorRoleIds = await this.resolveActorRoleIds(tenantId, this.roles);
    return this.toDto(
      row,
      decisions,
      this.canActorDecide(row, decisions, actorUserId, actorRoleIds),
    );
  }

  async approve(
    tenantId: string,
    id: string,
    input: DecideApprovalRequestRequest = {},
  ): Promise<ApprovalRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ApprovalRequestEntity);
      const decisionsRepo = manager.getRepository(ApprovalDecisionEntity);
      const rolesRepo = manager.getRepository(RoleEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('approval.notFound');
      if (row.status !== ApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          message: 'approval.cannotApproveStatus',
          args: { status: row.status },
        });
      }

      const actorUserId = RequestContext.currentUserId();
      const note = this.normalizeNote(input.decisionNote);
      const requiredRoleIds = parseRoleIdsJson(row.requiredRoleIdsJson);
      const requiredUserIds = parseRoleIdsJson(row.requiredUserIdsJson);
      if (requiredRoleIds.length === 0 && row.approverRoleId) {
        requiredRoleIds.push(row.approverRoleId);
      }
      const mode =
        row.decisionMode === ApprovalStepDecisionMode.ALL
          ? ApprovalStepDecisionMode.ALL
          : ApprovalStepDecisionMode.ANY;

      const existing = await decisionsRepo.find({
        where: { tenantId, requestId: row.id },
        order: { decidedAt: 'ASC' },
      });
      const satisfiedRoleIds = existing
        .map((d) => d.roleId)
        .filter((rid): rid is string => Boolean(rid));
      const satisfiedUserIds = requiredUserIds.filter((uid) =>
        existing.some((d) => d.userId === uid),
      );

      const actorRoleIds = await this.resolveActorRoleIds(
        tenantId,
        rolesRepo,
      );

      const now = new Date();
      const newVotes: ApprovalDecisionEntity[] = [];
      const unrestricted =
        requiredRoleIds.length === 0 && requiredUserIds.length === 0;

      if (unrestricted) {
        if (existing.some((d) => d.userId === actorUserId && d.roleId == null)) {
          throw new BadRequestException('approval.alreadyVoted');
        }
        newVotes.push(
          decisionsRepo.create({
            tenantId,
            requestId: row.id,
            userId: actorUserId,
            roleId: null,
            decidedAt: now,
            decisionNote: note,
          }),
        );
      } else {
        const pendingRoles = requiredRoleIds.filter(
          (roleId) =>
            actorRoleIds.includes(roleId) && !satisfiedRoleIds.includes(roleId),
        );
        const canVoteAsUser =
          requiredUserIds.includes(actorUserId) &&
          !satisfiedUserIds.includes(actorUserId);

        if (mode === ApprovalStepDecisionMode.ANY) {
          if (pendingRoles.length > 0) {
            newVotes.push(
              decisionsRepo.create({
                tenantId,
                requestId: row.id,
                userId: actorUserId,
                roleId: pendingRoles[0]!,
                decidedAt: now,
                decisionNote: note,
              }),
            );
          } else if (canVoteAsUser) {
            newVotes.push(
              decisionsRepo.create({
                tenantId,
                requestId: row.id,
                userId: actorUserId,
                roleId: null,
                decidedAt: now,
                decisionNote: note,
              }),
            );
          } else {
            throw new ForbiddenException('approval.requiresPendingParty');
          }
        } else {
          // ALL: one natural person can only contribute one vote. A person who
          // happens to hold two roles must not satisfy two-party countersign
          // in a single request.
          if (existing.some((decision) => decision.userId === actorUserId)) {
            throw new BadRequestException('approval.alreadyVoted');
          }
          if (canVoteAsUser) {
            newVotes.push(
              decisionsRepo.create({
                tenantId,
                requestId: row.id,
                userId: actorUserId,
                roleId: null,
                decidedAt: now,
                decisionNote: note,
              }),
            );
          } else if (pendingRoles.length > 0) {
            newVotes.push(
              decisionsRepo.create({
                tenantId,
                requestId: row.id,
                userId: actorUserId,
                roleId: pendingRoles[0]!,
                decidedAt: now,
                decisionNote: note,
              }),
            );
          } else {
            throw new ForbiddenException('approval.requiresPendingParty');
          }
        }
      }

      await decisionsRepo.save(newVotes);
      const allDecisions = [...existing, ...newVotes];
      const nextSatisfiedRoles = allDecisions
        .map((d) => d.roleId)
        .filter((rid): rid is string => Boolean(rid));
      const nextSatisfiedUsers = requiredUserIds.filter((uid) =>
        allDecisions.some((d) => d.userId === uid),
      );
      const complete = isStepComplete({
        mode,
        requiredRoleIds,
        satisfiedRoleIds: nextSatisfiedRoles,
        requiredUserIds,
        satisfiedUserIds: nextSatisfiedUsers,
        decisionCount: allDecisions.length,
      });

      row.decidedByUserId = actorUserId;
      row.decidedAt = now;
      if (note !== null) {
        row.decisionNote = note;
      }

      if (!complete) {
        await repo.save(row);
        return this.toDto(row, allDecisions);
      }

      row.status = ApprovalRequestStatus.APPROVED;
      await repo.save(row);

      const steps = await this.approvalWriter.resolveApplicableSteps(
        tenantId,
        row.documentType,
        row.documentAmount == null ? null : Number(row.documentAmount),
        manager,
      );
      const hasNext = steps.some((s) => s.stepOrder > row.stepOrder);
      if (hasNext) {
        await this.approvalWriter.createNextPending(tenantId, row, manager);
        return this.toDto(row, allDecisions);
      }

      await this.applyApproved(
        tenantId,
        row.documentType,
        row.documentId,
        manager,
      );
      return this.toDto(row, allDecisions);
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
      await this.assertCanDecidePending(
        tenantId,
        row,
        manager,
        false,
      );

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
      const decisions = await manager.getRepository(ApprovalDecisionEntity).find({
        where: { tenantId, requestId: row.id },
        order: { decidedAt: 'ASC' },
      });
      return this.toDto(row, decisions);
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
      await this.assertCanDecidePending(
        tenantId,
        row,
        manager,
        true,
      );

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
      const decisions = await manager.getRepository(ApprovalDecisionEntity).find({
        where: { tenantId, requestId: row.id },
        order: { decidedAt: 'ASC' },
      });
      return this.toDto(row, decisions);
    });
  }

  private async assertCanDecidePending(
    tenantId: string,
    row: ApprovalRequestEntity,
    manager: EntityManager,
    allowSubmitter: boolean,
  ): Promise<void> {
    const actorUserId = RequestContext.currentUserId();
    if (allowSubmitter && row.submittedByUserId === actorUserId) {
      return;
    }
    const requiredRoleIds = parseRoleIdsJson(row.requiredRoleIdsJson);
    const requiredUserIds = parseRoleIdsJson(row.requiredUserIdsJson);
    if (requiredRoleIds.length === 0 && row.approverRoleId) {
      requiredRoleIds.push(row.approverRoleId);
    }
    // Legacy/unconfigured requests intentionally allow any updater.
    if (requiredRoleIds.length === 0 && requiredUserIds.length === 0) {
      return;
    }
    if (requiredUserIds.includes(actorUserId)) {
      return;
    }
    const actorRoleIds = await this.resolveActorRoleIds(
      tenantId,
      manager.getRepository(RoleEntity),
    );
    if (actorRoleIds.some((roleId) => requiredRoleIds.includes(roleId))) {
      return;
    }
    throw new ForbiddenException('approval.notAllowedToDecide');
  }

  private canActorDecide(
    row: ApprovalRequestEntity,
    decisions: ApprovalDecisionEntity[],
    actorUserId: string,
    actorRoleIds: string[],
  ): boolean {
    if (row.status !== ApprovalRequestStatus.PENDING) return false;
    const requiredRoleIds = parseRoleIdsJson(row.requiredRoleIdsJson);
    const requiredUserIds = parseRoleIdsJson(row.requiredUserIdsJson);
    if (requiredRoleIds.length === 0 && row.approverRoleId) {
      requiredRoleIds.push(row.approverRoleId);
    }
    if (requiredRoleIds.length === 0 && requiredUserIds.length === 0) {
      return !decisions.some((decision) => decision.userId === actorUserId);
    }
    const satisfiedRoleIds = decisions
      .map((decision) => decision.roleId)
      .filter((roleId): roleId is string => Boolean(roleId));
    const pendingRoles = pendingRoleIds(requiredRoleIds, satisfiedRoleIds);
    const pendingUsers = pendingUserIds(
      requiredUserIds,
      requiredUserIds.filter((userId) =>
        decisions.some((decision) => decision.userId === userId),
      ),
    );
    if (
      row.decisionMode === ApprovalStepDecisionMode.ALL &&
      decisions.some((decision) => decision.userId === actorUserId)
    ) {
      return false;
    }
    return (
      pendingUsers.includes(actorUserId) ||
      actorRoleIds.some((roleId) => pendingRoles.includes(roleId))
    );
  }

  private async resolveActorRoleIds(
    tenantId: string,
    rolesRepo: Repository<RoleEntity>,
  ): Promise<string[]> {
    const codes = RequestContext.current().roles ?? [];
    if (codes.length === 0) return [];
    const rows = await rolesRepo.find({
      where: { tenantId, code: In(codes) },
    });
    return rows.map((row) => row.id);
  }

  private async loadDecisionsByRequest(
    tenantId: string,
    requestIds: string[],
  ): Promise<Map<string, ApprovalDecisionEntity[]>> {
    const map = new Map<string, ApprovalDecisionEntity[]>();
    if (requestIds.length === 0) return map;
    const rows = await this.decisions.find({
      where: { tenantId, requestId: In(requestIds) },
      order: { decidedAt: 'ASC' },
    });
    for (const row of rows) {
      const list = map.get(row.requestId) ?? [];
      list.push(row);
      map.set(row.requestId, list);
    }
    return map;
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

  private finance(): FinanceService {
    return this.moduleRef.get(FinanceService, { strict: false });
  }

  private gl(): GlService {
    return this.moduleRef.get(GlService, { strict: false });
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
      case ApprovalDocumentType.SUBCONTRACT_ORDER:
        await this.manufacturing().applyApprovedSubcontractOrder(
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
      case ApprovalDocumentType.GL_JOURNAL:
        await this.gl().applyApprovedGlJournal(tenantId, documentId, manager);
        return;
      case ApprovalDocumentType.SALES_INVOICE:
        await this.finance().applyApprovedSalesInvoice(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_INVOICE:
        await this.finance().applyApprovedPurchaseInvoice(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_CREDIT_NOTE:
        await this.finance().applyApprovedSalesCreditNote(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_DEBIT_NOTE:
        await this.finance().applyApprovedPurchaseDebitNote(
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
      case ApprovalDocumentType.SUBCONTRACT_ORDER:
        await this.manufacturing().revertSubcontractOrderApproval(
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
      case ApprovalDocumentType.GL_JOURNAL:
        await this.gl().revertGlJournalApproval(tenantId, documentId, manager);
        return;
      case ApprovalDocumentType.SALES_INVOICE:
        await this.finance().revertSalesInvoiceApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_INVOICE:
        await this.finance().revertPurchaseInvoiceApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.SALES_CREDIT_NOTE:
        await this.finance().revertSalesCreditNoteApproval(
          tenantId,
          documentId,
          manager,
        );
        return;
      case ApprovalDocumentType.PURCHASE_DEBIT_NOTE:
        await this.finance().revertPurchaseDebitNoteApproval(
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

  private toDecisionDto(row: ApprovalDecisionEntity): ApprovalDecisionDto {
    return {
      id: row.id,
      userId: row.userId,
      roleId: row.roleId,
      decidedAt: row.decidedAt.toISOString(),
      decisionNote: row.decisionNote,
    };
  }

  private toDto(
    row: ApprovalRequestEntity,
    decisions: ApprovalDecisionEntity[],
    canDecide?: boolean,
  ): ApprovalRequestDto {
    const requiredRoleIds = parseRoleIdsJson(row.requiredRoleIdsJson);
    const requiredUserIds = parseRoleIdsJson(row.requiredUserIdsJson);
    const satisfiedRoles = decisions
      .map((d) => d.roleId)
      .filter((rid): rid is string => Boolean(rid));
    const satisfiedUsers = requiredUserIds.filter((uid) =>
      decisions.some((d) => d.userId === uid),
    );
    const mode =
      row.decisionMode === ApprovalStepDecisionMode.ALL
        ? ApprovalStepDecisionMode.ALL
        : ApprovalStepDecisionMode.ANY;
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
      requiredRoleIds,
      requiredUserIds,
      decisionMode: mode,
      decisions: decisions.map((d) => this.toDecisionDto(d)),
      pendingRoleIds:
        row.status === ApprovalRequestStatus.PENDING
          ? pendingRoleIds(requiredRoleIds, satisfiedRoles)
          : [],
      pendingUserIds:
        row.status === ApprovalRequestStatus.PENDING
          ? pendingUserIds(requiredUserIds, satisfiedUsers)
          : [],
      canDecide,
    };
  }
}
