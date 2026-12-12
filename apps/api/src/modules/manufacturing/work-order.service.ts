import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  BomExplosionMode,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesOrderStatus,
  StockMovementType,
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  CreateWorkOrderRequest,
  IssueWorkOrderRequest,
  ListWorkOrdersQuery,
  PageMeta,
  UpdateWorkOrderRequest,
  WorkOrderDto,
  WorkOrderLineDto,
  WorkOrderOperationDto,
} from '@silky/contracts';
import {
  BomEntity,
  EmployeeEntity,
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  StockLevelEntity,
  WorkCenterEntity,
  WorkOrderActionRequestEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { businessTodayIsoDate } from '../../common/business-date.js';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { GlService } from '../finance/gl.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { blendUnitCost, roundUnitCost } from '../inventory/unit-cost.util.js';
import { BomService } from './bom.service.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
} from './bom-explode.util.js';
import { backflushIssueQuantity } from './backflush.util.js';
import { RoutingService } from './routing.service.js';
import {
  countPendingOperations,
  laborCostAmount,
  plannedOperationMinutes,
} from './routing-time.util.js';
import {
  issueLineAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  releaseWipAmount,
  roundWipAmount,
  WIP_MATERIAL_PO_STATUSES,
} from './wo-cost.util.js';
import { workOrderFgRemaining } from './wo-so-peg.util.js';

function rethrowBomExplode(error: unknown): never {
  if (error instanceof BomExplodeError) {
    throw new BadRequestException(
      error.args
        ? { message: error.message, args: error.args }
        : error.message,
    );
  }
  throw error;
}

const OPEN_WORK_ORDER_STATUSES: WorkOrderStatus[] = [
  WorkOrderStatus.DRAFT,
  WorkOrderStatus.PENDING_APPROVAL,
  WorkOrderStatus.RELEASED,
  WorkOrderStatus.IN_PROGRESS,
];

const FIRM_SALES_ORDER_FOR_PEG: SalesOrderStatus[] = [
  SalesOrderStatus.CONFIRMED,
  SalesOrderStatus.PARTIALLY_SHIPPED,
];

function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException({ message: 'manufacturing.workOrder.positiveNumber', args: { field } });
  }
  return Math.round(n * 10000) / 10000;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

