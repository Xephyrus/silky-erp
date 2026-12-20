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
  LotStatus,
  MAX_PAGE_SIZE,
  QualityInspectionSourceType,
  SalesOrderStatus,
  SerialNumberSourceType,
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
  ScrapWorkOrderRequest,
  UnissueWorkOrderRequest,
  UpdateWorkOrderRequest,
  WorkOrderDto,
  WorkOrderKitStatusDto,
  WorkOrderLineDto,
  WorkOrderOperationDto,
} from '@silky/contracts';
import {
  BomEntity,
  EmployeeEntity,
  ItemEntity,
  LotEntity,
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
import { parseBooleanFlag } from './boolean-input.util.js';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';
import { parseScheduledSegments } from './capacity.util.js';
import { evaluateKitStatus } from './kit-status.util.js';
import { RoutingService } from './routing.service.js';
import {
  countPendingOperations,
  laborCostAmount,
  plannedOperationMinutes,
} from './routing-time.util.js';
import {
  addIssuedWipCostLayer,
  allocateWipReversalAmounts,
  issueLineAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  planIssuedWipReversal,
  releaseWipAmount,
  roundWipAmount,
  settleIssuedWipReversal,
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
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
  ) {}

  async getKitStatus(
    tenantId: string,
    workOrderId: string,
  ): Promise<WorkOrderKitStatusDto> {
    const row = await this.workOrders.findOne({
      where: { id: workOrderId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('manufacturing.workOrder.notFound');
    }
    const lines = await this.workOrderLines.find({
      where: { workOrderId: row.id, tenantId },
      order: { id: 'ASC' },
    });
    return this.buildKitStatusDto(tenantId, row, lines);
  }

  async lockKit(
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
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotLockKitStatus',
          args: { status: row.status },
        });
      }
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      for (const line of lines) {
        const required = Number(line.requiredQuantity);
        const issued = Number(line.issuedQuantity);
        const reserved = Number(line.reservedQuantity ?? 0);
        const need = round4(Math.max(0, required - issued - reserved));
        if (!(need > 0)) continue;
        await this.inventoryService.reserveStock({
          tenantId,
          itemId: line.componentItemId,
          warehouseId: row.warehouseId,
          quantity: need,
          manager,
        });
        line.reservedQuantity = String(round4(reserved + need));
      }
      row.kitLocked = true;
      await workOrderLines.save(lines);
      await workOrders.save(row);
      return this.toWorkOrderDto(
        row,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  async unlockKit(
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
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUnlockKitStatus',
          args: { status: row.status },
        });
      }
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      await this.releaseAllLineReservations(tenantId, row, lines, manager);
      row.kitLocked = false;
      await workOrderLines.save(lines);
      await workOrders.save(row);
      return this.toWorkOrderDto(
        row,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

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
    const workOrderIds = rows.map((row) => row.id);
    const [allLines, allOps] = await Promise.all([
      workOrderIds.length === 0
        ? Promise.resolve([] as WorkOrderLineEntity[])
        : this.workOrderLines.find({
            where: { tenantId, workOrderId: In(workOrderIds) },
            order: { createdAt: 'ASC' },
          }),
      workOrderIds.length === 0
        ? Promise.resolve([] as WorkOrderOperationEntity[])
        : this.workOrderOps.find({
            where: { tenantId, workOrderId: In(workOrderIds) },
            order: { sequence: 'ASC' },
          }),
    ]);
    const linesByWoId = new Map<string, WorkOrderLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesByWoId.get(line.workOrderId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByWoId.set(line.workOrderId, [line]);
      }
    }
    const opsByWoId = new Map<string, WorkOrderOperationEntity[]>();
    for (const op of allOps) {
      const bucket = opsByWoId.get(op.workOrderId);
      if (bucket) {
        bucket.push(op);
      } else {
        opsByWoId.set(op.workOrderId, [op]);
      }
    }
    return {
      items: await Promise.all(
        rows.map((row) =>
          this.toWorkOrderDto(
            row,
            undefined,
            linesByWoId.get(row.id) ?? [],
            undefined,
            opsByWoId.get(row.id) ?? [],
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
    const dueDate = this.normalizeDueDate(input.dueDate);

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
          dueDate,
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
            issuedWipAmount: '0',
            reservedQuantity: '0',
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
      input.dueDate === undefined &&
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

      if (input.dueDate !== undefined) {
        row.dueDate = this.normalizeDueDate(input.dueDate);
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
            issuedWipAmount: '0',
            reservedQuantity: '0',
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

  /**
   * Reverse a DONE routing step: clear report fields and reverse labor WIP.
   * Allowed only before FG complete/scrap.
   */
  async uncompleteWorkOrderOperation(
    tenantId: string,
    workOrderId: string,
    operationId: string,
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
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
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUncompleteOpStatus',
          args: { status: row.status },
        });
      }
      if (
        Number(row.completedQuantity) > 1e-9 ||
        Number(row.scrapedQuantity ?? 0) > 1e-9
      ) {
        throw new BadRequestException(
          'manufacturing.workOrder.cannotUncompleteOpAfterComplete',
        );
      }

      const op = await findOneForUpdate(manager, workOrderOps, {
        id: operationId,
        tenantId,
        workOrderId: row.id,
      });
      if (!op) {
        throw new NotFoundException('manufacturing.workOrder.operationNotFound');
      }
      if (op.status !== WorkOrderOperationStatus.DONE) {
        return this.toWorkOrderDto(
          row,
          workOrderLines,
          undefined,
          workOrderOps,
        );
      }

      const laborAmount = laborCostAmount({
        plannedMinutes: Number(op.actualMinutes ?? 0),
        laborRatePerHour: Number(op.laborRatePerHour ?? 0),
      });
      const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
      const reverseAmount = roundWipAmount(
        Math.min(laborAmount, Math.max(0, wipAmount)),
      );
      if (reverseAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderLaborReverse(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: reverseAmount,
            operationName: op.name,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(roundWipAmount(wipAmount - reverseAmount));
      }

      op.status = WorkOrderOperationStatus.PENDING;
      op.actualMinutes = null;
      op.employeeId = null;
      op.completedAt = null;
      await workOrderOps.save(op);

      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
        select: ['issuedQuantity'],
      });
      const anyIssued = lines.some((line) => Number(line.issuedQuantity) > 1e-9);
      const remainingOps = await workOrderOps.find({
        where: { workOrderId: row.id, tenantId },
        select: ['id', 'status'],
      });
      const anyDoneOp = remainingOps.some(
        (entry) =>
          entry.id !== op.id &&
          entry.status === WorkOrderOperationStatus.DONE,
      );
      row.status =
        !anyIssued && !anyDoneOp
          ? WorkOrderStatus.RELEASED
          : WorkOrderStatus.IN_PROGRESS;
      await workOrders.save(row);
      return this.toWorkOrderDto(row, workOrderLines, undefined, workOrderOps);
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
      if (parseBooleanFlag(input.requireKit, 'requireKit')) {
        const kit = await this.buildKitStatusDto(
          tenantId,
          row,
          lines,
          manager,
        );
        if (!kit.ready) {
          throw new BadRequestException('manufacturing.workOrder.kitNotReady');
        }
      }
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const issueEntries: Array<{
        line: WorkOrderLineEntity;
        quantity: number;
      }> = [];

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

        await this.consumeLineReservation(
          tenantId,
          row,
          line,
          qty,
          manager,
        );
        // Consume the selected serials first, then deduct stock from the exact
        // bin/lot slices those serials live in (not an unrelated FIFO slice).
        const serialAllocations =
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            serialNumbers: entry.serialNumbers,
            sourceType: SerialNumberSourceType.WORK_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
        if (serialAllocations.length > 0) {
          for (const allocation of serialAllocations) {
            await this.inventoryService.adjustStock({
              tenantId,
              itemId: line.componentItemId,
              warehouseId: row.warehouseId,
              binId: allocation.binId,
              lotCode: allocation.lotCode,
              quantity: allocation.quantity,
              type: StockMovementType.OUTBOUND,
              referenceType: 'work_order',
              referenceId: row.id,
              reason: `WO issue ${row.number}`,
              manager,
            });
          }
        } else {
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
        }
        line.issuedQuantity = String(round4(issued + qty));
        issueEntries.push({ line, quantity: qty });
      }

      await this.postIssueWipGl(tenantId, row, issueEntries, manager);
      await workOrderLines.save(lines);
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

  /**
   * Return previously issued components (SO-unship style) before any
   * complete/scrap. Restores serials, reverses stock + material WIP.
   */
  async unissueWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UnissueWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException(
        'manufacturing.workOrder.unissueLinesRequired',
      );
    }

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
      if (
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUnissueStatus',
          args: { status: row.status },
        });
      }
      if (
        Number(row.completedQuantity) > 1e-9 ||
        Number(row.scrapedQuantity ?? 0) > 1e-9
      ) {
        throw new BadRequestException(
          'manufacturing.workOrder.cannotUnissueAfterComplete',
        );
      }

      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const unissueEntries: Array<{
        line: WorkOrderLineEntity;
        quantity: number;
        issuedBefore: number;
      }> = [];

      for (const [index, entry] of input.lines.entries()) {
        const label = `lines[${index}]`;
        const workOrderLineId = String(entry.workOrderLineId ?? '').trim();
        if (!workOrderLineId) {
          throw new BadRequestException({
            message: 'manufacturing.workOrder.lineIdRequired',
            args: { label },
          });
        }
        if (seen.has(workOrderLineId)) {
          throw new BadRequestException({
            message: 'manufacturing.workOrder.duplicateLine',
            args: { workOrderLineId },
          });
        }
        seen.add(workOrderLineId);
        const line = lineMap.get(workOrderLineId);
        if (!line) {
          throw new BadRequestException({
            message: 'manufacturing.workOrder.lineNotOnDoc',
            args: { workOrderLineId },
          });
        }
        const qty = requirePositiveQty(entry.quantity, `${label}.quantity`);
        const issued = Number(line.issuedQuantity);
        if (qty > issued + 1e-9) {
          throw new BadRequestException({
            message: 'manufacturing.workOrder.unissueExceedsIssued',
            args: { qty, issued, workOrderLineId },
          });
        }

        // Restore serials first and reverse stock on those exact bin/lot
        // slices (issue deducted from serial locations; LIFO alone can miss).
        const serialSlices =
          await this.inventoryService.restoreSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            serialNumbers: entry.serialNumbers,
            sourceType: SerialNumberSourceType.WORK_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
        let restoredSlices: Array<{
          binId: string;
          lotCode: string;
          quantity: number;
        }> = [];
        if (serialSlices.length > 0) {
          for (const slice of serialSlices) {
            const part = await this.inventoryService.reversePriorOutbound({
              tenantId,
              itemId: line.componentItemId,
              warehouseId: row.warehouseId,
              quantity: slice.quantity,
              outboundReferenceType: 'work_order',
              reverseReferenceType: 'work_order_unissue',
              referenceId: row.id,
              reason: `WO unissue ${row.number}`,
              manager,
              binId: slice.binId,
              lotCode: slice.lotCode,
            });
            restoredSlices.push(...part);
          }
        } else {
          restoredSlices = await this.inventoryService.reversePriorOutbound({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            outboundReferenceType: 'work_order',
            reverseReferenceType: 'work_order_unissue',
            referenceId: row.id,
            reason: `WO unissue ${row.number}`,
            manager,
          });
        }
        line.issuedQuantity = String(round4(issued - qty));
        // Soft kit-lock: re-hold returned ATP on the same slices (SO unship style).
        if (row.kitLocked) {
          await this.reReserveUnissueSlices(
            tenantId,
            row,
            line,
            restoredSlices,
            manager,
          );
        }
        unissueEntries.push({ line, quantity: qty, issuedBefore: issued });
      }

      await this.postUnissueWipGl(tenantId, row, unissueEntries, manager);
      await workOrderLines.save(lines);

      const anyIssued = lines.some((line) => Number(line.issuedQuantity) > 1e-9);
      const ops = await workOrderOps.find({
        where: { workOrderId: row.id, tenantId },
        select: ['status'],
      });
      const anyDoneOp = ops.some(
        (op) => op.status === WorkOrderOperationStatus.DONE,
      );
      if (!anyIssued && !anyDoneOp) {
        row.status = WorkOrderStatus.RELEASED;
      } else {
        row.status = WorkOrderStatus.IN_PROGRESS;
      }

      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(saved, workOrderLines, lines, workOrderOps);
    });
  }

  async completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = parseBooleanFlag(input.backflush, 'backflush');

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
      const scraped = Number(row.scrapedQuantity ?? 0);
      const remaining = round4(planned - completed - scraped);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({ message: 'manufacturing.workOrder.completeExceedsPlanned', args: { qty, remaining } });
      }

      const completedAfter = round4(completed + qty);
      const accountedAfter = round4(completedAfter + scraped);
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
        const backflushEntries: Array<{
          line: WorkOrderLineEntity;
          quantity: number;
        }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            accountedAfter,
          });
          if (shortfall <= 0) continue;
          await this.consumeLineReservation(
            tenantId,
            row,
            line,
            shortfall,
            manager,
          );
          // Backflush has no serial codes; serialTracked components reject here.
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            sourceType: SerialNumberSourceType.WORK_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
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
          backflushEntries.push({ line, quantity: shortfall });
        }
        await this.postIssueWipGl(tenantId, row, backflushEntries, manager);
        await workOrderLines.save(lines);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * accountedAfter) / planned);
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
        serialNumbers: input.serialNumbers,
        manager,
      });
      await this.inventoryService.holdQualityAfterInbound(tenantId, {
        warehouseId: row.warehouseId,
        itemId: row.itemId,
        quantity: qty,
        sourceType: QualityInspectionSourceType.WORK_ORDER,
        sourceId: row.id,
        serialNumbers: input.serialNumbers,
        manager,
      });

      const released = await this.postCompleteWipGl(tenantId, row, {
        plannedQuantity: planned,
        accountedBefore: round4(completed + scraped),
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
        accountedAfter + 1e-9 >= planned
          ? WorkOrderStatus.COMPLETED
          : WorkOrderStatus.IN_PROGRESS;
      // Drop leftover kit locks so COMPLETED WOs cannot pin ATP forever
      // (unlockKit only allows RELEASED/IN_PROGRESS).
      if (row.status === WorkOrderStatus.COMPLETED) {
        await this.releaseAllLineReservations(tenantId, row, lines, manager);
        row.kitLocked = false;
      }
      await workOrderLines.save(lines);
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

  /**
   * Scrap planned FG qty: ensure component issue coverage (optional backflush),
   * write off proportional WIP to expense (no FG inbound).
   */
  async scrapWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: ScrapWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = parseBooleanFlag(input.backflush, 'backflush');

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
      const requestKey = this.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.hasActionRequest(
          manager,
          tenantId,
          row.id,
          'scrap',
          requestKey,
        ))
      ) {
        return this.toWorkOrderDto(row, workOrderLines);
      }
      if (
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotScrapStatus',
          args: { status: row.status },
        });
      }

      const planned = Number(row.plannedQuantity);
      const completed = Number(row.completedQuantity);
      const scraped = Number(row.scrapedQuantity ?? 0);
      const remaining = round4(planned - completed - scraped);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.scrapExceedsRemaining',
          args: { qty, remaining },
        });
      }

      const scrapedAfter = round4(scraped + qty);
      const accountedAfter = round4(completed + scrapedAfter);
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });

      if (backflush) {
        const backflushEntries: Array<{
          line: WorkOrderLineEntity;
          quantity: number;
        }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            accountedAfter,
          });
          if (shortfall <= 0) continue;
          await this.consumeLineReservation(
            tenantId,
            row,
            line,
            shortfall,
            manager,
          );
          // Backflush has no serial codes; serialTracked components reject here.
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            sourceType: SerialNumberSourceType.WORK_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
          await this.inventoryService.adjustStock({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            type: StockMovementType.OUTBOUND,
            referenceType: 'work_order',
            referenceId: row.id,
            reason: `WO scrap backflush ${row.number}`,
            manager,
          });
          line.issuedQuantity = String(round4(issued + shortfall));
          backflushEntries.push({ line, quantity: shortfall });
        }
        await this.postIssueWipGl(tenantId, row, backflushEntries, manager);
        await workOrderLines.save(lines);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * accountedAfter) / planned);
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

      await this.postScrapWipGl(
        tenantId,
        row,
        {
          plannedQuantity: planned,
          accountedBefore: round4(completed + scraped),
          scrapQty: qty,
        },
        manager,
      );

      row.scrapedQuantity = String(scrapedAfter);
      if (input.notes !== undefined) {
        row.notes = this.normalizeNotes(input.notes);
      }
      row.status =
        accountedAfter + 1e-9 >= planned
          ? WorkOrderStatus.COMPLETED
          : WorkOrderStatus.IN_PROGRESS;
      if (row.status === WorkOrderStatus.COMPLETED) {
        await this.releaseAllLineReservations(tenantId, row, lines, manager);
        row.kitLocked = false;
      }
      await workOrderLines.save(lines);
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.recordActionRequest(
          manager,
          tenantId,
          saved.id,
          'scrap',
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
      if (Number(row.completedQuantity) > 0 || Number(row.scrapedQuantity ?? 0) > 0) {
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
      await this.releaseAllLineReservations(tenantId, row, lines, manager);
      row.kitLocked = false;
      const issuedByItem = new Map<string, number>();
      for (const line of lines) {
        const issued = Number(line.issuedQuantity);
        if (!(issued > 1e-9)) continue;
        issuedByItem.set(
          line.componentItemId,
          round4((issuedByItem.get(line.componentItemId) ?? 0) + issued),
        );
      }
      if (issuedByItem.size > 0) {
        const expectedSerials = await expectedIssuedSerialCount(
          tenantId,
          issuedByItem,
          manager,
        );
        // Same pattern as SO unship: restore CONSUMED → AVAILABLE before stock reverse.
        const restored =
          await this.inventoryService.restoreAllSerialsForOutboundSource(
            tenantId,
            {
              warehouseId: row.warehouseId,
              sourceType: SerialNumberSourceType.WORK_ORDER,
              sourceId: row.id,
              manager,
            },
          );
        // Pre-upgrade issues have no outbound serial records. A shortfall can
        // therefore be legacy data and must not block cancellation; only
        // restoring more serials than were issued indicates corruption.
        if (restored > expectedSerials) {
          throw new BadRequestException({
            message: 'inventory.serial.cancelRestoreMismatch',
            args: { expected: expectedSerials, actual: restored },
          });
        }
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
        line.issuedWipAmount = '0';
        line.issuedWipLayers = null;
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

  private normalizeDueDate(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new BadRequestException({
        message: 'manufacturing.workOrder.invalidDueDate',
        args: { field: 'dueDate' },
      });
    }
    const [y, m, d] = trimmed.split('-').map((part) => Number(part));
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      throw new BadRequestException({
        message: 'manufacturing.workOrder.invalidDueDate',
        args: { field: 'dueDate' },
      });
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
   * Snapshots each line's `issuedWipAmount` so later unissue reverses the same $.
   * Missing/non-positive price → 0 for that qty (skip material WIP GL).
   * Mutates line.issuedWipAmount / row.wipAmount / row.glEventSeq when amount > 0.
   */
  private async postIssueWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    issueEntries: Array<{ line: WorkOrderLineEntity; quantity: number }>,
    manager: EntityManager,
  ): Promise<void> {
    if (issueEntries.length === 0) return;
    const prices = await this.resolveLastPurchaseUnitPrices(
      tenantId,
      issueEntries.map((entry) => entry.line.componentItemId),
      manager,
    );
    let amount = 0;
    for (const entry of issueEntries) {
      const lineAmount = issueLineAmount(
        entry.quantity,
        prices.get(entry.line.componentItemId) ?? 0,
      );
      const snapshot = addIssuedWipCostLayer({
        issuedWipLayers: entry.line.issuedWipLayers,
        issuedQuantityBefore: roundWipAmount(
          Math.max(
            0,
            Number(entry.line.issuedQuantity) - Number(entry.quantity),
          ),
        ),
        issuedWipAmountBefore: Number(entry.line.issuedWipAmount ?? 0),
        quantity: entry.quantity,
        wipAmount: lineAmount,
      });
      entry.line.issuedWipLayers = snapshot.layers;
      entry.line.issuedWipAmount = String(snapshot.totalAmount);
      amount = roundWipAmount(amount + lineAmount);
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
   * Reverse material WIP for unissue from LIFO per-batch cost layers.
   * Zero-cost layers reverse zero; only a legacy quantity with no snapshot
   * at all falls back to the current firm PO price.
   * Clamped so remaining WIP never drops below booked labor.
   */
  private async postUnissueWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    unissueEntries: Array<{
      line: WorkOrderLineEntity;
      quantity: number;
      issuedBefore: number;
    }>,
    manager: EntityManager,
  ): Promise<void> {
    if (unissueEntries.length === 0) return;

    const prices = await this.resolveLastPurchaseUnitPrices(
      tenantId,
      unissueEntries.map((entry) => entry.line.componentItemId),
      manager,
    );

    const parts: Array<{
      line: WorkOrderLineEntity;
      plan: ReturnType<typeof planIssuedWipReversal>;
    }> = [];
    let rawAmount = 0;
    for (const entry of unissueEntries) {
      const plan = planIssuedWipReversal({
        issuedQuantity: entry.issuedBefore,
        issuedWipAmount: Number(entry.line.issuedWipAmount ?? 0),
        issuedWipLayers: entry.line.issuedWipLayers,
        unissueQuantity: entry.quantity,
        fallbackUnitPrice: prices.get(entry.line.componentItemId) ?? 0,
      });
      parts.push({ line: entry.line, plan });
      rawAmount = roundWipAmount(rawAmount + plan.rawAmount);
    }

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
    const materialCap = roundWipAmount(Math.max(0, wipAmount - laborWip));
    const amount = roundWipAmount(Math.min(rawAmount, materialCap));
    const appliedAmounts = allocateWipReversalAmounts(
      parts.map((part) => part.plan.rawAmount),
      amount,
    );
    parts.forEach((part, index) => {
      // Apply layer consumption even when the reversal amount is zero (for
      // example an explicit zero-cost issue batch).
      const settled = settleIssuedWipReversal(
        part.plan,
        appliedAmounts[index] ?? 0,
      );
      part.line.issuedWipLayers = settled.layers;
      part.line.issuedWipAmount = String(settled.remainingSnapshotAmount);
    });
    if (!(amount > 0)) return;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    await this.glService.postWorkOrderUnissue(
      tenantId,
      {
        workOrderId: row.id,
        number: row.number,
        sourceId: nextGlEventSourceId(row.id, nextSeq),
        amount,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(roundWipAmount(wipAmount - amount));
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
      /** Prefer accountedBefore (= completed + scraped before). */
      completedBefore?: number;
      accountedBefore?: number;
      completeQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      accountedBefore: input.accountedBefore ?? input.completedBefore ?? 0,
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
   * Write off WIP on scrap: Dr 6401 / Cr 1403.
   * Mutates row.wipAmount / row.glEventSeq when release > 0.
   */
  private async postScrapWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    input: {
      plannedQuantity: number;
      accountedBefore: number;
      scrapQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      accountedBefore: input.accountedBefore,
      completeQty: input.scrapQty,
    });
    if (!(release > 0)) return 0;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postWorkOrderScrap(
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
      levels.reduce(
        (sum, row) => roundUnitCost(sum + Number(row.quantity)),
        0,
      ),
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

  private async consumeLineReservation(
    tenantId: string,
    row: WorkOrderEntity,
    line: WorkOrderLineEntity,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    const reserved = Number(line.reservedQuantity ?? 0);
    const releaseQty = round4(Math.min(quantity, Math.max(0, reserved)));
    if (!(releaseQty > 0)) return;
    await this.inventoryService.releaseReservation({
      tenantId,
      itemId: line.componentItemId,
      warehouseId: row.warehouseId,
      quantity: releaseQty,
      manager,
    });
    line.reservedQuantity = String(round4(reserved - releaseQty));
  }

  /**
   * After unissue stock reverse, re-hold ATP for a kit-locked WO (SO unship style).
   * Caps at remaining-to-issue so reserved + issued never exceeds required.
   */
  private async reReserveUnissueSlices(
    tenantId: string,
    row: WorkOrderEntity,
    line: WorkOrderLineEntity,
    slices: Array<{ binId: string; lotCode: string; quantity: number }>,
    manager: EntityManager,
  ): Promise<void> {
    const required = Number(line.requiredQuantity);
    const issuedAfter = Number(line.issuedQuantity);
    let room = round4(
      Math.max(
        0,
        required - issuedAfter - Number(line.reservedQuantity ?? 0),
      ),
    );
    if (!(room > 1e-9) || slices.length === 0) return;

    for (const slice of slices) {
      if (!(room > 1e-9)) break;
      const take = round4(Math.min(room, Number(slice.quantity) || 0));
      if (!(take > 0)) continue;
      await this.inventoryService.reserveStock({
        tenantId,
        itemId: line.componentItemId,
        warehouseId: row.warehouseId,
        quantity: take,
        manager,
        binId: slice.binId,
        lotCode: slice.lotCode,
      });
      line.reservedQuantity = String(
        round4(Number(line.reservedQuantity ?? 0) + take),
      );
      room = round4(room - take);
    }
  }

  private async releaseAllLineReservations(
    tenantId: string,
    row: WorkOrderEntity,
    lines: WorkOrderLineEntity[],
    manager: EntityManager,
  ): Promise<void> {
    for (const line of lines) {
      const reserved = Number(line.reservedQuantity ?? 0);
      if (!(reserved > 0)) {
        line.reservedQuantity = '0';
        continue;
      }
      await this.inventoryService.releaseReservation({
        tenantId,
        itemId: line.componentItemId,
        warehouseId: row.warehouseId,
        quantity: reserved,
        manager,
      });
      line.reservedQuantity = '0';
    }
  }

  private async buildKitStatusDto(
    tenantId: string,
    row: WorkOrderEntity,
    lines: WorkOrderLineEntity[],
    manager?: EntityManager,
  ): Promise<WorkOrderKitStatusDto> {
    const itemIds = [...new Set(lines.map((line) => line.componentItemId))];
    const availableByItem = await this.sumAvailableByItem(
      tenantId,
      row.warehouseId,
      itemIds,
      manager,
    );
    const evaluated = evaluateKitStatus(
      lines.map((line) => {
        const reserved = Math.max(0, Number(line.reservedQuantity ?? 0));
        const free = availableByItem.get(line.componentItemId) ?? 0;
        return {
          workOrderLineId: line.id,
          componentItemId: line.componentItemId,
          requiredQuantity: Number(line.requiredQuantity),
          issuedQuantity: Number(line.issuedQuantity),
          freeAvailableQuantity: free,
          reservedQuantity: reserved,
        };
      }),
    );
    const locked =
      row.kitLocked === true ||
      lines.some((line) => Number(line.reservedQuantity ?? 0) > 1e-9);
    return {
      workOrderId: row.id,
      warehouseId: row.warehouseId,
      ready: evaluated.ready,
      locked,
      lines: evaluated.lines.map((line, index) => ({
        ...line,
        reservedQuantity: round4(
          Number(lines[index]?.reservedQuantity ?? 0),
        ),
      })),
    };
  }

  private async sumAvailableByItem(
    tenantId: string,
    warehouseId: string,
    itemIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (itemIds.length === 0) return map;
    const stockLevels = manager
      ? manager.getRepository(StockLevelEntity)
      : this.stockLevels;
    const lots = manager ? manager.getRepository(LotEntity) : this.lots;
    const levels = await stockLevels.find({
      where: {
        tenantId,
        warehouseId,
        itemId: In(itemIds),
      },
    });
    const closedLots = await lots.find({
      where: {
        tenantId,
        itemId: In(itemIds),
        status: LotStatus.CLOSED,
      },
      select: ['itemId', 'code'],
    });
    const closedKeys = new Set(
      closedLots.map((lot) => `${lot.itemId}::${lot.code}`),
    );
    for (const level of levels) {
      if (
        level.lotCode &&
        closedKeys.has(`${level.itemId}::${level.lotCode}`)
      ) {
        continue;
      }
      const available =
        Number(level.quantity) - Number(level.reservedQuantity ?? 0);
      if (!(available > 0)) continue;
      map.set(
        level.itemId,
        round4((map.get(level.itemId) ?? 0) + available),
      );
    }
    return map;
  }

  private async toWorkOrderDto(
    row: WorkOrderEntity,
    linesRepo?: Repository<WorkOrderLineEntity>,
    lines?: WorkOrderLineEntity[],
    opsRepo?: Repository<WorkOrderOperationEntity>,
    ops?: WorkOrderOperationEntity[],
  ): Promise<WorkOrderDto> {
    const resolved =
      lines ??
      (await (linesRepo ?? this.workOrderLines).find({
        where: { workOrderId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    const resolvedOps =
      ops ??
      (await (opsRepo ?? this.workOrderOps).find({
        where: { workOrderId: row.id, tenantId: row.tenantId },
        order: { sequence: 'ASC' },
      }));
    const plannedQuantity = roundWipAmount(Number(row.plannedQuantity));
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
      completedQuantity: roundWipAmount(Number(row.completedQuantity)),
      scrapedQuantity: roundWipAmount(Number(row.scrapedQuantity ?? 0)),
      wipAmount: roundWipAmount(Number(row.wipAmount ?? 0)),
      notes: row.notes,
      dueDate: row.dueDate ?? null,
      kitLocked: row.kitLocked === true,
      lines: resolved.map((line) => this.toWorkOrderLineDto(line)),
      operations: resolvedOps.map((op) =>
        this.toWorkOrderOperationDto(op, plannedQuantity),
      ),
    };
  }

  private toWorkOrderLineDto(line: WorkOrderLineEntity): WorkOrderLineDto {
    return {
      id: line.id,
      componentItemId: line.componentItemId,
      requiredQuantity: roundWipAmount(Number(line.requiredQuantity)),
      issuedQuantity: roundWipAmount(Number(line.issuedQuantity)),
      issuedWipAmount: roundWipAmount(Number(line.issuedWipAmount ?? 0)),
      reservedQuantity: roundWipAmount(Number(line.reservedQuantity ?? 0)),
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
      scheduledEndDate: (() => {
        const segments = parseScheduledSegments(op.scheduledSegments);
        if (segments?.length) return segments[segments.length - 1]!.date;
        return op.scheduledDate ?? null;
      })(),
      scheduledSegments: parseScheduledSegments(op.scheduledSegments),
      laborAmount: laborCostAmount({
        plannedMinutes: billableMinutes,
        laborRatePerHour,
      }),
      status: op.status,
    };
  }
}
