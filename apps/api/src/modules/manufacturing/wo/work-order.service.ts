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
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CreateWorkOrderRequest,
  ListWorkOrdersQuery,
  PageMeta,
  UpdateWorkOrderRequest,
  WorkOrderDto,
} from '@silky/contracts';
import {
  BomEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  WorkCenterEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { BomService } from '../resources/bom.service.js';
import { explodeBomToLeaves } from '../resources/bom-explode.util.js';
import { RoutingService } from '../resources/routing.service.js';
import { workOrderFgRemaining } from './wo-so-peg.util.js';
import {
  FIRM_SALES_ORDER_FOR_PEG,
  OPEN_WORK_ORDER_STATUSES,
  requirePositiveQty,
  rethrowBomExplode,
  round4,
  WorkOrderSupportService,
} from './work-order-support.js';

@Injectable()
export class WorkOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly approvalWriter: ApprovalWriterService,
    private readonly bomService: BomService,
    private readonly routingService: RoutingService,
    private readonly support: WorkOrderSupportService,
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
          this.support.toWorkOrderDto(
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
    return this.support.toWorkOrderDto(row);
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
    const notes = this.support.normalizeNotes(input.notes);
    const dueDate = this.support.normalizeDueDate(input.dueDate);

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
      return this.support.toWorkOrderDto(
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
        row.notes = this.support.normalizeNotes(input.notes);
      }

      if (input.dueDate !== undefined) {
        row.dueDate = this.support.normalizeDueDate(input.dueDate);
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
      return this.support.toWorkOrderDto(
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
      return this.support.toWorkOrderDto(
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
}
