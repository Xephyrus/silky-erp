import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesInvoiceStatus,
  SalesOrderStatus,
  StockMovementType,
} from '@silky/common';
import {
  computeOrderTotal,
  formatCreditLimitExceededMessage,
  isCreditLimitExceeded,
} from './sales-credit.util.js';
import type {
  ConfirmSalesOrderRequest,
  CreateSalesOrderPurchaseRequest,
  CreateSalesOrderRequest,
  ListSalesOrdersQuery,
  PageMeta,
  PurchaseOrderDto,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  ShipSalesOrderRequest,
  SubmitSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateSalesOrderRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { computeUninvoicedAmount } from '../../common/invoice-amount.util.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { sumLineAmount } from '../approval/document-amount.util.js';
import { FinanceService } from '../finance/finance.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { PriceListService } from './price-list.service.js';

@Injectable()
export class SalesOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly financeService: FinanceService,
    private readonly priceListService: PriceListService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
  ) {}

  async listSalesOrders(
    tenantId: string,
    query: ListSalesOrdersQuery = {},
  ): Promise<{ items: SalesOrderDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesOrders
      .createQueryBuilder('so')
      .where('so.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesOrderStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('so.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(so.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.customerId) {
      qb.andWhere('so.customerId = :customerId', { customerId: query.customerId });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('so.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('so.createdAt <= :to', { to });
    }

    qb.orderBy('so.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toSalesOrderDto(row)));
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

  async getSalesOrder(tenantId: string, orderId: string): Promise<SalesOrderDto> {
    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    return this.toSalesOrderDto(order);
  }

  async createSalesOrder(
    tenantId: string,
    input: CreateSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    for (const line of input.lines ?? []) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }
    const pricedLines = await this.priceListService.resolvePricedLines(
      tenantId,
      input.customerId,
      input.lines ?? [],
      'Sales order',
    );

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const lines = manager.getRepository(SalesOrderLineEntity);

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('SO'),
          customerId: input.customerId,
          warehouseId: null,
          status: SalesOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await lines.save(
        pricedLines.map((line) =>
          lines.create({
            tenantId,
            salesOrderId: order.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            shippedQuantity: '0',
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toSalesOrderDto(
        order,
        await lines.find({ where: { salesOrderId: order.id, tenantId } }),
      );
    });
  }

  async deleteSalesOrder(tenantId: string, orderId: string): Promise<void> {
    await this.assertNoActiveLinkedPurchaseOrders(tenantId, orderId);
    await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const lines = manager.getRepository(SalesOrderLineEntity);
      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete order in status ${order.status}`);
      }
      await lines.delete({ salesOrderId: order.id, tenantId });
      await orders.remove(order);
    });
  }

  async updateSalesOrder(
    tenantId: string,
    orderId: string,
    input: UpdateSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    if (input.customerId === undefined && input.lines === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('Sales order requires at least one line');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const lines = manager.getRepository(SalesOrderLineEntity);

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot update order in status ${order.status}`);
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('Customer not found');
        }
        order.customerId = input.customerId;
        await orders.save(order);
      }

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
        }
        const pricedLines = await this.priceListService.resolvePricedLines(
          tenantId,
          order.customerId,
          input.lines,
          'Sales order',
        );
        await lines.delete({ salesOrderId: order.id, tenantId });
        await lines.save(
          pricedLines.map((line) =>
            lines.create({
              tenantId,
              salesOrderId: order.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              shippedQuantity: '0',
              unitPrice: String(line.unitPrice),
            }),
          ),
        );
      }

      return this.toSalesOrderDto(
        order,
        await lines.find({ where: { salesOrderId: order.id, tenantId } }),
      );
    });
  }

  async submitSalesOrder(
    tenantId: string,
    orderId: string,
    input: SubmitSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required to submit');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot submit order in status ${order.status}`);
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      order.status = SalesOrderStatus.PENDING_APPROVAL;
      order.warehouseId = warehouseId;
      await orders.save(order);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SALES_ORDER,
          documentId: order.id,
          documentAmount: sumLineAmount(lines),
        },
        manager,
      );
      return this.toSalesOrderDto(order, lines);
    });
  }

  /** Direct confirm is disabled; use submit + approval. */
  async confirmSalesOrder(
    _tenantId: string,
    _orderId: string,
    _input: ConfirmSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    throw new BadRequestException(
      'Sales orders must be submitted for approval; confirmation runs on approve',
    );
  }

  async applyApprovedSalesOrder(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SalesOrderEntity);
    const linesRepo = manager.getRepository(SalesOrderLineEntity);

    const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (order.status !== SalesOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Cannot approve sales order in status ${order.status}`,
      );
    }
    const warehouseId = order.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required on pending sales order');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
    const customers = manager.getRepository(CustomerEntity);
    const customer = await findOneForUpdate(manager, customers, {
      id: order.customerId,
      tenantId,
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    await this.assertCustomerCreditForOrder(
      tenantId,
      order.customerId,
      lines,
      order.id,
      manager,
      customer,
    );

    for (const line of lines) {
      const openQty = Number(line.quantity) - Number(line.shippedQuantity);
      if (openQty <= 0) {
        continue;
      }
      await this.inventoryService.reserveStock({
        tenantId,
        itemId: line.itemId,
        warehouseId,
        quantity: openQty,
        manager,
      });
    }

    order.status = SalesOrderStatus.CONFIRMED;
    order.orderedAt = new Date();
    await orders.save(order);
  }

  async revertSalesOrderApproval(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SalesOrderEntity);
    const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (order.status !== SalesOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Cannot revert sales order approval in status ${order.status}`,
      );
    }
    order.status = SalesOrderStatus.DRAFT;
    order.warehouseId = null;
    await orders.save(order);
  }

  async cancelSalesOrder(tenantId: string, orderId: string): Promise<SalesOrderDto> {
    await this.assertNoActiveLinkedPurchaseOrders(tenantId, orderId);
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (
        order.status !== SalesOrderStatus.DRAFT &&
        order.status !== SalesOrderStatus.PENDING_APPROVAL &&
        order.status !== SalesOrderStatus.CONFIRMED
      ) {
        throw new BadRequestException(`Cannot cancel order in status ${order.status}`);
      }

      if (order.status === SalesOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.SALES_ORDER,
          order.id,
          manager,
        );
      }

      const lines = await linesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      if (lines.some((line) => Number(line.shippedQuantity) > 0)) {
        throw new BadRequestException('Cannot cancel sales order with shipped quantity');
      }

      if (order.status === SalesOrderStatus.CONFIRMED && order.warehouseId) {
        for (const line of lines) {
          const openQty = Number(line.quantity);
          if (openQty <= 0) {
            continue;
          }
          await this.inventoryService.releaseReservation({
            tenantId,
            itemId: line.itemId,
            warehouseId: order.warehouseId,
            quantity: openQty,
            manager,
          });
        }
      }

      order.status = SalesOrderStatus.CANCELLED;
      await orders.save(order);
      return this.toSalesOrderDto(order, lines);
    });
  }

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
        throw new NotFoundException('Sales order not found');
      }
      if (
        order.status !== SalesOrderStatus.CONFIRMED &&
        order.status !== SalesOrderStatus.PARTIALLY_SHIPPED
      ) {
        throw new BadRequestException(`Cannot ship order in status ${order.status}`);
      }
      if (!order.warehouseId) {
        throw new BadRequestException('Sales order has no reserved warehouse; re-confirm required');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException(
          'Ship warehouse must match the warehouse reserved at confirm',
        );
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const shipPlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.shippedQuantity),
        }));

      for (const plan of shipPlan) {
        const qty = plan.quantity;
        if (qty == null || qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException(`Sales order line not found: ${plan.lineId}`);
        }

        const remaining = Number(line.quantity) - Number(line.shippedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException(
            `Ship quantity ${qty} exceeds remaining ${remaining} on line ${line.id}`,
          );
        }

        const sliceSpecified =
          Boolean(plan.binId?.trim()) && plan.lotCode !== undefined;
        // Soft reserve on confirm is warehouse-FIFO (anonymous). Always release
        // FIFO here; optional bin/lot only selects the physical outbound slice.
        await this.inventoryService.releaseReservation({
          tenantId,
          itemId: line.itemId,
          warehouseId: order.warehouseId,
          quantity: qty,
          manager,
        });

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          ...(sliceSpecified
            ? { binId: plan.binId!.trim(), lotCode: plan.lotCode }
            : {}),
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'sales_order',
          referenceId: order.id,
          manager,
        });

        line.shippedQuantity = String(Number(line.shippedQuantity) + qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      this.applyShipStatus(order, refreshed);
      await orders.save(order);

      return this.toSalesOrderDto(order, refreshed);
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
        throw new NotFoundException('Sales order not found');
      }
      if (
        order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
        order.status !== SalesOrderStatus.SHIPPED
      ) {
        throw new BadRequestException(`Cannot unship order in status ${order.status}`);
      }
      if (!order.warehouseId) {
        throw new BadRequestException('Sales order has no reserved warehouse');
      }
      if (input.warehouseId !== order.warehouseId) {
        throw new BadRequestException(
          'Unship warehouse must match the warehouse reserved at confirm',
        );
      }

      const openInvoice = await manager.getRepository(SalesInvoiceEntity).findOne({
        where: {
          tenantId,
          salesOrderId: order.id,
          status: Not(SalesInvoiceStatus.CANCELLED),
        },
      });
      if (openInvoice) {
        throw new BadRequestException(
          'Cannot unship sales order with an active sales invoice; cancel the invoice first',
        );
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unshipPlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.shippedQuantity),
        }));

      for (const plan of unshipPlan) {
        const qty = plan.quantity;
        if (qty == null || qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException(`Sales order line not found: ${plan.lineId}`);
        }

        const shipped = Number(line.shippedQuantity);
        if (qty > shipped + 1e-9) {
          throw new BadRequestException(
            `Unship quantity ${qty} exceeds shipped ${shipped} on line ${line.id}`,
          );
        }

        const sliceBin = plan.binId ?? input.binId;
        const sliceLot = plan.lotCode ?? input.lotCode;
        const sliceSpecified =
          Boolean(sliceBin?.trim()) && sliceLot !== undefined;
        const restored = await this.inventoryService.reversePriorOutbound({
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

        line.shippedQuantity = String(shipped - qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      this.applyShipStatus(order, refreshed);
      await orders.save(order);

      return this.toSalesOrderDto(order, refreshed);
    });
  }

  async getSalesOrderPurchaseShortage(
    tenantId: string,
    orderId: string,
    warehouseIdRaw: string,
  ): Promise<SalesOrderPurchaseShortageDto> {
    const warehouseId = warehouseIdRaw?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException(
        `Purchase shortage is only available for DRAFT sales orders (status ${order.status})`,
      );
    }

    const lines = await this.salesOrderLines.find({
      where: { salesOrderId: order.id, tenantId },
    });
    return this.buildPurchaseShortage(tenantId, order.id, warehouseId, lines);
  }

  async createPurchaseOrderFromSalesOrder(
    tenantId: string,
    orderId: string,
    input: CreateSalesOrderPurchaseRequest,
  ): Promise<PurchaseOrderDto> {
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required');
    }
    if (!input.vendorId?.trim()) {
      throw new BadRequestException('vendorId is required');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException(
        `Cannot create purchase from sales order in status ${order.status}`,
      );
    }

    const soLines = await this.salesOrderLines.find({
      where: { salesOrderId: order.id, tenantId },
    });
    const shortage = await this.buildPurchaseShortage(
      tenantId,
      order.id,
      warehouseId,
      soLines,
    );
    const shortageByItem = new Map(
      shortage.lines
        .filter((line) => line.shortageQuantity > 1e-9)
        .map((line) => [line.itemId, line]),
    );
    if (!shortageByItem.size) {
      throw new BadRequestException('Sales order has no purchase shortage at this warehouse');
    }

    const requested =
      input.lines ??
      [...shortageByItem.values()].map((line) => ({
        itemId: line.itemId,
        quantity: line.shortageQuantity,
        unitPrice: 0,
      }));

    if (!requested.length) {
      throw new BadRequestException('Purchase order requires at least one line');
    }

    const poLines: Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      salesOrderLineId: string | null;
    }> = [];
    const seen = new Set<string>();
    for (const line of requested) {
      if (seen.has(line.itemId)) {
        throw new BadRequestException('Duplicate item on purchase lines');
      }
      seen.add(line.itemId);
      const short = shortageByItem.get(line.itemId);
      if (!short) {
        throw new BadRequestException(`Item ${line.itemId} has no shortage to purchase`);
      }
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('Line quantity must be positive');
      }
      if (line.quantity > short.shortageQuantity + 1e-9) {
        throw new BadRequestException(
          `Quantity ${line.quantity} exceeds shortage ${short.shortageQuantity} for item ${line.itemId}`,
        );
      }
      const unitPrice = line.unitPrice === undefined ? 0 : line.unitPrice;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException('Line unit price must be >= 0');
      }
      poLines.push({
        itemId: line.itemId,
        quantity: line.quantity,
        unitPrice,
        salesOrderLineId: short.salesOrderLineId,
      });
    }

    return this.purchaseService.createPurchaseOrderFromSalesOrder(tenantId, {
      vendorId: input.vendorId,
      salesOrderId: order.id,
      lines: poLines,
    });
  }

  async toSalesOrderDto(
    row: SalesOrderEntity,
    lines?: SalesOrderLineEntity[],
  ): Promise<SalesOrderDto> {
    const resolvedLines =
      lines ??
      (await this.salesOrderLines.find({
        where: { salesOrderId: row.id, tenantId: row.tenantId },
      }));
    const linkedPurchaseOrderIds = await this.purchaseService.listLinkedPurchaseOrderIds(
      row.tenantId,
      row.id,
    );

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      linkedPurchaseOrderIds,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        shippedQuantity: Number(line.shippedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
    };
  }

  private async assertCustomerCreditForOrder(
    tenantId: string,
    customerId: string,
    lines: Array<{ quantity: string | number; unitPrice: string | number }>,
    excludeOrderId?: string,
    manager?: EntityManager,
    lockedCustomer?: CustomerEntity,
  ): Promise<void> {
    const customer =
      lockedCustomer ??
      (await (manager
        ? manager.getRepository(CustomerEntity)
        : this.customers
      ).findOne({ where: { id: customerId, tenantId } }));
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    if (customer.creditLimit == null || customer.creditLimit === '') {
      return;
    }
    const limit = Number(customer.creditLimit);
    const openAr = await this.financeService.getCustomerOpenArNet(
      tenantId,
      customerId,
    );
    const openSo = await this.getCustomerOpenSalesOrderExposure(
      tenantId,
      customerId,
      excludeOrderId,
      manager,
    );
    const orderTotal = computeOrderTotal(lines);
    if (
      isCreditLimitExceeded({
        creditLimit: limit,
        openAr,
        openSo,
        orderTotal,
      })
    ) {
      throw new BadRequestException(
        formatCreditLimitExceededMessage({
          creditLimit: limit,
          openAr,
          openSo,
          orderTotal,
        }),
      );
    }
  }

  /**
   * Uninvoiced commitment on CONFIRMED / PARTIALLY_SHIPPED / SHIPPED orders.
   * For each open order, exposure = ordered total - already-issued invoice
   * amounts. Issued amounts are counted in open AR instead, so subtracting
   * them avoids double counting while still counting the remaining (possibly
   * unshipped) order value.
   */
  private async getCustomerOpenSalesOrderExposure(
    tenantId: string,
    customerId: string,
    excludeOrderId?: string,
    manager?: EntityManager,
  ): Promise<number> {
    const openStatuses = [
      SalesOrderStatus.CONFIRMED,
      SalesOrderStatus.PARTIALLY_SHIPPED,
      SalesOrderStatus.SHIPPED,
    ];
    const ordersRepo = manager
      ? manager.getRepository(SalesOrderEntity)
      : this.salesOrders;
    const invoicesRepo = manager
      ? manager.getRepository(SalesInvoiceEntity)
      : this.salesInvoices;
    const linesRepo = manager
      ? manager.getRepository(SalesOrderLineEntity)
      : this.salesOrderLines;

    const orders = await ordersRepo.find({
      where: {
        tenantId,
        customerId,
        status: In(openStatuses),
        ...(excludeOrderId ? { id: Not(excludeOrderId) } : {}),
      },
    });
    if (orders.length === 0) {
      return 0;
    }
    const orderIds = orders.map((row) => row.id);
    const [lines, invoices] = await Promise.all([
      linesRepo.find({
        where: { tenantId, salesOrderId: In(orderIds) },
      }),
      invoicesRepo.find({
        where: {
          tenantId,
          salesOrderId: In(orderIds),
          status: In([
            SalesInvoiceStatus.ISSUED,
            SalesInvoiceStatus.PARTIALLY_PAID,
            SalesInvoiceStatus.PAID,
          ]),
        },
        select: ['salesOrderId', 'totalAmount'],
      }),
    ]);

    const orderedByOrder = new Map<string, number>();
    for (const line of lines) {
      orderedByOrder.set(
        line.salesOrderId,
        (orderedByOrder.get(line.salesOrderId) ?? 0) +
          Number(line.quantity) * Number(line.unitPrice),
      );
    }
    const invoicedByOrder = new Map<string, number>();
    for (const invoice of invoices) {
      invoicedByOrder.set(
        invoice.salesOrderId,
        (invoicedByOrder.get(invoice.salesOrderId) ?? 0) +
          Number(invoice.totalAmount),
      );
    }

    return orders.reduce(
      (sum, order) =>
        sum +
        computeUninvoicedAmount(
          orderedByOrder.get(order.id) ?? 0,
          invoicedByOrder.get(order.id) ?? 0,
        ),
      0,
    );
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

  private async buildPurchaseShortage(
    tenantId: string,
    salesOrderId: string,
    warehouseId: string,
    lines: SalesOrderLineEntity[],
  ): Promise<SalesOrderPurchaseShortageDto> {
    const openByItem = new Map<
      string,
      { openQuantity: number; salesOrderLineId: string | null }
    >();
    for (const line of lines) {
      const openQty = Number(line.quantity) - Number(line.shippedQuantity);
      if (openQty <= 1e-9) {
        continue;
      }
      const existing = openByItem.get(line.itemId);
      if (existing) {
        existing.openQuantity += openQty;
      } else {
        openByItem.set(line.itemId, {
          openQuantity: openQty,
          salesOrderLineId: line.id,
        });
      }
    }

    const covered = await this.purchaseService.sumCoveredQuantityByItem(
      tenantId,
      salesOrderId,
    );
    const levels = await this.inventoryService.listStockLevels(tenantId, {
      warehouseId,
    });
    const availableByItem = new Map<string, number>();
    for (const level of levels) {
      availableByItem.set(
        level.itemId,
        (availableByItem.get(level.itemId) ?? 0) + level.availableQuantity,
      );
    }

    const shortageLines = [...openByItem.entries()].map(([itemId, open]) => {
      const availableQuantity = availableByItem.get(itemId) ?? 0;
      const coveredByPoQuantity = covered.get(itemId) ?? 0;
      const shortageQuantity = Math.max(
        0,
        open.openQuantity - availableQuantity - coveredByPoQuantity,
      );
      return {
        itemId,
        salesOrderLineId: open.salesOrderLineId,
        openQuantity: open.openQuantity,
        availableQuantity,
        coveredByPoQuantity,
        shortageQuantity,
      };
    });

    return {
      salesOrderId,
      warehouseId,
      lines: shortageLines,
    };
  }

  private async assertNoActiveLinkedPurchaseOrders(
    tenantId: string,
    salesOrderId: string,
  ): Promise<void> {
    if (await this.purchaseService.hasActiveLinkedPurchaseOrders(tenantId, salesOrderId)) {
      throw new BadRequestException(
        'Cannot cancel or delete sales order with active linked purchase orders; cancel or delete those POs first',
      );
    }
  }
}
