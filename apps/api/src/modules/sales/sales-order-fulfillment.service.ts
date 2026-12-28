import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, Not } from 'typeorm';
import {
  SalesInvoiceStatus,
  SalesOrderStatus,
  SerialNumberSourceType,
  StockMovementType,
} from '@silky/common';
import type {
  SalesOrderDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
} from '@silky/contracts';
import {
  ItemEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { GlService } from '../finance/gl/gl.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { roundUnitCost } from '../inventory/unit-cost.util.js';
import { SalesOrderService } from './sales-order.service.js';

@Injectable()
export class SalesOrderFulfillmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    private readonly salesOrderService: SalesOrderService,
  ) {}

  async shipSalesOrder(
    tenantId: string,
    orderId: string,
    input: ShipSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      if (
        order.status !== SalesOrderStatus.CONFIRMED &&
        order.status !== SalesOrderStatus.PARTIALLY_SHIPPED
      ) {
        throw new BadRequestException({
          message: 'sales.order.cannotShipStatus',
          args: { status: order.status },
        });
      }
      if (!order.warehouseId) {
        throw new BadRequestException('sales.order.noReservedWarehouseReconfirm');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException('sales.order.shipWarehouseMismatch');
      }
      const pendingInvoice = await manager
        .getRepository(SalesInvoiceEntity)
        .findOne({
          where: {
            tenantId,
            salesOrderId: order.id,
            status: SalesInvoiceStatus.PENDING_APPROVAL,
          },
        });
      if (pendingInvoice) {
        throw new BadRequestException('sales.invoice.pendingBlocksShip');
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const shipPlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.shippedQuantity),
        }));

      let cogsTotal = 0;
      for (const plan of shipPlan) {
        const qty = requireFiniteNumber(
          plan.quantity,
          'sales.order.shipQuantityPositive',
        );
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'sales.order.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const remaining = Number(line.quantity) - Number(line.shippedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'sales.order.shipExceedsRemaining',
            args: { qty, remaining, lineId: line.id },
          });
        }

        // Soft reserve on confirm is warehouse-FIFO (anonymous). Always release
        // FIFO here; optional bin/lot only selects the physical outbound slice.
        const sliceBin = plan.binId?.trim();
        const sliceLot = plan.lotCode;
        await this.inventoryService.releaseReservation({
          tenantId,
          itemId: line.itemId,
          warehouseId: order.warehouseId,
          quantity: qty,
          manager,
        });

        const serialAllocations =
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.itemId,
            warehouseId: input.warehouseId,
            quantity: qty,
            serialNumbers: plan.serialNumbers,
            sourceType: SerialNumberSourceType.SALES_ORDER,
            sourceId: order.id,
            sourceLineId: line.id,
            ...(sliceBin ? { binId: sliceBin } : {}),
            ...(sliceLot !== undefined ? { lotCode: sliceLot } : {}),
            manager,
          });

        if (serialAllocations.length > 0) {
          for (const allocation of serialAllocations) {
            await this.inventoryService.adjustStock({
              tenantId,
              itemId: line.itemId,
              warehouseId: input.warehouseId,
              binId: allocation.binId,
              lotCode: allocation.lotCode,
              quantity: allocation.quantity,
              type: StockMovementType.OUTBOUND,
              referenceType: 'sales_order',
              referenceId: order.id,
              manager,
            });
          }
        } else {
          await this.inventoryService.adjustStock({
            tenantId,
            itemId: line.itemId,
            warehouseId: input.warehouseId,
            ...(sliceBin ? { binId: sliceBin } : {}),
            ...(sliceLot !== undefined ? { lotCode: sliceLot } : {}),
            quantity: qty,
            type: StockMovementType.OUTBOUND,
            referenceType: 'sales_order',
            referenceId: order.id,
            manager,
          });
        }

        const unitCost = await this.itemUnitCost(tenantId, line.itemId, manager);
        const lineCogs = roundUnitCost(unitCost * qty);
        line.cogsAmount = String(
          roundUnitCost(Number(line.cogsAmount ?? 0) + lineCogs),
        );
        line.shippedQuantity = String(Number(line.shippedQuantity) + qty);
        await linesRepo.save(line);
        cogsTotal = roundUnitCost(cogsTotal + lineCogs);
      }

      await this.postShipCogs(tenantId, order, cogsTotal, manager);

      const refreshed = await linesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      this.applyShipStatus(order, refreshed);
      await orders.save(order);

      return this.salesOrderService.toSalesOrderDto(order, refreshed);
    });
  }

  async unshipSalesOrder(
    tenantId: string,
    orderId: string,
    input: UnshipSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      if (
        order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
        order.status !== SalesOrderStatus.SHIPPED
      ) {
        throw new BadRequestException({
          message: 'sales.order.cannotUnshipStatus',
          args: { status: order.status },
        });
      }
      if (!order.warehouseId) {
        throw new BadRequestException('sales.order.noReservedWarehouse');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException('sales.order.unshipWarehouseMismatch');
      }

      const openInvoice = await manager.getRepository(SalesInvoiceEntity).findOne({
        where: {
          tenantId,
          salesOrderId: order.id,
          status: Not(SalesInvoiceStatus.CANCELLED),
        },
      });
      if (openInvoice) {
        throw new BadRequestException('sales.order.cannotUnshipWithActiveInvoice');
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unshipPlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.shippedQuantity),
        }));

      let unshipCogsTotal = 0;
      for (const plan of unshipPlan) {
        const qty = plan.quantity;
        if (qty == null || qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'sales.order.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const shipped = Number(line.shippedQuantity);
        if (qty > shipped + 1e-9) {
          throw new BadRequestException({
            message: 'sales.order.unshipExceedsShipped',
            args: { qty, shipped, lineId: line.id },
          });
        }

        const serialSlices =
          await this.inventoryService.restoreSerialOutbound(tenantId, {
            itemId: line.itemId,
            warehouseId: input.warehouseId,
            quantity: qty,
            serialNumbers: plan.serialNumbers,
            sourceType: SerialNumberSourceType.SALES_ORDER,
            sourceId: order.id,
            sourceLineId: line.id,
            manager,
          });

        const restored: Array<{
          binId: string;
          lotCode: string;
          quantity: number;
        }> = [];
        if (serialSlices.length > 0) {
          // Prefer serial bin/lot allocations over LIFO / caller slice hints.
          for (const slice of serialSlices) {
            const part = await this.inventoryService.reversePriorOutbound({
              tenantId,
              itemId: line.itemId,
              warehouseId: input.warehouseId,
              quantity: slice.quantity,
              outboundReferenceType: 'sales_order',
              reverseReferenceType: 'sales_order_unship',
              referenceId: order.id,
              manager,
              binId: slice.binId,
              lotCode: slice.lotCode,
            });
            restored.push(...part);
          }
        } else {
          const sliceBin = plan.binId ?? input.binId;
          const sliceLot = plan.lotCode ?? input.lotCode;
          const sliceSpecified =
            Boolean(sliceBin?.trim()) && sliceLot !== undefined;
          const part = await this.inventoryService.reversePriorOutbound({
            tenantId,
            itemId: line.itemId,
            warehouseId: input.warehouseId,
            quantity: qty,
            outboundReferenceType: 'sales_order',
            reverseReferenceType: 'sales_order_unship',
            referenceId: order.id,
            manager,
            ...(sliceSpecified
              ? { binId: sliceBin!.trim(), lotCode: sliceLot }
              : {}),
          });
          restored.push(...part);
        }

        // Re-reserve on the same slices stock was restored to.
        for (const slice of restored) {
          await this.inventoryService.reserveStock({
            tenantId,
            itemId: line.itemId,
            warehouseId: order.warehouseId,
            quantity: slice.quantity,
            manager,
            binId: slice.binId,
            lotCode: slice.lotCode,
          });
        }

        const priorCogs = Number(line.cogsAmount ?? 0);
        const cogs =
          shipped > 0 && priorCogs > 0
            ? roundUnitCost(priorCogs * (qty / shipped))
            : 0;
        line.cogsAmount = String(
          roundUnitCost(Math.max(0, priorCogs - cogs)),
        );
        line.shippedQuantity = String(shipped - qty);
        await linesRepo.save(line);
        unshipCogsTotal = roundUnitCost(unshipCogsTotal + cogs);
      }

      await this.postUnshipCogs(tenantId, order, unshipCogsTotal, manager);

      const refreshed = await linesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      this.applyShipStatus(order, refreshed);
      await orders.save(order);

      return this.salesOrderService.toSalesOrderDto(order, refreshed);
    });
  }

  /**
   * Post ship COGS: Dr 6402 / Cr 1405 at item.unitCost × qty.
   * Mutates order.glEventSeq when amount > 0.
   */
  private async postShipCogs(
    tenantId: string,
    order: SalesOrderEntity,
    amount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(amount > 0)) return;
    const nextSeq = Number(order.glEventSeq ?? 0) + 1;
    await this.glService.postSalesOrderShip(
      tenantId,
      {
        salesOrderId: order.id,
        number: order.number,
        sourceId: `${order.id}#${nextSeq}`,
        amount,
      },
      manager,
    );
    order.glEventSeq = nextSeq;
  }

  /**
   * Reverse the original line-snapshotted COGS on unship.
   */
  private async postUnshipCogs(
    tenantId: string,
    order: SalesOrderEntity,
    amount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(amount > 0)) return;
    const nextSeq = Number(order.glEventSeq ?? 0) + 1;
    await this.glService.postSalesOrderUnship(
      tenantId,
      {
        salesOrderId: order.id,
        number: order.number,
        sourceId: `${order.id}#${nextSeq}`,
        amount,
      },
      manager,
    );
    order.glEventSeq = nextSeq;
  }

  private async itemUnitCost(
    tenantId: string,
    itemId: string,
    manager: EntityManager,
  ): Promise<number> {
    const item = await manager.getRepository(ItemEntity).findOne({
      where: { tenantId, id: itemId },
      select: ['unitCost'],
    });
    return Number(item?.unitCost ?? 0);
  }

  private applyShipStatus(order: SalesOrderEntity, lines: SalesOrderLineEntity[]): void {
    const fullyShipped = lines.every(
      (line) => Number(line.shippedQuantity) >= Number(line.quantity) - 1e-9,
    );
    const anyShipped = lines.some((line) => Number(line.shippedQuantity) > 0);
    order.status = fullyShipped
      ? SalesOrderStatus.SHIPPED
      : anyShipped
        ? SalesOrderStatus.PARTIALLY_SHIPPED
        : SalesOrderStatus.CONFIRMED;
  }
}
