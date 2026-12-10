import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  BomExplosionMode,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  StockMovementType,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CompleteWorkOrderRequest,
  CreateWorkOrderRequest,
  IssueWorkOrderRequest,
  ListWorkOrdersQuery,
  PageMeta,
  UpdateWorkOrderRequest,
  WorkOrderDto,
  WorkOrderLineDto,
} from '@silky/contracts';
import { BomEntity, WorkOrderEntity, WorkOrderLineEntity } from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { BomService } from './bom.service.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
} from './bom-explode.util.js';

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
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(WorkOrderLineEntity)
    private readonly workOrderLines: Repository<WorkOrderLineEntity>,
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
      return this.toWorkOrderDto(saved, workOrderLines);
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
      input.notes === undefined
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

      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(saved, workOrderLines);
    });
  }

  async deleteWorkOrder(tenantId: string, workOrderId: string): Promise<void> {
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
        throw new BadRequestException({ message: 'manufacturing.workOrder.cannotDeleteStatus', args: { status: row.status } });
      }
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
      return this.toWorkOrderDto(saved, workOrderLines, lines);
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

      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();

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
      }

      await workOrderLines.save(lines);
      row.status = WorkOrderStatus.IN_PROGRESS;
      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(saved, workOrderLines, lines);
    });
  }

  async completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');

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
      for (const line of lines) {
        const required = Number(line.requiredQuantity);
        const issued = Number(line.issuedQuantity);
        const needed = round4((required * completedAfter) / planned);
        if (issued + 1e-9 < needed) {
          throw new BadRequestException({ message: 'manufacturing.workOrder.insufficientIssued', args: { componentItemId: line.componentItemId, needed, issued } });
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

      row.completedQuantity = String(completedAfter);
      row.status =
        completedAfter + 1e-9 >= planned
          ? WorkOrderStatus.COMPLETED
          : WorkOrderStatus.IN_PROGRESS;
      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(saved, workOrderLines, lines);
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
        row.status !== WorkOrderStatus.RELEASED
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
      if (lines.some((line) => Number(line.issuedQuantity) > 0)) {
        throw new BadRequestException(
          'manufacturing.workOrder.cannotCancelIssued',
        );
      }
      if (row.status === WorkOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.WORK_ORDER,
          row.id,
          manager,
        );
      }
      row.status = WorkOrderStatus.CANCELLED;
      const saved = await workOrders.save(row);
      return this.toWorkOrderDto(saved, workOrderLines, lines);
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

  private async toWorkOrderDto(
    row: WorkOrderEntity,
    linesRepo?: Repository<WorkOrderLineEntity>,
    lines?: WorkOrderLineEntity[],
  ): Promise<WorkOrderDto> {
    const resolved =
      lines ??
      (await (linesRepo ?? this.workOrderLines).find({
        where: { workOrderId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      itemId: row.itemId,
      bomId: row.bomId,
      warehouseId: row.warehouseId,
      status: row.status,
      plannedQuantity: Number(row.plannedQuantity),
      completedQuantity: Number(row.completedQuantity),
      notes: row.notes,
      lines: resolved.map((line) => this.toWorkOrderLineDto(line)),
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
}
