import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, Not } from 'typeorm';
import {
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  QualityInspectionSourceType,
  SerialNumberSourceType,
  StockMovementType,
} from '@silky/common';
import type {
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
} from '@silky/contracts';
import {
  ItemEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { blendUnitCost, roundUnitCost, unblendUnitCost } from '../inventory/unit-cost.util.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { allocateLandedCost } from './landed-cost.util.js';
import { appendReceiveCostLayer, planReceiveCostReversal } from './po-receive-cost.util.js';
import { PurchaseOrderService } from './purchase-order.service.js';

@Injectable()
export class PurchaseOrderFulfillmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly purchaseOrderService: PurchaseOrderService,
  ) {}

  async receivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: ReceivePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);
    const freightAmount = this.requiredLandedAmount(input.freightAmount, 'freightAmount');
    const otherCostAmount = this.requiredLandedAmount(input.otherCostAmount, 'otherCostAmount');
    const allocationBasis = input.landedCostAllocation ?? 'VALUE';
    if (allocationBasis !== 'VALUE' && allocationBasis !== 'QUANTITY') {
      throw new BadRequestException('purchase.receive.landedCostBasisInvalid');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const linesRepo = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      if (
        order.status !== PurchaseOrderStatus.SUBMITTED &&
        order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException({
          message: 'purchase.order.cannotReceiveStatus',
          args: { status: order.status },
        });
      }
      if (order.subcontractOrderId) {
        throw new BadRequestException('purchase.order.subcontractReceiveBlocked');
      }
      if (order.warehouseId && order.warehouseId !== input.warehouseId) {
        throw new BadRequestException('purchase.order.receiveWarehouseMismatch');
      }
      const pendingInvoice = await manager.getRepository(PurchaseInvoiceEntity).findOne({
        where: {
          tenantId,
          purchaseOrderId: order.id,
          status: PurchaseInvoiceStatus.PENDING_APPROVAL,
        },
      });
      if (pendingInvoice) {
        throw new BadRequestException('purchase.invoice.pendingBlocksReceive');
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const receivePlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.receivedQuantity),
        }));

      const resolved: Array<{
        line: PurchaseOrderLineEntity;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> = [];
      const plannedByLine = new Map<string, number>();
      for (const plan of receivePlan) {
        const qty = requireFiniteNumber(plan.quantity, 'purchase.order.receiveQuantityPositive');
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'purchase.order.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const planned = plannedByLine.get(line.id) ?? 0;
        const remaining = Number(line.quantity) - Number(line.receivedQuantity) - planned;
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'purchase.order.receiveExceedsRemaining',
            args: { qty, remaining, lineId: line.id },
          });
        }
        plannedByLine.set(line.id, roundUnitCost(planned + qty));
        resolved.push({
          line,
          quantity: qty,
          binId: plan.binId,
          lotCode: plan.lotCode,
          serialNumbers: plan.serialNumbers,
        });
      }
      if ((freightAmount > 0 || otherCostAmount > 0) && resolved.length === 0) {
        throw new BadRequestException('purchase.receive.landedCostRequiresLines');
      }
      const landedAllocations = allocateLandedCost({
        lines: resolved.map((row, index) => ({
          key: String(index),
          quantity: row.quantity,
          value: roundUnitCost(row.quantity * Number(row.line.unitPrice)),
        })),
        freightAmount,
        otherCostAmount,
        allocationBasis,
      });
      const landedByKey = new Map(landedAllocations.map((row) => [row.key, row]));

      for (const [index, entry] of resolved.entries()) {
        const line = entry.line;
        const qty = entry.quantity;
        line.receivedQuantity = String(Number(line.receivedQuantity) + qty);
        await linesRepo.save(line);

        const binIdRaw = entry.binId ?? input.binId;
        const lotCode = this.inventoryService.normalizeLotCode(entry.lotCode ?? input.lotCode);
        const binId =
          binIdRaw?.trim() ||
          (await this.inventoryService.getDefaultBin(tenantId, input.warehouseId, manager)).id;
        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          binId,
          lotCode,
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'purchase_order',
          referenceId: order.id,
          serialNumbers: entry.serialNumbers,
          sourceLineId: line.id,
          manager,
        });
        await this.inventoryService.holdQualityAfterInbound(tenantId, {
          warehouseId: input.warehouseId,
          itemId: line.itemId,
          quantity: qty,
          sourceType: QualityInspectionSourceType.PURCHASE_ORDER,
          sourceId: order.id,
          sourceLineId: line.id,
          binId,
          lotCode,
          serialNumbers: entry.serialNumbers,
          manager,
        });
        const landedShare = landedByKey.get(String(index))?.total ?? 0;
        const costAmount = roundUnitCost(qty * Number(line.unitPrice) + Math.max(0, landedShare));
        await this.blendReceivedUnitCost(
          tenantId,
          line.itemId,
          qty,
          Number(line.unitPrice),
          manager,
          landedShare,
        );
        line.receiveCostLayers = appendReceiveCostLayer({
          receiveCostLayers: line.receiveCostLayers,
          quantity: qty,
          costAmount,
        });
        await linesRepo.save(line);
      }

      if (!order.warehouseId) {
        order.warehouseId = input.warehouseId;
      }

      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      this.applyReceiveStatus(order, refreshed);
      await orders.save(order);

      return this.purchaseOrderService.toPurchaseOrderDto(order, refreshed);
    });
  }

  async unreceivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: UnreceivePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const linesRepo = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      if (
        order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
        order.status !== PurchaseOrderStatus.RECEIVED
      ) {
        throw new BadRequestException({
          message: 'purchase.order.cannotUnreceiveStatus',
          args: { status: order.status },
        });
      }
      if (order.subcontractOrderId) {
        throw new BadRequestException('purchase.order.subcontractReceiveBlocked');
      }
      if (!order.warehouseId) {
        throw new BadRequestException('purchase.order.noLockedReceiveWarehouse');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException('purchase.order.unreceiveWarehouseMismatch');
      }
      await this.inventoryService.assertNoPendingQualityForSource(
        tenantId,
        QualityInspectionSourceType.PURCHASE_ORDER,
        order.id,
        manager,
      );

      const openInvoice = await manager.getRepository(PurchaseInvoiceEntity).findOne({
        where: {
          tenantId,
          purchaseOrderId: order.id,
          status: Not(PurchaseInvoiceStatus.CANCELLED),
        },
      });
      if (openInvoice) {
        throw new BadRequestException('purchase.order.cannotUnreceiveWithActiveInvoice');
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unreceivePlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.receivedQuantity),
        }));

      for (const plan of unreceivePlan) {
        const qty = plan.quantity;
        if (qty == null || qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'purchase.order.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const received = Number(line.receivedQuantity);
        if (qty > received + 1e-9) {
          throw new BadRequestException({
            message: 'purchase.order.unreceiveExceedsReceived',
            args: { qty, received, lineId: line.id },
          });
        }

        await this.inventoryService.voidSerialInbound(tenantId, {
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          serialNumbers: plan.serialNumbers,
          sourceType: SerialNumberSourceType.PURCHASE_ORDER,
          sourceId: order.id,
          sourceLineId: line.id,
          manager,
        });

        const sliceBin = plan.binId ?? input.binId;
        const sliceLot = plan.lotCode ?? input.lotCode;
        const sliceSpecified = Boolean(sliceBin?.trim()) && sliceLot !== undefined;
        await this.inventoryService.reversePriorInbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          inboundReferenceType: 'purchase_order',
          reverseReferenceType: 'purchase_order_unreceive',
          referenceId: order.id,
          manager,
          ...(sliceSpecified ? { binId: sliceBin!.trim(), lotCode: sliceLot } : {}),
        });

        const costPlan = planReceiveCostReversal({
          receiveCostLayers: line.receiveCostLayers,
          unreceiveQuantity: qty,
          fallbackUnitPrice: Number(line.unitPrice),
        });
        await this.unblendReceivedUnitCost(
          tenantId,
          line.itemId,
          qty,
          costPlan.removeAmount,
          manager,
        );

        line.receivedQuantity = String(received - qty);
        line.receiveCostLayers =
          costPlan.nextLayers.length > 0 ? costPlan.nextLayers : null;
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      this.applyReceiveStatus(order, refreshed);
      const fullyReversed = refreshed.every((line) => Number(line.receivedQuantity) <= 0);
      if (fullyReversed) {
        order.warehouseId = null;
      }
      await orders.save(order);

      return this.purchaseOrderService.toPurchaseOrderDto(order, refreshed);
    });
  }

  /**
   * Advance PO received qty when subcontract receives FG (no stock movement).
   */
  async markReceivedFromSubcontract(
    tenantId: string,
    purchaseOrderId: string,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    const qty = Number(quantity);
    if (!(qty > 0) || !Number.isFinite(qty)) {
      return;
    }
    const orders = manager.getRepository(PurchaseOrderEntity);
    const linesRepo = manager.getRepository(PurchaseOrderLineEntity);
    const order = await findOneForUpdate(manager, orders, {
      id: purchaseOrderId,
      tenantId,
    });
    if (!order) {
      throw new NotFoundException('purchase.order.notFound');
    }
    if (!order.subcontractOrderId) {
      throw new BadRequestException('purchase.order.notSubcontractLinked');
    }
    if (
      order.status !== PurchaseOrderStatus.DRAFT &&
      order.status !== PurchaseOrderStatus.PENDING_APPROVAL &&
      order.status !== PurchaseOrderStatus.SUBMITTED &&
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
    ) {
      throw new BadRequestException({
        message: 'purchase.order.cannotReceiveStatus',
        args: { status: order.status },
      });
    }
    const lines = await linesRepo.find({
      where: { purchaseOrderId: order.id, tenantId },
      order: { createdAt: 'ASC' },
    });
    if (lines.length === 0) {
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
    }
    const line = lines[0];
    const remaining = Number(line.quantity) - Number(line.receivedQuantity);
    if (qty > remaining + 1e-9) {
      throw new BadRequestException({
        message: 'purchase.order.receiveExceedsRemaining',
        args: { qty, remaining, lineId: line.id },
      });
    }
    line.receivedQuantity = String(
      Math.round((Number(line.receivedQuantity) + qty + Number.EPSILON) * 10000) / 10000,
    );
    await linesRepo.save(line);

    const allLines = await linesRepo.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    const fullyReceived = allLines.every(
      (row) => Number(row.receivedQuantity) + 1e-9 >= Number(row.quantity),
    );
    // Keep DRAFT/PENDING as-is until user submits; firm statuses advance receive state.
    if (
      order.status === PurchaseOrderStatus.SUBMITTED ||
      order.status === PurchaseOrderStatus.PARTIALLY_RECEIVED
    ) {
      order.status = fullyReceived
        ? PurchaseOrderStatus.RECEIVED
        : PurchaseOrderStatus.PARTIALLY_RECEIVED;
      await orders.save(order);
    }
  }

  /**
   * Roll back PO received qty when subcontract unreceives FG (no stock movement).
   * Blocks when an active purchase invoice exists (same as PO unreceive).
   */
  async markUnreceivedFromSubcontract(
    tenantId: string,
    purchaseOrderId: string,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    const qty = Number(quantity);
    if (!(qty > 0) || !Number.isFinite(qty)) {
      return;
    }
    const orders = manager.getRepository(PurchaseOrderEntity);
    const linesRepo = manager.getRepository(PurchaseOrderLineEntity);
    const order = await findOneForUpdate(manager, orders, {
      id: purchaseOrderId,
      tenantId,
    });
    if (!order) {
      throw new NotFoundException('purchase.order.notFound');
    }
    if (!order.subcontractOrderId) {
      throw new BadRequestException('purchase.order.notSubcontractLinked');
    }
    if (
      order.status !== PurchaseOrderStatus.DRAFT &&
      order.status !== PurchaseOrderStatus.PENDING_APPROVAL &&
      order.status !== PurchaseOrderStatus.SUBMITTED &&
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
      order.status !== PurchaseOrderStatus.RECEIVED
    ) {
      throw new BadRequestException({
        message: 'purchase.order.cannotUnreceiveStatus',
        args: { status: order.status },
      });
    }

    const openInvoice = await manager.getRepository(PurchaseInvoiceEntity).findOne({
      where: {
        tenantId,
        purchaseOrderId: order.id,
        status: Not(PurchaseInvoiceStatus.CANCELLED),
      },
    });
    if (openInvoice) {
      throw new BadRequestException('purchase.order.cannotUnreceiveWithActiveInvoice');
    }

    const lines = await linesRepo.find({
      where: { purchaseOrderId: order.id, tenantId },
      order: { createdAt: 'ASC' },
    });
    if (lines.length === 0) {
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
    }
    const line = lines[0];
    const received = Number(line.receivedQuantity);
    if (qty > received + 1e-9) {
      throw new BadRequestException({
        message: 'purchase.order.unreceiveExceedsReceived',
        args: { qty, received, lineId: line.id },
      });
    }
    line.receivedQuantity = String(
      Math.round((received - qty + Number.EPSILON) * 10000) / 10000,
    );
    await linesRepo.save(line);

    // Keep DRAFT/PENDING as-is; firm receive statuses roll back via applyReceiveStatus.
    if (
      order.status === PurchaseOrderStatus.SUBMITTED ||
      order.status === PurchaseOrderStatus.PARTIALLY_RECEIVED ||
      order.status === PurchaseOrderStatus.RECEIVED
    ) {
      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      this.applyReceiveStatus(order, refreshed);
      await orders.save(order);
    }
  }

  private applyReceiveStatus(order: PurchaseOrderEntity, lines: PurchaseOrderLineEntity[]): void {
    const fullyReceived = lines.every(
      (line) => Number(line.receivedQuantity) >= Number(line.quantity) - 1e-9,
    );
    const anyReceived = lines.some((line) => Number(line.receivedQuantity) > 0);
    order.status = fullyReceived
      ? PurchaseOrderStatus.RECEIVED
      : anyReceived
        ? PurchaseOrderStatus.PARTIALLY_RECEIVED
        : PurchaseOrderStatus.SUBMITTED;
  }

  /**
   * Blend received purchase price into the item's moving-average unit cost.
   * Without this, purchased/traded items keep unitCost=0 and ship-time COGS
   * is silently skipped.
   */
  private async blendReceivedUnitCost(
    tenantId: string,
    itemId: string,
    receivedQty: number,
    unitPrice: number,
    manager: EntityManager,
    landedCostAmount = 0,
  ): Promise<void> {
    if (!(receivedQty > 0) || !Number.isFinite(unitPrice) || unitPrice < 0) {
      return;
    }
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) return;
    const levels = await manager.getRepository(StockLevelEntity).find({
      where: { tenantId, itemId },
      select: ['quantity'],
    });
    const onHandAfter = roundUnitCost(
      levels.reduce((sum, row) => roundUnitCost(sum + Number(row.quantity)), 0),
    );
    const priorQty = roundUnitCost(Math.max(0, onHandAfter - receivedQty));
    item.unitCost = String(
      blendUnitCost({
        priorQty,
        priorUnitCost: Number(item.unitCost ?? 0),
        addQty: receivedQty,
        addAmount: roundUnitCost(receivedQty * unitPrice + Math.max(0, landedCostAmount)),
      }),
    );
    await items.save(item);
  }

  /** Roll back moving-average unitCost after stock unreceive (uses receive cost layers). */
  private async unblendReceivedUnitCost(
    tenantId: string,
    itemId: string,
    removeQty: number,
    removeAmount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(removeQty > 0) || !Number.isFinite(removeAmount) || removeAmount < 0) {
      return;
    }
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) return;
    const levels = await manager.getRepository(StockLevelEntity).find({
      where: { tenantId, itemId },
      select: ['quantity'],
    });
    const onHandAfter = roundUnitCost(
      levels.reduce((sum, row) => roundUnitCost(sum + Number(row.quantity)), 0),
    );
    item.unitCost = String(
      unblendUnitCost({
        onHandAfter,
        removeQty,
        currentUnitCost: Number(item.unitCost ?? 0),
        removeAmount,
      }),
    );
    await items.save(item);
  }

  private requiredLandedAmount(value: number | null | undefined, field: string): number {
    if (value === undefined || value === null) return 0;
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new BadRequestException({
        message: 'purchase.receive.landedCostInvalid',
        args: { field },
      });
    }
    return roundUnitCost(amount);
  }
}
