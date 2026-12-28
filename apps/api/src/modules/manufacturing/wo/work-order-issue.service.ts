import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  LotStatus,
  SerialNumberSourceType,
  StockMovementType,
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  IssueWorkOrderRequest,
  UnissueWorkOrderRequest,
  WorkOrderDto,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import {
  LotEntity,
  StockLevelEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { GlService } from '../../finance/gl/gl.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { parseBooleanFlag } from './boolean-input.util.js';
import { evaluateKitStatus } from './kit-status.util.js';
import { laborCostAmount } from '../resources/routing-time.util.js';
import {
  allocateWipReversalAmounts,
  nextGlEventSourceId,
  planIssuedWipReversal,
  roundWipAmount,
  settleIssuedWipReversal,
} from './wo-cost.util.js';
import {
  requirePositiveQty,
  round4,
  WorkOrderSupportService,
} from './work-order-support.js';

@Injectable()
export class WorkOrderIssueService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    private readonly support: WorkOrderSupportService,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(WorkOrderLineEntity)
    private readonly workOrderLines: Repository<WorkOrderLineEntity>,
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
      return this.support.toWorkOrderDto(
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
      await this.support.releaseAllLineReservations(tenantId, row, lines, manager);
      row.kitLocked = false;
      await workOrderLines.save(lines);
      await workOrders.save(row);
      return this.support.toWorkOrderDto(
        row,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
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
      const requestKey = this.support.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.support.hasActionRequest(
          manager,
          tenantId,
          row.id,
          'issue',
          requestKey,
        ))
      ) {
        return this.support.toWorkOrderDto(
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

        await this.support.consumeLineReservation(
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

      await this.support.postIssueWipGl(tenantId, row, issueEntries, manager);
      await workOrderLines.save(lines);
      row.status = WorkOrderStatus.IN_PROGRESS;
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.support.recordActionRequest(
          manager,
          tenantId,
          saved.id,
          'issue',
          requestKey,
        );
      }
      return this.support.toWorkOrderDto(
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
      return this.support.toWorkOrderDto(saved, workOrderLines, lines, workOrderOps);
    });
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

    const prices = await this.support.resolveLastPurchaseUnitPrices(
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
}
