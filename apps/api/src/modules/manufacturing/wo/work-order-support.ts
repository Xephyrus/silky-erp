import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { SalesOrderStatus, WorkOrderStatus } from '@silky/common';
import type { WorkOrderDto, WorkOrderLineDto, WorkOrderOperationDto } from '@silky/contracts';
import {
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  WorkOrderActionRequestEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { GlService } from '../../finance/gl/gl.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { BomExplodeError } from '../resources/bom-explode.util.js';
import { parseScheduledSegments } from '../resources/capacity.util.js';
import { laborCostAmount, plannedOperationMinutes } from '../resources/routing-time.util.js';
import {
  addIssuedWipCostLayer,
  issueLineAmount,
  nextGlEventSourceId,
  normalizeWipReleaseCostLayers,
  pickLatestPurchaseUnitPrices,
  roundWipAmount,
  sumWipReleaseCostLayerQuantities,
  WIP_MATERIAL_PO_STATUSES,
} from './wo-cost.util.js';

export function rethrowBomExplode(error: unknown): never {
  if (error instanceof BomExplodeError) {
    throw new BadRequestException(
      error.args ? { message: error.message, args: error.args } : error.message,
    );
  }
  throw error;
}

export const OPEN_WORK_ORDER_STATUSES: WorkOrderStatus[] = [
  WorkOrderStatus.DRAFT,
  WorkOrderStatus.PENDING_APPROVAL,
  WorkOrderStatus.RELEASED,
  WorkOrderStatus.IN_PROGRESS,
];

export const FIRM_SALES_ORDER_FOR_PEG: SalesOrderStatus[] = [
  SalesOrderStatus.CONFIRMED,
  SalesOrderStatus.PARTIALLY_SHIPPED,
];

export function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException({
      message: 'manufacturing.workOrder.positiveNumber',
      args: { field },
    });
  }
  return Math.round(n * 10000) / 10000;
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

@Injectable()
export class WorkOrderSupportService {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    @InjectRepository(WorkOrderLineEntity)
    private readonly workOrderLines: Repository<WorkOrderLineEntity>,
    @InjectRepository(WorkOrderOperationEntity)
    private readonly workOrderOps: Repository<WorkOrderOperationEntity>,
  ) {}

  normalizeNotes(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 200) {
      throw new BadRequestException('manufacturing.workOrder.notesMax');
    }
    return trimmed;
  }

  normalizeDueDate(value: string | null | undefined): string | null {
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
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      throw new BadRequestException({
        message: 'manufacturing.workOrder.invalidDueDate',
        args: { field: 'dueDate' },
      });
    }
    return trimmed;
  }

  normalizeIdempotencyKey(raw?: string): string | null {
    const key = String(raw ?? '').trim();
    if (!key) return null;
    if (key.length > 120) {
      throw new BadRequestException('manufacturing.workOrder.idempotencyKeyTooLong');
    }
    return key;
  }

  async hasActionRequest(
    manager: EntityManager,
    tenantId: string,
    workOrderId: string,
    action: string,
    requestKey: string,
  ): Promise<boolean> {
    const row = await manager.getRepository(WorkOrderActionRequestEntity).findOne({
      where: { tenantId, workOrderId, action, requestKey },
    });
    return Boolean(row);
  }

  async recordActionRequest(
    manager: EntityManager,
    tenantId: string,
    workOrderId: string,
    action: string,
    requestKey: string,
  ): Promise<void> {
    const repo = manager.getRepository(WorkOrderActionRequestEntity);
    await repo.save(repo.create({ tenantId, workOrderId, action, requestKey }));
  }

  async resolveLastPurchaseUnitPrices(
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

  async consumeLineReservation(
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

  async releaseAllLineReservations(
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

  /**
   * Capitalize issued materials: Dr 1403 / Cr 6401 at last firm PO unit price.
   * Snapshots each line's `issuedWipAmount` so later unissue reverses the same $.
   * Missing/non-positive price → 0 for that qty (skip material WIP GL).
   * Mutates line.issuedWipAmount / row.wipAmount / row.glEventSeq when amount > 0.
   */
  async postIssueWipGl(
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
          Math.max(0, Number(entry.line.issuedQuantity) - Number(entry.quantity)),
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
    row.wipAmount = String(roundWipAmount(Number(row.wipAmount ?? 0) + amount));
  }

  async toWorkOrderDto(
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
      completedCostAmount: roundWipAmount(Number(row.completedCostAmount ?? 0)),
      completedCostQuantity: sumWipReleaseCostLayerQuantities(
        normalizeWipReleaseCostLayers(row.completedCostLayers),
      ),
      scrapedCostAmount: roundWipAmount(Number(row.scrapedCostAmount ?? 0)),
      scrapedCostQuantity: sumWipReleaseCostLayerQuantities(
        normalizeWipReleaseCostLayers(row.scrapedCostLayers),
      ),
      notes: row.notes,
      dueDate: row.dueDate ?? null,
      kitLocked: row.kitLocked === true,
      lines: resolved.map((line) => this.toWorkOrderLineDto(line)),
      operations: resolvedOps.map((op) => this.toWorkOrderOperationDto(op, plannedQuantity)),
    };
  }

  toWorkOrderLineDto(line: WorkOrderLineEntity): WorkOrderLineDto {
    return {
      id: line.id,
      componentItemId: line.componentItemId,
      requiredQuantity: roundWipAmount(Number(line.requiredQuantity)),
      issuedQuantity: roundWipAmount(Number(line.issuedQuantity)),
      issuedWipAmount: roundWipAmount(Number(line.issuedWipAmount ?? 0)),
      reservedQuantity: roundWipAmount(Number(line.reservedQuantity ?? 0)),
    };
  }

  toWorkOrderOperationDto(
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
      op.actualMinutes == null || op.actualMinutes === '' ? null : Number(op.actualMinutes);
    const billableMinutes =
      actualMinutes != null && Number.isFinite(actualMinutes) ? actualMinutes : plannedMinutes;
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
      actualMinutes: actualMinutes != null && Number.isFinite(actualMinutes) ? actualMinutes : null,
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
