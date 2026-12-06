import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuoteStatus,
  SalesReturnStatus,
  StockMovementType,
} from '@silky/common';
import type {
  ConfirmSalesOrderRequest,
  ConfirmSalesReturnRequest,
  ConvertSalesQuoteResult,
  CreateCustomerRequest,
  CreateSalesOrderPurchaseRequest,
  CreateSalesQuoteRequest,
  CreateSalesReturnRequest,
  ListMasterQuery,
  CreateSalesOrderRequest,
  CustomerDto,
  ListSalesOrdersQuery,
  ListSalesQuotesQuery,
  ListSalesReturnsQuery,
  PageMeta,
  PurchaseOrderDto,
  ReceiveSalesReturnRequest,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdateSalesOrderRequest,
  UpdateSalesQuoteRequest,
  UpdateSalesReturnRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';

@Injectable()
export class SalesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(SalesQuoteEntity)
    private readonly salesQuotes: Repository<SalesQuoteEntity>,
    @InjectRepository(SalesQuoteLineEntity)
    private readonly salesQuoteLines: Repository<SalesQuoteLineEntity>,
    @InjectRepository(SalesReturnEntity)
    private readonly salesReturns: Repository<SalesReturnEntity>,
    @InjectRepository(SalesReturnLineEntity)
    private readonly salesReturnLines: Repository<SalesReturnLineEntity>,
  ) {}

  async listCustomers(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<CustomerDto[]> {
    const rows = await this.customers.find({
      where: query.deletedOnly
        ? { tenantId, deletedAt: Not(IsNull()) }
        : { tenantId },
      withDeleted: Boolean(query.deletedOnly),
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toCustomerDto(row));
  }

  async getCustomer(tenantId: string, customerId: string): Promise<CustomerDto> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('Customer not found');
    }
    return this.toCustomerDto(row);
  }

  async createCustomer(
    tenantId: string,
    input: CreateCustomerRequest,
  ): Promise<CustomerDto> {
    const code = input.code.trim();
    await this.assertUniqueCustomerCode(tenantId, code);
    const contact = this.normalizePartnerContact(input);
    const saved = await this.customers.save(
      this.customers.create({
        tenantId,
        code,
        name: input.name.trim(),
        ...contact,
      }),
    );
    return this.toCustomerDto(saved);
  }

  async updateCustomer(
    tenantId: string,
    customerId: string,
    input: UpdateCustomerRequest,
  ): Promise<CustomerDto> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('Customer not found');
    }
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.contactName === undefined &&
      input.contactPhone === undefined &&
      input.contactEmail === undefined &&
      input.address === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueCustomerCode(tenantId, code, customerId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    if (input.contactName !== undefined) {
      row.contactName = this.normalizeOptionalText(input.contactName, 120);
    }
    if (input.contactPhone !== undefined) {
      row.contactPhone = this.normalizeOptionalText(input.contactPhone, 64);
    }
    if (input.contactEmail !== undefined) {
      row.contactEmail = this.normalizeOptionalText(input.contactEmail, 320);
    }
    if (input.address !== undefined) {
      row.address = this.normalizeOptionalText(input.address, 500);
    }
    return this.toCustomerDto(await this.customers.save(row));
  }

  async deleteCustomer(tenantId: string, customerId: string): Promise<void> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('Customer not found');
    }

    const openStatuses = [
      SalesOrderStatus.DRAFT,
      SalesOrderStatus.CONFIRMED,
      SalesOrderStatus.PARTIALLY_SHIPPED,
    ];
    const openOrders = await this.salesOrders
      .createQueryBuilder('so')
      .where('so.tenantId = :tenantId', { tenantId })
      .andWhere('so.customerId = :customerId', { customerId })
      .andWhere('so.status IN (:...statuses)', { statuses: openStatuses })
      .getCount();
    if (openOrders > 0) {
      throw new BadRequestException('Cannot delete customer with open sales orders');
    }

    await this.customers.softRemove(row);
  }

  async restoreCustomer(tenantId: string, customerId: string): Promise<CustomerDto> {
    const row = await this.customers.findOne({
      where: { id: customerId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('Customer not found');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('Customer is not deleted');
    }
    await this.customers.recover(row);
    return this.toCustomerDto(row);
  }

  private async assertUniqueCustomerCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.customers.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException(`Customer code already exists: ${code}`);
    }
  }

  private normalizeOptionalText(
    value: string | null | undefined,
    maxLen: number,
  ): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException(`Text must be at most ${maxLen} characters`);
    }
    return trimmed;
  }

  private normalizePartnerContact(input: {
    contactName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    address?: string | null;
  }): {
    contactName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    address: string | null;
  } {
    return {
      contactName: this.normalizeOptionalText(input.contactName, 120),
      contactPhone: this.normalizeOptionalText(input.contactPhone, 64),
      contactEmail: this.normalizeOptionalText(input.contactEmail, 320),
      address: this.normalizeOptionalText(input.address, 500),
    };
  }

  private toCustomerDto(row: CustomerEntity): CustomerDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      contactName: row.contactName ?? null,
      contactPhone: row.contactPhone ?? null,
      contactEmail: row.contactEmail ?? null,
      address: row.address ?? null,
    };
  }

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
    const items = await Promise.all(rows.map((row) => this.toDto(row)));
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
    return this.toDto(order);
  }

  async createSalesOrder(
    tenantId: string,
    input: CreateSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Sales order requires at least one line');
    }

    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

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
        input.lines.map((line) =>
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

      return this.toDto(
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
        await lines.delete({ salesOrderId: order.id, tenantId });
        await lines.save(
          input.lines.map((line) =>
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

      return this.toDto(
        order,
        await lines.find({ where: { salesOrderId: order.id, tenantId } }),
      );
    });
  }

  async confirmSalesOrder(
    tenantId: string,
    orderId: string,
    input: ConfirmSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required to confirm');
    }
    await this.inventoryService.assertWarehouse(tenantId, warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException(`Cannot confirm order in status ${order.status}`);
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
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
      order.warehouseId = warehouseId;
      await orders.save(order);
      return this.toDto(order, lines);
    });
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
        order.status !== SalesOrderStatus.CONFIRMED
      ) {
        throw new BadRequestException(`Cannot cancel order in status ${order.status}`);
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
      return this.toDto(order, lines);
    });
  }

  async shipSalesOrder(
    tenantId: string,
    orderId: string,
    input: ShipSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    await this.inventoryService.assertWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (
        order.status === SalesOrderStatus.DRAFT ||
        order.status === SalesOrderStatus.CANCELLED ||
        order.status === SalesOrderStatus.SHIPPED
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
        await this.inventoryService.releaseReservation({
          tenantId,
          itemId: line.itemId,
          warehouseId: order.warehouseId,
          quantity: qty,
          manager,
          ...(sliceSpecified
            ? { binId: plan.binId!.trim(), lotCode: plan.lotCode }
            : {}),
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

      return this.toDto(order, refreshed);
    });
  }

  async unshipSalesOrder(
    tenantId: string,
    orderId: string,
    input: UnshipSalesOrderRequest,
  ): Promise<SalesOrderDto> {
    await this.inventoryService.assertWarehouse(tenantId, input.warehouseId);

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

      return this.toDto(order, refreshed);
    });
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

  async getSalesOrderPurchaseShortage(
    tenantId: string,
    orderId: string,
    warehouseIdRaw: string,
  ): Promise<SalesOrderPurchaseShortageDto> {
    const warehouseId = warehouseIdRaw?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required');
    }
    await this.inventoryService.assertWarehouse(tenantId, warehouseId);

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
    await this.inventoryService.assertWarehouse(tenantId, warehouseId);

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

  private async toDto(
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

  async listSalesReturns(
    tenantId: string,
    query: ListSalesReturnsQuery = {},
  ): Promise<{ items: SalesReturnDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesReturns
      .createQueryBuilder('sr')
      .where('sr.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesReturnStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('sr.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(sr.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.customerId) {
      qb.andWhere('sr.customerId = :customerId', { customerId: query.customerId });
    }

    if (query.salesOrderId) {
      qb.andWhere('sr.salesOrderId = :salesOrderId', {
        salesOrderId: query.salesOrderId,
      });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('sr.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('sr.createdAt <= :to', { to });
    }

    qb.orderBy('sr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toSalesReturnDto(row)));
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

  async getSalesReturn(tenantId: string, returnId: string): Promise<SalesReturnDto> {
    const row = await this.salesReturns.findOne({ where: { id: returnId, tenantId } });
    if (!row) {
      throw new NotFoundException('Sales return not found');
    }
    return this.toSalesReturnDto(row);
  }

  async createSalesReturn(
    tenantId: string,
    input: CreateSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Sales return requires at least one line');
    }

    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    await this.assertSalesReturnSource(tenantId, input.customerId, input.salesOrderId, input.lines);

    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('Line quantity must be positive');
      }
    }

    const reason = input.reason?.trim() || null;
    if (reason && reason.length > 200) {
      throw new BadRequestException('Reason must be at most 200 characters');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const lines = manager.getRepository(SalesReturnLineEntity);

      const doc = await returns.save(
        returns.create({
          tenantId,
          number: nextDocumentNumber('SR'),
          customerId: input.customerId,
          salesOrderId: input.salesOrderId?.trim() || null,
          warehouseId: null,
          status: SalesReturnStatus.DRAFT,
          reason,
          receivedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            salesReturnId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
            salesOrderLineId: line.salesOrderLineId?.trim() || null,
          }),
        ),
      );

      return this.toSalesReturnDto(
        doc,
        await lines.find({ where: { salesReturnId: doc.id, tenantId } }),
      );
    });
  }

  async updateSalesReturn(
    tenantId: string,
    returnId: string,
    input: UpdateSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    if (
      input.customerId === undefined &&
      input.salesOrderId === undefined &&
      input.reason === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('Sales return requires at least one line');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const lines = manager.getRepository(SalesReturnLineEntity);

      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Sales return not found');
      }
      if (doc.status !== SalesReturnStatus.DRAFT) {
        throw new BadRequestException(`Cannot update return in status ${doc.status}`);
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('Customer not found');
        }
        doc.customerId = input.customerId;
      }

      if (input.salesOrderId !== undefined) {
        doc.salesOrderId = input.salesOrderId?.trim() || null;
      }

      if (input.reason !== undefined) {
        const reason = input.reason?.trim() || null;
        if (reason && reason.length > 200) {
          throw new BadRequestException('Reason must be at most 200 characters');
        }
        doc.reason = reason;
      }

      const nextLines =
        input.lines ??
        (await lines.find({ where: { salesReturnId: doc.id, tenantId } })).map((line) => ({
          itemId: line.itemId,
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          salesOrderLineId: line.salesOrderLineId ?? undefined,
        }));

      await this.assertSalesReturnSource(
        tenantId,
        doc.customerId,
        doc.salesOrderId ?? undefined,
        nextLines,
      );

      await returns.save(doc);

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
          if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
            throw new BadRequestException('Line quantity must be positive');
          }
        }
        await lines.delete({ salesReturnId: doc.id, tenantId });
        await lines.save(
          input.lines.map((line) =>
            lines.create({
              tenantId,
              salesReturnId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              receivedQuantity: '0',
              unitPrice: String(line.unitPrice),
              salesOrderLineId: line.salesOrderLineId?.trim() || null,
            }),
          ),
        );
      }

      return this.toSalesReturnDto(
        doc,
        await lines.find({ where: { salesReturnId: doc.id, tenantId } }),
      );
    });
  }

  async deleteSalesReturn(tenantId: string, returnId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const lines = manager.getRepository(SalesReturnLineEntity);
      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Sales return not found');
      }
      if (doc.status !== SalesReturnStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete return in status ${doc.status}`);
      }
      await lines.delete({ salesReturnId: doc.id, tenantId });
      await returns.remove(doc);
    });
  }

  async confirmSalesReturn(
    tenantId: string,
    returnId: string,
    input: ConfirmSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required to confirm');
    }
    await this.inventoryService.assertWarehouse(tenantId, warehouseId);

    const doc = await this.salesReturns.findOne({ where: { id: returnId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Sales return not found');
    }
    if (doc.status !== SalesReturnStatus.DRAFT) {
      throw new BadRequestException(`Cannot confirm return in status ${doc.status}`);
    }

    doc.status = SalesReturnStatus.CONFIRMED;
    doc.warehouseId = warehouseId;
    await this.salesReturns.save(doc);
    return this.toSalesReturnDto(doc);
  }

  async cancelSalesReturn(tenantId: string, returnId: string): Promise<SalesReturnDto> {
    const doc = await this.salesReturns.findOne({ where: { id: returnId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Sales return not found');
    }
    if (
      doc.status !== SalesReturnStatus.DRAFT &&
      doc.status !== SalesReturnStatus.CONFIRMED
    ) {
      throw new BadRequestException(`Cannot cancel return in status ${doc.status}`);
    }

    const lines = await this.salesReturnLines.find({
      where: { salesReturnId: doc.id, tenantId },
    });
    if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
      throw new BadRequestException('Cannot cancel sales return with received quantity');
    }

    doc.status = SalesReturnStatus.CANCELLED;
    await this.salesReturns.save(doc);
    return this.toSalesReturnDto(doc, lines);
  }

  async receiveSalesReturn(
    tenantId: string,
    returnId: string,
    input: ReceiveSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    await this.inventoryService.assertWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const linesRepo = manager.getRepository(SalesReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('Sales return not found');
      }
      if (
        doc.status === SalesReturnStatus.DRAFT ||
        doc.status === SalesReturnStatus.CANCELLED ||
        doc.status === SalesReturnStatus.RECEIVED
      ) {
        throw new BadRequestException(`Cannot receive return in status ${doc.status}`);
      }
      if (!doc.warehouseId) {
        throw new BadRequestException('Sales return has no warehouse; confirm first');
      }
      if (input.warehouseId !== doc.warehouseId) {
        throw new BadRequestException(
          'Receive warehouse must match the warehouse locked at confirm',
        );
      }

      const lines = await linesRepo.find({ where: { salesReturnId: doc.id, tenantId } });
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
          throw new BadRequestException(`Sales return line not found: ${plan.lineId}`);
        }

        const remaining = Number(line.quantity) - Number(line.receivedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException(
            `Receive quantity ${qty} exceeds remaining ${remaining} on line ${line.id}`,
          );
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          binId: plan.binId ?? input.binId,
          lotCode: plan.lotCode ?? input.lotCode,
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'sales_return',
          referenceId: doc.id,
          manager,
        });

        line.receivedQuantity = String(Number(line.receivedQuantity) + qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { salesReturnId: doc.id, tenantId } });
      this.applySalesReturnStatus(doc, refreshed);
      if (!doc.receivedAt) {
        doc.receivedAt = new Date();
      }
      await returns.save(doc);

      return this.toSalesReturnDto(doc, refreshed);
    });
  }

  private async assertSalesReturnSource(
    tenantId: string,
    customerId: string,
    salesOrderId: string | undefined,
    lines: Array<{
      itemId: string;
      quantity: number;
      salesOrderLineId?: string;
    }>,
  ): Promise<void> {
    if (!salesOrderId) {
      return;
    }

    const order = await this.salesOrders.findOne({
      where: { id: salesOrderId, tenantId },
    });
    if (!order) {
      throw new NotFoundException('Linked sales order not found');
    }
    if (
      order.status === SalesOrderStatus.DRAFT ||
      order.status === SalesOrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        `Cannot link sales return to order in status ${order.status}`,
      );
    }
    if (order.customerId !== customerId) {
      throw new BadRequestException('Sales return customer must match linked sales order');
    }

    const soLines = await this.salesOrderLines.find({
      where: { salesOrderId: order.id, tenantId },
    });
    const soLineMap = new Map(soLines.map((line) => [line.id, line]));

    for (const line of lines) {
      if (!line.salesOrderLineId) {
        continue;
      }
      const soLine = soLineMap.get(line.salesOrderLineId);
      if (!soLine) {
        throw new BadRequestException(
          `Sales order line ${line.salesOrderLineId} not found on linked order`,
        );
      }
      if (soLine.itemId !== line.itemId) {
        throw new BadRequestException('Return line item must match linked sales order line');
      }
      if (line.quantity > Number(soLine.shippedQuantity) + 1e-9) {
        throw new BadRequestException(
          `Return quantity ${line.quantity} exceeds shipped ${soLine.shippedQuantity} on SO line`,
        );
      }
    }
  }

  private applySalesReturnStatus(
    doc: SalesReturnEntity,
    lines: SalesReturnLineEntity[],
  ): void {
    const fullyReceived = lines.every(
      (line) => Number(line.receivedQuantity) >= Number(line.quantity) - 1e-9,
    );
    const anyReceived = lines.some((line) => Number(line.receivedQuantity) > 0);
    doc.status = fullyReceived
      ? SalesReturnStatus.RECEIVED
      : anyReceived
        ? SalesReturnStatus.PARTIALLY_RECEIVED
        : SalesReturnStatus.CONFIRMED;
  }

  private async toSalesReturnDto(
    row: SalesReturnEntity,
    lines?: SalesReturnLineEntity[],
  ): Promise<SalesReturnDto> {
    const resolvedLines =
      lines ??
      (await this.salesReturnLines.find({
        where: { salesReturnId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      salesOrderId: row.salesOrderId ?? null,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      reason: row.reason ?? null,
      receivedAt: row.receivedAt?.toISOString() ?? null,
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

  async listSalesQuotes(
    tenantId: string,
    query: ListSalesQuotesQuery = {},
  ): Promise<{ items: SalesQuoteDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesQuotes
      .createQueryBuilder('sq')
      .where('sq.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesQuoteStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('sq.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(sq.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.customerId) {
      qb.andWhere('sq.customerId = :customerId', { customerId: query.customerId });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('sq.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('sq.createdAt <= :to', { to });
    }

    qb.orderBy('sq.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toSalesQuoteDto(row)));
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

  async getSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('Sales quote not found');
    }
    return this.toSalesQuoteDto(quote);
  }

  async createSalesQuote(
    tenantId: string,
    input: CreateSalesQuoteRequest,
  ): Promise<SalesQuoteDto> {
    this.assertQuoteLines(input.lines);
    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const lines = manager.getRepository(SalesQuoteLineEntity);

      const quote = await quotes.save(
        quotes.create({
          tenantId,
          number: nextDocumentNumber('QT'),
          customerId: input.customerId,
          status: SalesQuoteStatus.DRAFT,
          notes: this.normalizeOptionalText(input.notes, 500),
          validUntil: this.parseOptionalDate(input.validUntil),
          salesOrderId: null,
          sentAt: null,
          acceptedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            salesQuoteId: quote.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toSalesQuoteDto(
        quote,
        await lines.find({ where: { salesQuoteId: quote.id, tenantId } }),
      );
    });
  }

  async updateSalesQuote(
    tenantId: string,
    quoteId: string,
    input: UpdateSalesQuoteRequest,
  ): Promise<SalesQuoteDto> {
    if (
      input.customerId === undefined &&
      input.notes === undefined &&
      input.validUntil === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined) {
      this.assertQuoteLines(input.lines);
    }

    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const linesRepo = manager.getRepository(SalesQuoteLineEntity);

      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('Sales quote not found');
      }
      if (quote.status !== SalesQuoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot update quote in status ${quote.status}`);
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('Customer not found');
        }
        quote.customerId = input.customerId;
      }
      if (input.notes !== undefined) {
        quote.notes = this.normalizeOptionalText(input.notes, 500);
      }
      if (input.validUntil !== undefined) {
        quote.validUntil =
          input.validUntil === null ? null : this.parseOptionalDate(input.validUntil);
      }
      await quotes.save(quote);

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
        }
        await linesRepo.delete({ salesQuoteId: quote.id, tenantId });
        await linesRepo.save(
          input.lines.map((line) =>
            linesRepo.create({
              tenantId,
              salesQuoteId: quote.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              unitPrice: String(line.unitPrice),
            }),
          ),
        );
      }

      return this.toSalesQuoteDto(
        quote,
        await linesRepo.find({ where: { salesQuoteId: quote.id, tenantId } }),
      );
    });
  }

  async deleteSalesQuote(tenantId: string, quoteId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const lines = manager.getRepository(SalesQuoteLineEntity);
      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('Sales quote not found');
      }
      if (quote.status !== SalesQuoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete quote in status ${quote.status}`);
      }
      await lines.delete({ salesQuoteId: quote.id, tenantId });
      await quotes.remove(quote);
    });
  }

  async sendSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('Sales quote not found');
    }
    if (quote.status !== SalesQuoteStatus.DRAFT) {
      throw new BadRequestException(`Cannot send quote in status ${quote.status}`);
    }
    quote.status = SalesQuoteStatus.SENT;
    quote.sentAt = new Date();
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async acceptSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('Sales quote not found');
    }
    if (quote.status !== SalesQuoteStatus.SENT) {
      throw new BadRequestException(`Cannot accept quote in status ${quote.status}`);
    }
    quote.status = SalesQuoteStatus.ACCEPTED;
    quote.acceptedAt = new Date();
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async rejectSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('Sales quote not found');
    }
    if (quote.status !== SalesQuoteStatus.SENT) {
      throw new BadRequestException(`Cannot reject quote in status ${quote.status}`);
    }
    quote.status = SalesQuoteStatus.REJECTED;
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async cancelSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('Sales quote not found');
    }
    if (
      quote.status !== SalesQuoteStatus.DRAFT &&
      quote.status !== SalesQuoteStatus.SENT
    ) {
      throw new BadRequestException(`Cannot cancel quote in status ${quote.status}`);
    }
    quote.status = SalesQuoteStatus.CANCELLED;
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async convertSalesQuote(
    tenantId: string,
    quoteId: string,
  ): Promise<ConvertSalesQuoteResult> {
    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const quoteLines = manager.getRepository(SalesQuoteLineEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('Sales quote not found');
      }
      if (quote.status !== SalesQuoteStatus.ACCEPTED) {
        throw new BadRequestException(
          `Cannot convert quote in status ${quote.status}; must be ACCEPTED`,
        );
      }
      if (quote.salesOrderId) {
        throw new BadRequestException('Sales quote already converted to a sales order');
      }

      const lines = await quoteLines.find({
        where: { salesQuoteId: quote.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('Sales quote has no lines');
      }
      for (const line of lines) {
        await this.inventoryService.assertItem(tenantId, line.itemId, {
          requireActive: true,
        });
      }

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('SO'),
          customerId: quote.customerId,
          warehouseId: null,
          status: SalesOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await orderLines.save(
        lines.map((line) =>
          orderLines.create({
            tenantId,
            salesOrderId: order.id,
            itemId: line.itemId,
            quantity: line.quantity,
            shippedQuantity: '0',
            unitPrice: line.unitPrice,
          }),
        ),
      );

      quote.salesOrderId = order.id;
      await quotes.save(quote);

      const salesOrder = await this.toDto(
        order,
        await orderLines.find({ where: { salesOrderId: order.id, tenantId } }),
      );
      const quoteDto = await this.toSalesQuoteDto(quote, lines);
      return { quote: quoteDto, salesOrder };
    });
  }

  private assertQuoteLines(
    lines: Array<{ itemId: string; quantity: number; unitPrice: number }>,
  ): void {
    if (!lines?.length) {
      throw new BadRequestException('Sales quote requires at least one line');
    }
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('Quote line quantity must be positive');
      }
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('Quote line unit price must be >= 0');
      }
    }
  }

  private parseOptionalDate(value?: string | null): Date | null {
    if (value == null || value === '') {
      return null;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid datetime: ${value}`);
    }
    return date;
  }

  private async toSalesQuoteDto(
    row: SalesQuoteEntity,
    lines?: SalesQuoteLineEntity[],
  ): Promise<SalesQuoteDto> {
    const resolvedLines =
      lines ??
      (await this.salesQuoteLines.find({
        where: { salesQuoteId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      status: row.status,
      notes: row.notes ?? null,
      validUntil: row.validUntil?.toISOString() ?? null,
      salesOrderId: row.salesOrderId ?? null,
      sentAt: row.sentAt?.toISOString() ?? null,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      })),
    };
  }
}