@Injectable()
export class WorkOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly approvalWriter: ApprovalWriterService,
    private readonly bomService: BomService,
    private readonly routingService: RoutingService,
    private readonly glService: GlService,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(WorkOrderLineEntity)
    private readonly workOrderLines: Repository<WorkOrderLineEntity>,
    @InjectRepository(WorkOrderOperationEntity)
    private readonly workOrderOps: Repository<WorkOrderOperationEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
  ) {}

  async listWorkOrders(
    tenantId: string,
    query: ListWorkOrdersQuery = {},
  ): Promise<{ items: WorkOrderDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.workOrders
      .createQueryBuilder('wo')
      .where('wo.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (!Object.values(WorkOrderStatus).includes(query.status)) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.invalidStatus', args: { status: query.status } });
      }
      qb.andWhere('wo.status = :status', { status: query.status });
    }
    if (query.itemId) {
      qb.andWhere('wo.itemId = :itemId', { itemId: query.itemId });
    }
    if (query.warehouseId) {
      qb.andWhere('wo.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.search?.trim()) {
      qb.andWhere('LOWER(wo.number) LIKE :search', {
        search: `%${query.search.trim().toLowerCase()}%`,
      });
    }
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('wo.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    return {
      items: await Promise.all(rows.map((row) => this.toWorkOrderDto(row))),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getWorkOrder(tenantId: string, workOrderId: string): Promise<WorkOrderDto> {
    const row = await this.workOrders.findOne({
      where: { id: workOrderId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('manufacturing.workOrder.notFound');
    }
    return this.toWorkOrderDto(row);
  }

  async createWorkOrder(
    tenantId: string,
    input: CreateWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    const bomId = String(input.bomId ?? '').trim();
    if (!bomId) {
      throw new BadRequestException('manufacturing.workOrder.bomIdRequired');
    }
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('manufacturing.workOrder.warehouseIdRequired');
    }
    const plannedQuantity = requirePositiveQty(
      input.plannedQuantity,
      'plannedQuantity',
    );
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const bom = await this.boms.findOne({ where: { id: bomId, tenantId } });
    if (!bom) {
      throw new NotFoundException('manufacturing.bom.notFound');
    }
    if (!bom.isActive) {
      throw new BadRequestException('manufacturing.bom.notActive');
    }
    await this.inventoryService.assertItem(tenantId, bom.itemId);
    const notes = this.normalizeNotes(input.notes);

    return this.dataSource.transaction(async (manager) => {
      const peg = await this.resolveSalesPeg(
        tenantId,
        {
          salesOrderId: input.salesOrderId,
          salesOrderLineId: input.salesOrderLineId,
          warehouseId,
          finishedItemId: bom.itemId,
          plannedQuantity,
        },
        manager,
      );
      const leafLines = await this.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        plannedQuantity,
        bom.explosionMode,
        manager,
      );
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const saved = await workOrders.save(
        workOrders.create({
          tenantId,
          number: nextDocumentNumber('WO'),
          itemId: bom.itemId,
          bomId: bom.id,
          warehouseId,
          salesOrderId: peg.salesOrderId,
          salesOrderLineId: peg.salesOrderLineId,
          status: WorkOrderStatus.DRAFT,
          plannedQuantity: String(plannedQuantity),
          completedQuantity: '0',
          notes,
        }),
      );
      await workOrderLines.save(
        leafLines.map((line) =>
          workOrderLines.create({
            tenantId,
            workOrderId: saved.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
          }),
        ),
      );
      await this.snapshotRoutingOperations(
        tenantId,
        saved.id,
        bom.itemId,
        manager,
      );
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        undefined,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async updateWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UpdateWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    if (
      input.bomId === undefined &&
      input.warehouseId === undefined &&
      input.plannedQuantity === undefined &&
      input.notes === undefined &&
      input.salesOrderId === undefined &&
      input.salesOrderLineId === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (row.status !== WorkOrderStatus.DRAFT) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotUpdateStatus', args: { status: row.status } });
      }

      let bom = await manager.getRepository(BomEntity).findOne({
        where: { id: row.bomId, tenantId },
      });
      if (!bom) {
        throw new NotFoundException('manufacturing.bom.notFound');
      }

      if (input.bomId !== undefined) {
        const bomId = String(input.bomId).trim();
        if (!bomId) {
          throw new BadRequestException('manufacturing.workOrder.bomIdRequired');
        }
        const nextBom = await manager.getRepository(BomEntity).findOne({
          where: { id: bomId, tenantId },
        });
        if (!nextBom) {
          throw new NotFoundException('manufacturing.bom.notFound');
        }
        if (!nextBom.isActive) {
          throw new BadRequestException('manufacturing.bom.notActive');
        }
        await this.inventoryService.assertItem(tenantId, nextBom.itemId);
        bom = nextBom;
        row.bomId = nextBom.id;
        row.itemId = nextBom.itemId;
      }

      if (input.warehouseId !== undefined) {
        const warehouseId = String(input.warehouseId).trim();
        if (!warehouseId) {
          throw new BadRequestException('manufacturing.workOrder.warehouseIdRequired');
        }
        await this.inventoryService.assertFulfillmentWarehouse(
          tenantId,
          warehouseId,
        );
        row.warehouseId = warehouseId;
      }

      if (input.plannedQuantity !== undefined) {
        row.plannedQuantity = String(
          requirePositiveQty(input.plannedQuantity, 'plannedQuantity'),
        );
      }

      if (input.notes !== undefined) {
        row.notes = this.normalizeNotes(input.notes);
      }

      const pegInputSalesOrderId =
        input.salesOrderId !== undefined
          ? input.salesOrderId
          : row.salesOrderId;
      const pegInputSalesOrderLineId =
        input.salesOrderLineId !== undefined
          ? input.salesOrderLineId
          : row.salesOrderLineId;
      const peg = await this.resolveSalesPeg(
        tenantId,
        {
          salesOrderId: pegInputSalesOrderId,
          salesOrderLineId: pegInputSalesOrderLineId,
          warehouseId: row.warehouseId,
          finishedItemId: bom.itemId,
          plannedQuantity: Number(row.plannedQuantity),
          excludeWorkOrderId: row.id,
        },
        manager,
      );
      row.salesOrderId = peg.salesOrderId;
      row.salesOrderLineId = peg.salesOrderLineId;

      const plannedQuantity = Number(row.plannedQuantity);
      const leafLines = await this.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        plannedQuantity,
        bom.explosionMode,
        manager,
      );
      await workOrderLines.delete({ workOrderId: row.id, tenantId });
      await workOrderLines.save(
        leafLines.map((line) =>
          workOrderLines.create({
            tenantId,
            workOrderId: row.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
          }),
        ),
      );
      await this.snapshotRoutingOperations(
        tenantId,
        row.id,
        bom.itemId,
        manager,
      );

      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        undefined,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async deleteWorkOrder(tenantId: string, workOrderId: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (row.status !== WorkOrderStatus.DRAFT) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotDeleteStatus', args: { status: row.status } });
      }
      await workOrderOps.delete({ workOrderId: row.id, tenantId });
      await workOrderLines.delete({ workOrderId: row.id, tenantId });
      await workOrders.remove(row);
    });
  }

  /**
   * Mark a snapshot routing step DONE (posts labor at actual minutes).
   * FG complete requires all ops DONE. Optional employeeId feeds payroll hours.
   */
  async completeWorkOrderOperation(
    tenantId: string,
    workOrderId: string,
    operationId: string,
    input: CompleteWorkOrderOperationRequest = {},
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotCompleteOpStatus',
          args: { status: row.status },
        });
      }
      const op = await findOneForUpdate(manager, workOrderOps, {
        id: operationId,
        tenantId,
        workOrderId: row.id,
      });
      if (!op) {
        throw new NotFoundException('manufacturing.workOrder.operationNotFound');
      }
      if (op.status === WorkOrderOperationStatus.DONE) {
        return this.toWorkOrderDto(
          row,
          manager.getRepository(WorkOrderLineEntity),
          undefined,
          manager.getRepository(WorkOrderOperationEntity),
        );
      }

      const plannedMinutes = plannedOperationMinutes({
        setupMinutes: Number(op.setupMinutes),
        runMinutesPerUnit: Number(op.runMinutesPerUnit),
        plannedQuantity: Number(row.plannedQuantity),
      });
      let actualMinutes = plannedMinutes;
      if (input.actualMinutes !== undefined && input.actualMinutes !== null) {
        const raw = Number(input.actualMinutes);
        if (!Number.isFinite(raw) || raw < 0) {
          throw new BadRequestException({
            message: 'manufacturing.workCenter.rateNonNegative',
            args: { field: 'actualMinutes' },
          });
        }
        actualMinutes = round4(raw);
      }
      let employeeId: string | null = null;
      if (input.employeeId != null && String(input.employeeId).trim()) {
        employeeId = String(input.employeeId).trim();
        const emp = await this.employees.findOne({
          where: { id: employeeId, tenantId },
        });
        if (!emp) {
          throw new NotFoundException('hr.employee.notFound');
        }
      }

      op.status = WorkOrderOperationStatus.DONE;
      op.actualMinutes = String(actualMinutes);
      op.employeeId = employeeId;
      op.completedAt = businessTodayIsoDate();
      await workOrderOps.save(op);

      const laborAmount = laborCostAmount({
        plannedMinutes: actualMinutes,
        laborRatePerHour: Number(op.laborRatePerHour ?? 0),
      });
      if (laborAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        const sourceId = nextGlEventSourceId(row.id, nextSeq);
        await this.glService.postWorkOrderLabor(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId,
            amount: laborAmount,
            operationName: op.name,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(
          roundWipAmount(Number(row.wipAmount ?? 0) + laborAmount),
        );
      }

      if (row.status === WorkOrderStatus.RELEASED) {
        row.status = WorkOrderStatus.IN_PROGRESS;
      }
      await workOrders.save(row);
      return this.toWorkOrderDto(
        row,
        manager.getRepository(WorkOrderLineEntity),
        undefined,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async submitWorkOrder(
    tenantId: string,
    workOrderId: string,
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (row.status !== WorkOrderStatus.DRAFT) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotSubmitStatus', args: { status: row.status } });
      }
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('manufacturing.workOrder.noLines');
      }
      row.status = WorkOrderStatus.PENDING_APPROVAL;
      const saved = await workOrders.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.WORK_ORDER,
          documentId: saved.id,
          documentAmount: null,
        },
        manager,
      );
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /** Direct release is disabled; use submit + approval. */
  async releaseWorkOrder(
    _tenantId: string,
    _workOrderId: string,
  ): Promise<WorkOrderDto> {
    throw new BadRequestException('manufacturing.workOrder.releaseDisabled');
  }

  async applyApprovedWorkOrder(
    tenantId: string,
    workOrderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const workOrders = manager.getRepository(WorkOrderEntity);
    const workOrderLines = manager.getRepository(WorkOrderLineEntity);
    const row = await findOneForUpdate(manager, workOrders, {
      id: workOrderId,
      tenantId,
    });
    if (!row) {
      throw new NotFoundException('manufacturing.workOrder.notFound');
    }
    if (row.status !== WorkOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({ message: 'manufacturing.workOrder.cannotApproveStatus', args: { status: row.status } });
    }
    const lines = await workOrderLines.find({
      where: { workOrderId: row.id, tenantId },
    });
    if (lines.length === 0) {
      throw new BadRequestException('manufacturing.workOrder.noLines');
    }
    row.status = WorkOrderStatus.RELEASED;
    await workOrders.save(row);
  }

  async revertWorkOrderApproval(
    tenantId: string,
    workOrderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const workOrders = manager.getRepository(WorkOrderEntity);
    const row = await findOneForUpdate(manager, workOrders, {
      id: workOrderId,
      tenantId,
    });
    if (!row) {
      throw new NotFoundException('manufacturing.workOrder.notFound');
    }
    if (row.status !== WorkOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({ message: 'manufacturing.workOrder.cannotRevertStatus', args: { status: row.status } });
    }
    row.status = WorkOrderStatus.DRAFT;
    await workOrders.save(row);
  }

  async issueWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: IssueWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('manufacturing.workOrder.issueLinesRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotIssueStatus', args: { status: row.status } });
      }
      const requestKey = this.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.hasActionRequest(
          manager,
          tenantId,
          row.id,
          'issue',
          requestKey,
        ))
      ) {
        return this.toWorkOrderDto(
          row,
          workOrderLines,
          undefined,
          manager.getRepository(WorkOrderOperationEntity),
        );
      }

      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const issueQtys: Array<{ itemId: string; quantity: number }> = [];

      for (const [index, entry] of input.lines.entries()) {
        const label = `lines[${index}]`;
        const workOrderLineId = String(entry.workOrderLineId ?? '').trim();
        if (!workOrderLineId) {
          throw new BadRequestException({ message: 'manufacturing.workOrder.lineIdRequired', args: { label } });
        }
        if (seen.has(workOrderLineId)) {
          throw new BadRequestException({ message: 'manufacturing.workOrder.duplicateLine', args: { workOrderLineId } });
        }
        seen.add(workOrderLineId);
        const line = lineMap.get(workOrderLineId);
        if (!line) {
          throw new BadRequestException({ message: 'manufacturing.workOrder.lineNotOnDoc', args: { workOrderLineId } });
        }
        const qty = requirePositiveQty(entry.quantity, `${label}.quantity`);
        const required = Number(line.requiredQuantity);
        const issued = Number(line.issuedQuantity);
        const remaining = round4(required - issued);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({ message: 'manufacturing.workOrder.issueExceedsRemaining', args: { qty, remaining, workOrderLineId } });
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.componentItemId,
          warehouseId: row.warehouseId,
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'work_order',
          referenceId: row.id,
          reason: `WO issue ${row.number}`,
          manager,
        });
        line.issuedQuantity = String(round4(issued + qty));
        issueQtys.push({ itemId: line.componentItemId, quantity: qty });
      }

      await workOrderLines.save(lines);
      await this.postIssueWipGl(tenantId, row, issueQtys, manager);
      row.status = WorkOrderStatus.IN_PROGRESS;
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.recordActionRequest(
          manager,
          tenantId,
          saved.id,
          'issue',
          requestKey,
        );
      }
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = Boolean(input.backflush);

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      const requestKey = this.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.hasActionRequest(
          manager,
          tenantId,
          row.id,
          'complete',
          requestKey,
        ))
      ) {
        return this.toWorkOrderDto(
          row,
          workOrderLines,
          undefined,
          workOrderOps,
        );
      }
      if (
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotCompleteStatus', args: { status: row.status } });
      }

      const planned = Number(row.plannedQuantity);
      const completed = Number(row.completedQuantity);
      const remaining = round4(planned - completed);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.completeExceedsPlanned', args: { qty, remaining } });
      }

      const completedAfter = round4(completed + qty);
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      const ops = await workOrderOps.find({
        where: { workOrderId: row.id, tenantId },
        select: ['status'],
      });
      const pendingOps = countPendingOperations(ops);
      if (pendingOps > 0) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.operationsPending',
          args: { pending: pendingOps },
        });
      }

      if (backflush) {
        const backflushQtys: Array<{ itemId: string; quantity: number }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            completedAfter,
          });
          if (shortfall <= 0) continue;
          await this.inventoryService.adjustStock({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            type: StockMovementType.OUTBOUND,
            referenceType: 'work_order',
            referenceId: row.id,
            reason: `WO backflush ${row.number}`,
            manager,
          });
          line.issuedQuantity = String(round4(issued + shortfall));
          backflushQtys.push({
            itemId: line.componentItemId,
            quantity: shortfall,
          });
        }
        await workOrderLines.save(lines);
        await this.postIssueWipGl(tenantId, row, backflushQtys, manager);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * completedAfter) / planned);
          if (issued + 1e-9 < needed) {
            throw new BadRequestException({
              message: 'manufacturing.workOrder.insufficientIssued',
              args: {
                componentItemId: line.componentItemId,
                needed,
                issued,
              },
            });
          }
        }
      }

      await this.inventoryService.adjustStock({
        tenantId,
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        type: StockMovementType.INBOUND,
        referenceType: 'work_order',
        referenceId: row.id,
        reason: `WO complete ${row.number}`,
        manager,
      });

      const released = await this.postCompleteWipGl(tenantId, row, {
        plannedQuantity: planned,
        completedBefore: completed,
        completeQty: qty,
      }, manager);
      if (released > 0) {
        await this.applyManufactureUnitCost(
          tenantId,
          row.itemId,
          qty,
          released,
          manager,
        );
      }

      row.completedQuantity = String(completedAfter);
      row.status =
        completedAfter + 1e-9 >= planned
          ? WorkOrderStatus.COMPLETED
          : WorkOrderStatus.IN_PROGRESS;
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.recordActionRequest(
          manager,
          tenantId,
          saved.id,
          'complete',
          requestKey,
        );
      }
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async cancelWorkOrder(
    tenantId: string,
    workOrderId: string,
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.DRAFT &&
        row.status !== WorkOrderStatus.PENDING_APPROVAL &&
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotCancelStatus', args: { status: row.status } });
      }
      if (Number(row.completedQuantity) > 0) {
        throw new BadRequestException(
          'manufacturing.workOrder.cannotCancelCompleted',
        );
      }
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      if (row.status === WorkOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.WORK_ORDER,
          row.id,
          manager,
        );
      }
      for (const line of lines) {
        const issued = Number(line.issuedQuantity);
        if (!(issued > 0)) continue;
        await this.inventoryService.reversePriorOutbound({
          tenantId,
          itemId: line.componentItemId,
          warehouseId: row.warehouseId,
          quantity: issued,
          outboundReferenceType: 'work_order',
          reverseReferenceType: 'work_order_cancel',
          referenceId: row.id,
          reason: `WO cancel ${row.number}`,
          manager,
        });
        line.issuedQuantity = '0';
      }
      await workOrderLines.save(lines);

      const ops = await manager.getRepository(WorkOrderOperationEntity).find({
        where: { workOrderId: row.id, tenantId },
      });
      const laborWip = roundWipAmount(
        ops
          .filter((op) => op.status === WorkOrderOperationStatus.DONE)
          .reduce(
            (sum, op) =>
              sum +
              laborCostAmount({
                plannedMinutes: Number(op.actualMinutes ?? 0),
                laborRatePerHour: Number(op.laborRatePerHour ?? 0),
              }),
            0,
          ),
      );
      const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
      const laborAmount = roundWipAmount(Math.min(laborWip, wipAmount));
      const materialAmount = roundWipAmount(wipAmount - laborAmount);
      if (wipAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderCancelWip(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            materialAmount,
            laborAmount,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = '0';
      }
      row.status = WorkOrderStatus.CANCELLED;
      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /** Used by inventory item delete guard. */
  static get openStatuses(): WorkOrderStatus[] {
    return OPEN_WORK_ORDER_STATUSES;
  }

  private async explodeLeafRequirements(
    tenantId: string,
    finishedItemId: string,
    plannedQuantity: number,
    explosionMode: BomExplosionMode | null | undefined,
    manager: EntityManager,
  ): Promise<Array<{ itemId: string; quantity: number }>> {
    const mode = explosionMode ?? BomExplosionMode.LEAF;
    const graph = await this.bomService.loadActiveBomGraph(tenantId, manager);
    try {
      const leaves = explodeBomToLeaves(
        graph,
        finishedItemId,
        plannedQuantity,
        mode,
      );
      if (leaves.length === 0) {
        throw new BadRequestException('manufacturing.bom.explodeEmpty');
      }
      return leaves;
    } catch (error) {
      rethrowBomExplode(error);
      throw error;
    }
  }

  private normalizeNotes(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 200) {
      throw new BadRequestException('manufacturing.workOrder.notesMax');
    }
    return trimmed;
  }

  /**
   * Resolve optional SO line peg. Both ids required together; clears when both empty.
   * When manager is provided, locks the sales order line before re-checking open qty
   * (Postgres pessimistic write; sqlite falls back to plain find).
   */
  private async resolveSalesPeg(
    tenantId: string,
    input: {
      salesOrderId?: string | null;
      salesOrderLineId?: string | null;
      warehouseId: string;
      finishedItemId: string;
      plannedQuantity: number;
      excludeWorkOrderId?: string;
    },
    manager?: EntityManager,
  ): Promise<{ salesOrderId: string | null; salesOrderLineId: string | null }> {
    const salesOrderId =
      input.salesOrderId == null ? '' : String(input.salesOrderId).trim();
    const salesOrderLineId =
      input.salesOrderLineId == null
        ? ''
        : String(input.salesOrderLineId).trim();
    if (!salesOrderId && !salesOrderLineId) {
      return { salesOrderId: null, salesOrderLineId: null };
    }
    if (!salesOrderId || !salesOrderLineId) {
      throw new BadRequestException('manufacturing.workOrder.pegBothRequired');
    }

    const orders = manager
      ? manager.getRepository(SalesOrderEntity)
      : this.salesOrders;
    const lines = manager
      ? manager.getRepository(SalesOrderLineEntity)
      : this.salesOrderLines;
    const workOrders = manager
      ? manager.getRepository(WorkOrderEntity)
      : this.workOrders;

    const order = manager
      ? await findOneForUpdate(manager, orders, { id: salesOrderId, tenantId })
      : await orders.findOne({ where: { id: salesOrderId, tenantId } });
    if (!order) {
      throw new NotFoundException('manufacturing.workOrder.salesOrderNotFound');
    }
    if (
      !FIRM_SALES_ORDER_FOR_PEG.includes(order.status as SalesOrderStatus)
    ) {
      throw new BadRequestException({
        message: 'manufacturing.workOrder.salesOrderNotFirm',
        args: { status: order.status },
      });
    }
    if (!order.warehouseId || order.warehouseId !== input.warehouseId) {
      throw new BadRequestException(
        'manufacturing.workOrder.salesOrderWarehouseMismatch',
      );
    }

    const line = manager
      ? await findOneForUpdate(manager, lines, {
          id: salesOrderLineId,
          tenantId,
          salesOrderId,
        })
      : await lines.findOne({
          where: { id: salesOrderLineId, tenantId, salesOrderId },
        });
    if (!line) {
      throw new NotFoundException(
        'manufacturing.workOrder.salesOrderLineNotFound',
      );
    }
    if (line.itemId !== input.finishedItemId) {
      throw new BadRequestException(
        'manufacturing.workOrder.pegItemMismatch',
      );
    }

    const lineOpen =
      Number(line.quantity) - Number(line.shippedQuantity);
    if (!Number.isFinite(lineOpen) || lineOpen <= 1e-9) {
      throw new BadRequestException(
        'manufacturing.workOrder.salesOrderLineNoOpen',
      );
    }

    const pegged = await workOrders.find({
      where: {
        tenantId,
        salesOrderLineId,
        status: In(OPEN_WORK_ORDER_STATUSES),
        ...(input.excludeWorkOrderId
          ? { id: Not(input.excludeWorkOrderId) }
          : {}),
      },
      select: ['plannedQuantity', 'completedQuantity'],
    });
    const alreadyPegged = pegged.reduce(
      (sum, row) =>
        sum +
        workOrderFgRemaining(row.plannedQuantity, row.completedQuantity),
      0,
    );
    const available = round4(lineOpen - alreadyPegged);
    if (input.plannedQuantity > available + 1e-9) {
      throw new BadRequestException({
        message: 'manufacturing.workOrder.pegExceedsOpen',
        args: { available, planned: input.plannedQuantity },
      });
    }

    return { salesOrderId, salesOrderLineId };
  }

  /**
   * Replace WO operation snapshots from the FG's active routing (if any).
   */
  private async snapshotRoutingOperations(
    tenantId: string,
    workOrderId: string,
    finishedItemId: string,
    manager: EntityManager,
  ): Promise<void> {
    const opsRepo = manager.getRepository(WorkOrderOperationEntity);
    await opsRepo.delete({ tenantId, workOrderId });
    const routing = await this.routingService.findActiveRoutingForItem(
      tenantId,
      finishedItemId,
      manager,
    );
    if (!routing) {
      return;
    }
    const steps = await this.routingService.listOperationsForRouting(
      tenantId,
      routing.id,
      manager,
    );
    if (steps.length === 0) {
      return;
    }
    const centerIds = [...new Set(steps.map((step) => step.workCenterId))];
    const centers = await manager.getRepository(WorkCenterEntity).find({
      where: { tenantId, id: In(centerIds) },
    });
    const centerById = new Map(centers.map((row) => [row.id, row]));
    await opsRepo.save(
      steps.map((step) => {
        const center = centerById.get(step.workCenterId);
        return opsRepo.create({
          tenantId,
          workOrderId,
          sequence: step.sequence,
          workCenterId: step.workCenterId,
          workCenterCode: center?.code ?? step.workCenterId,
          name: step.name,
          setupMinutes: String(step.setupMinutes),
          runMinutesPerUnit: String(step.runMinutesPerUnit),
          laborRatePerHour: String(Number(center?.laborRatePerHour ?? 0)),
          status: WorkOrderOperationStatus.PENDING,
        });
      }),
    );
  }

  /**
   * Capitalize issued materials: Dr 1403 / Cr 6401 at last firm PO unit price.
   * Missing/non-positive price → 0 for that qty (skip material WIP GL).
   * Mutates row.wipAmount / row.glEventSeq when amount > 0.
   */
  private async postIssueWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    issueQtys: Array<{ itemId: string; quantity: number }>,
    manager: EntityManager,
  ): Promise<void> {
    if (issueQtys.length === 0) return;
    const prices = await this.resolveLastPurchaseUnitPrices(
      tenantId,
      issueQtys.map((row) => row.itemId),
      manager,
    );
    let amount = 0;
    for (const entry of issueQtys) {
      amount = roundWipAmount(
        amount +
          issueLineAmount(entry.quantity, prices.get(entry.itemId) ?? 0),
      );
    }
    if (!(amount > 0)) return;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postWorkOrderIssue(
      tenantId,
      {
        workOrderId: row.id,
        number: row.number,
        sourceId,
        amount,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(
      roundWipAmount(Number(row.wipAmount ?? 0) + amount),
    );
  }

  /**
   * Transfer WIP into FG: Dr 1405 / Cr 1403.
   * Mutates row.wipAmount / row.glEventSeq when release > 0.
   * @returns released amount (0 when skipped).
   */
  private async postCompleteWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    input: {
      plannedQuantity: number;
      completedBefore: number;
      completeQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      completedBefore: input.completedBefore,
      completeQty: input.completeQty,
    });
    if (!(release > 0)) return 0;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postWorkOrderComplete(
      tenantId,
      {
        workOrderId: row.id,
        number: row.number,
        sourceId,
        amount: release,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(
      roundWipAmount(Math.max(0, Number(row.wipAmount ?? 0) - release)),
    );
    return release;
  }

  /**
   * Blend FG inventory unit cost after manufacture receipt (for ship COGS).
   * priorQty = on-hand after inbound − completeQty.
   */
  private async applyManufactureUnitCost(
    tenantId: string,
    itemId: string,
    completeQty: number,
    releaseAmount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(completeQty > 0) || !(releaseAmount > 0)) return;
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) return;
    const levels = await manager.getRepository(StockLevelEntity).find({
      where: { tenantId, itemId },
      select: ['quantity'],
    });
    const onHandAfter = roundUnitCost(
      levels.reduce((sum, row) => sum + Number(row.quantity), 0),
    );
    const priorQty = roundUnitCost(Math.max(0, onHandAfter - completeQty));
    item.unitCost = String(
      blendUnitCost({
        priorQty,
        priorUnitCost: Number(item.unitCost ?? 0),
        addQty: completeQty,
        addAmount: releaseAmount,
      }),
    );
    await items.save(item);
  }

  private normalizeIdempotencyKey(raw?: string): string | null {
    const key = String(raw ?? '').trim();
    if (!key) return null;
    if (key.length > 120) {
      throw new BadRequestException(
        'manufacturing.workOrder.idempotencyKeyTooLong',
      );
    }
    return key;
  }

  private async hasActionRequest(
    manager: EntityManager,
    tenantId: string,
    workOrderId: string,
    action: string,
    requestKey: string,
  ): Promise<boolean> {
    const row = await manager
      .getRepository(WorkOrderActionRequestEntity)
      .findOne({
        where: { tenantId, workOrderId, action, requestKey },
      });
    return Boolean(row);
  }

  private async recordActionRequest(
    manager: EntityManager,
    tenantId: string,
    workOrderId: string,
    action: string,
    requestKey: string,
  ): Promise<void> {
    const repo = manager.getRepository(WorkOrderActionRequestEntity);
    await repo.save(
      repo.create({ tenantId, workOrderId, action, requestKey }),
    );
  }

  /** Latest firm PO unit price per item (SUBMITTED / partial / received). */
  private async resolveLastPurchaseUnitPrices(
    tenantId: string,
    itemIds: string[],
    manager: EntityManager,
  ): Promise<Map<string, number>> {
    const unique = [...new Set(itemIds.map((id) => String(id).trim()).filter(Boolean))];
    if (unique.length === 0) {
      return new Map();
    }
    const lines = await manager
      .getRepository(PurchaseOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(
        PurchaseOrderEntity,
        'po',
        'po.id = line.purchaseOrderId AND po.tenantId = line.tenantId',
      )
      .select('line.itemId', 'itemId')
      .addSelect('line.unitPrice', 'unitPrice')
      .addSelect('po.createdAt', 'poCreatedAt')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.itemId IN (:...itemIds)', { itemIds: unique })
      .andWhere('po.status IN (:...firmStatuses)', {
        firmStatuses: WIP_MATERIAL_PO_STATUSES,
      })
      .getRawMany<{
        itemId: string;
        unitPrice: string | number;
        poCreatedAt: Date | string;
      }>();

    return pickLatestPurchaseUnitPrices(
      lines.map((row) => ({
        itemId: row.itemId,
        unitPrice: Number(row.unitPrice),
        poCreatedAt: row.poCreatedAt,
      })),
    );
  }

  private async toWorkOrderDto(
    row: WorkOrderEntity,
    linesRepo?: Repository<WorkOrderLineEntity>,
    lines?: WorkOrderLineEntity[],
    opsRepo?: Repository<WorkOrderOperationEntity>,
  ): Promise<WorkOrderDto> {
    const resolved =
      lines ??
      (await (linesRepo ?? this.workOrderLines).find({
        where: { workOrderId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    const ops = await (opsRepo ?? this.workOrderOps).find({
      where: { workOrderId: row.id, tenantId: row.tenantId },
      order: { sequence: 'ASC' },
    });
    const plannedQuantity = Number(row.plannedQuantity);
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      itemId: row.itemId,
      bomId: row.bomId,
      warehouseId: row.warehouseId,
      salesOrderId: row.salesOrderId ?? null,
      salesOrderLineId: row.salesOrderLineId ?? null,
      status: row.status,
      plannedQuantity,
      completedQuantity: Number(row.completedQuantity),
      wipAmount: Number(row.wipAmount ?? 0),
      notes: row.notes,
      lines: resolved.map((line) => this.toWorkOrderLineDto(line)),
      operations: ops.map((op) =>
        this.toWorkOrderOperationDto(op, plannedQuantity),
      ),
    };
  }

  private toWorkOrderLineDto(line: WorkOrderLineEntity): WorkOrderLineDto {
    return {
      id: line.id,
      componentItemId: line.componentItemId,
      requiredQuantity: Number(line.requiredQuantity),
      issuedQuantity: Number(line.issuedQuantity),
    };
  }

  private toWorkOrderOperationDto(
    op: WorkOrderOperationEntity,
    plannedQuantity: number,
  ): WorkOrderOperationDto {
    const setupMinutes = Number(op.setupMinutes);
    const runMinutesPerUnit = Number(op.runMinutesPerUnit);
    const laborRatePerHour = Number(op.laborRatePerHour ?? 0);
    const plannedMinutes = plannedOperationMinutes({
      setupMinutes,
      runMinutesPerUnit,
      plannedQuantity,
    });
    const actualMinutes =
      op.actualMinutes == null || op.actualMinutes === ''
        ? null
        : Number(op.actualMinutes);
    const billableMinutes =
      actualMinutes != null && Number.isFinite(actualMinutes)
        ? actualMinutes
        : plannedMinutes;
    return {
      id: op.id,
      sequence: op.sequence,
      workCenterId: op.workCenterId,
      workCenterCode: op.workCenterCode,
      name: op.name,
      setupMinutes,
      runMinutesPerUnit,
      laborRatePerHour,
      plannedMinutes,
      actualMinutes:
        actualMinutes != null && Number.isFinite(actualMinutes)
          ? actualMinutes
          : null,
      employeeId: op.employeeId ?? null,
      completedAt: op.completedAt ?? null,
      scheduledDate: op.scheduledDate ?? null,
      laborAmount: laborCostAmount({
        plannedMinutes: billableMinutes,
        laborRatePerHour,
      }),
      status: op.status,
    };
  }
}
