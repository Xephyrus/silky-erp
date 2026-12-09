import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  StockMovementType,
} from '@silky/common';
import type {
  CreatePurchaseOrderRequest,
  ListPurchaseOrdersQuery,
  PageMeta,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
} from '@silky/contracts';
import {
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { sumLineAmount } from '../approval/document-amount.util.js';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class PurchaseOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
  ) {}

  async listPurchaseOrders(
    tenantId: string,
    query: ListPurchaseOrdersQuery = {},
  ): Promise<{ items: PurchaseOrderDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseOrders
      .createQueryBuilder('po')
      .where('po.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseOrderStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('po.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(po.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.vendorId) {
      qb.andWhere('po.vendorId = :vendorId', { vendorId: query.vendorId });
    }

    if (query.salesOrderId) {
      qb.andWhere('po.salesOrderId = :salesOrderId', {
        salesOrderId: query.salesOrderId,
      });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('po.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('po.createdAt <= :to', { to });
    }

    qb.orderBy('po.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toPurchaseOrderDto(row)));
    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    const order = await this.purchaseOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    return this.toPurchaseOrderDto(order);
  }

  async createPurchaseOrder(
    tenantId: string,
    input: CreatePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Purchase order requires at least one line');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    for (const [index, line] of input.lines.entries()) {
      this.assertPoLineAmounts(line, index);
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('PO'),
          vendorId: input.vendorId,
          salesOrderId: null,
          warehouseId: null,
          status: PurchaseOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            purchaseOrderId: order.id,
            itemId: line.itemId,
            salesOrderLineId: null,
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toPurchaseOrderDto(
        order,
        await lines.find({ where: { purchaseOrderId: order.id, tenantId } }),
      );
    });
  }

  async deletePurchaseOrder(tenantId: string, orderId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);
      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete order in status ${order.status}`);
      }
      await lines.delete({ purchaseOrderId: order.id, tenantId });
      await orders.remove(order);
    });
  }

  async updatePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: UpdatePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    if (input.vendorId === undefined && input.lines === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('Purchase order requires at least one line');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot update order in status ${order.status}`);
      }

      if (input.vendorId !== undefined) {
        const vendor = await this.vendors.findOne({
          where: { id: input.vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('Vendor not found');
        }
        order.vendorId = input.vendorId;
        await orders.save(order);
      }

      if (input.lines !== undefined) {
        for (const [index, line] of input.lines.entries()) {
          this.assertPoLineAmounts(line, index);
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
        }
        await lines.delete({ purchaseOrderId: order.id, tenantId });
        await lines.save(
          input.lines.map((line) =>
            lines.create({
              tenantId,
              purchaseOrderId: order.id,
              itemId: line.itemId,
              salesOrderLineId: null,
              quantity: String(line.quantity),
              receivedQuantity: '0',
              unitPrice: String(line.unitPrice),
            }),
          ),
        );
      }

      return this.toPurchaseOrderDto(
        order,
        await lines.find({ where: { purchaseOrderId: order.id, tenantId } }),
      );
    });
  }

  /**
   * Create a DRAFT PO linked to a sales order. Caller validates shortage lines.
   */
  async createPurchaseOrderFromSalesOrder(
    tenantId: string,
    input: {
      vendorId: string;
      salesOrderId: string;
      lines: Array<{
        itemId: string;
        quantity: number;
        unitPrice: number;
        salesOrderLineId: string | null;
      }>;
    },
  ): Promise<PurchaseOrderDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Purchase order requires at least one line');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    for (const [index, line] of input.lines.entries()) {
      this.assertPoLineAmounts(line, index);
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('PO'),
          vendorId: input.vendorId,
          salesOrderId: input.salesOrderId,
          warehouseId: null,
          status: PurchaseOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            purchaseOrderId: order.id,
            itemId: line.itemId,
            salesOrderLineId: line.salesOrderLineId,
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toPurchaseOrderDto(
        order,
        await lines.find({ where: { purchaseOrderId: order.id, tenantId } }),
      );
    });
  }

  async listLinkedPurchaseOrderIds(
    tenantId: string,
    salesOrderId: string,
    options?: { includeCancelled?: boolean },
  ): Promise<string[]> {
    const qb = this.purchaseOrders
      .createQueryBuilder('po')
      .select('po.id', 'id')
      .where('po.tenantId = :tenantId', { tenantId })
      .andWhere('po.salesOrderId = :salesOrderId', { salesOrderId });
    if (!options?.includeCancelled) {
      qb.andWhere('po.status != :cancelled', {
        cancelled: PurchaseOrderStatus.CANCELLED,
      });
    }
    const rows = await qb.getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  async hasActiveLinkedPurchaseOrders(
    tenantId: string,
    salesOrderId: string,
  ): Promise<boolean> {
    const ids = await this.listLinkedPurchaseOrderIds(tenantId, salesOrderId);
    return ids.length > 0;
  }

  /** Sum open PO quantities by item for non-cancelled POs linked to an SO. */
  async sumCoveredQuantityByItem(
    tenantId: string,
    salesOrderId: string,
  ): Promise<Map<string, number>> {
    const orders = await this.purchaseOrders.find({
      where: { tenantId, salesOrderId },
    });
    const activeIds = orders
      .filter((order) => order.status !== PurchaseOrderStatus.CANCELLED)
      .map((order) => order.id);
    const covered = new Map<string, number>();
    if (!activeIds.length) {
      return covered;
    }
    const lines = await this.purchaseOrderLines
      .createQueryBuilder('line')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.purchaseOrderId IN (:...activeIds)', { activeIds })
      .getMany();
    for (const line of lines) {
      const qty = Number(line.quantity);
      covered.set(line.itemId, (covered.get(line.itemId) ?? 0) + qty);
    }
    return covered;
  }

  async submitPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot submit order in status ${order.status}`);
      }

      const lines = await manager.getRepository(PurchaseOrderLineEntity).find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      order.status = PurchaseOrderStatus.PENDING_APPROVAL;
      await orders.save(order);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.PURCHASE_ORDER,
          documentId: order.id,
          documentAmount: sumLineAmount(lines),
        },
        manager,
      );
      return this.toPurchaseOrderDto(order, lines);
    });
  }

  async applyApprovedPurchaseOrder(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(PurchaseOrderEntity);
    const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    if (order.status !== PurchaseOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Cannot approve purchase order in status ${order.status}`,
      );
    }
    order.status = PurchaseOrderStatus.SUBMITTED;
    order.orderedAt = new Date();
    await orders.save(order);
  }

  async revertPurchaseOrderApproval(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(PurchaseOrderEntity);
    const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    if (order.status !== PurchaseOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Cannot revert purchase order approval in status ${order.status}`,
      );
    }
    order.status = PurchaseOrderStatus.DRAFT;
    await orders.save(order);
  }

  async cancelPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const linesRepo = manager.getRepository(PurchaseOrderLineEntity);
      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (
        order.status !== PurchaseOrderStatus.DRAFT &&
        order.status !== PurchaseOrderStatus.PENDING_APPROVAL &&
        order.status !== PurchaseOrderStatus.SUBMITTED
      ) {
        throw new BadRequestException(`Cannot cancel order in status ${order.status}`);
      }

      const lines = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
        throw new BadRequestException('Cannot cancel purchase order with received quantity');
      }

      if (order.status === PurchaseOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.PURCHASE_ORDER,
          order.id,
          manager,
        );
      }

      order.status = PurchaseOrderStatus.CANCELLED;
      await orders.save(order);
      return this.toPurchaseOrderDto(order, lines);
    });
  }

  async receivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: ReceivePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const linesRepo = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (
        order.status !== PurchaseOrderStatus.SUBMITTED &&
        order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException(`Cannot receive order in status ${order.status}`);
      }
      if (order.warehouseId && order.warehouseId !== input.warehouseId) {
        throw new BadRequestException(
          'Receive warehouse must match the warehouse locked on first receive',
        );
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const receivePlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.receivedQuantity),
        }));

      for (const plan of receivePlan) {
        const qty = plan.quantity;
        if (qty == null || qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException(`Purchase order line not found: ${plan.lineId}`);
        }

        const remaining = Number(line.quantity) - Number(line.receivedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException(
            `Receive quantity ${qty} exceeds remaining ${remaining} on line ${line.id}`,
          );
        }

        line.receivedQuantity = String(Number(line.receivedQuantity) + qty);
        await linesRepo.save(line);

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          binId: plan.binId ?? input.binId,
          lotCode: plan.lotCode ?? input.lotCode,
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'purchase_order',
          referenceId: order.id,
          manager,
        });
      }

      if (!order.warehouseId) {
        order.warehouseId = input.warehouseId;
      }

      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      this.applyReceiveStatus(order, refreshed);
      await orders.save(order);

      return this.toPurchaseOrderDto(order, refreshed);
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
        throw new NotFoundException('Purchase order not found');
      }
      if (
        order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
        order.status !== PurchaseOrderStatus.RECEIVED
      ) {
        throw new BadRequestException(`Cannot unreceive order in status ${order.status}`);
      }
      if (!order.warehouseId) {
        throw new BadRequestException('Purchase order has no locked receive warehouse');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException(
          'Unreceive warehouse must match the warehouse locked on first receive',
        );
      }

      const openInvoice = await manager.getRepository(PurchaseInvoiceEntity).findOne({
        where: {
          tenantId,
          purchaseOrderId: order.id,
          status: Not(PurchaseInvoiceStatus.CANCELLED),
        },
      });
      if (openInvoice) {
        throw new BadRequestException(
          'Cannot unreceive purchase order with an active purchase invoice; cancel the invoice first',
        );
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unreceivePlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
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
          throw new BadRequestException(`Purchase order line not found: ${plan.lineId}`);
        }

        const received = Number(line.receivedQuantity);
        if (qty > received + 1e-9) {
          throw new BadRequestException(
            `Unreceive quantity ${qty} exceeds received ${received} on line ${line.id}`,
          );
        }

        const sliceBin = plan.binId ?? input.binId;
        const sliceLot = plan.lotCode ?? input.lotCode;
        const sliceSpecified =
          Boolean(sliceBin?.trim()) && sliceLot !== undefined;
        await this.inventoryService.reversePriorInbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          inboundReferenceType: 'purchase_order',
          reverseReferenceType: 'purchase_order_unreceive',
          referenceId: order.id,
          manager,
          ...(sliceSpecified
            ? { binId: sliceBin!.trim(), lotCode: sliceLot }
            : {}),
        });

        line.receivedQuantity = String(received - qty);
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

      return this.toPurchaseOrderDto(order, refreshed);
    });
  }

  private assertPoLineAmounts(
    line: { quantity: unknown; unitPrice: unknown },
    index?: number,
  ): void {
    const label = index == null ? 'Line' : `lines[${index}]`;
    const qty = Number(line.quantity);
    if (!Number.isFinite(qty) || !(qty > 0)) {
      throw new BadRequestException(
        `${label}.quantity must be a positive number`,
      );
    }
    const unitPrice = Number(line.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new BadRequestException(
        `${label}.unitPrice must be a non-negative number`,
      );
    }
  }

  private applyReceiveStatus(
    order: PurchaseOrderEntity,
    lines: PurchaseOrderLineEntity[],
  ): void {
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

  async toPurchaseOrderDto(
    row: PurchaseOrderEntity,
    lines?: PurchaseOrderLineEntity[],
  ): Promise<PurchaseOrderDto> {
    const resolvedLines =
      lines ??
      (await this.purchaseOrderLines.find({
        where: { purchaseOrderId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      salesOrderId: row.salesOrderId ?? null,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        receivedQuantity: Number(line.receivedQuantity),
        unitPrice: Number(line.unitPrice),
        salesOrderLineId: line.salesOrderLineId ?? null,
      })),
    };
  }
}
