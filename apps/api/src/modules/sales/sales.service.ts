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
  SalesOrderStatus,
  StockMovementType,
} from '@silky/common';
import type {
  CreateCustomerRequest,
  ListMasterQuery,
  CreateSalesOrderRequest,
  CustomerDto,
  ListSalesOrdersQuery,
  PageMeta,
  SalesOrderDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdateSalesOrderRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
} from '@silky/database';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class SalesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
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
    const saved = await this.customers.save(
      this.customers.create({
        tenantId,
        code,
        name: input.name.trim(),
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
    if (input.code === undefined && input.name === undefined) {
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

  private toCustomerDto(row: CustomerEntity): CustomerDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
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

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const lines = manager.getRepository(SalesOrderLineEntity);

      const order = await orders.save(
        orders.create({
          tenantId,
          number: `SO-${Date.now()}`,
          customerId: input.customerId,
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

      return this.toDto(order, await lines.find({ where: { salesOrderId: order.id } }));
    });
  }

  async deleteSalesOrder(tenantId: string, orderId: string): Promise<void> {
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

  async confirmSalesOrder(tenantId: string, orderId: string): Promise<SalesOrderDto> {
    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException(`Cannot confirm order in status ${order.status}`);
    }

    order.status = SalesOrderStatus.CONFIRMED;
    order.orderedAt = new Date();
    await this.salesOrders.save(order);
    return this.toDto(order);
  }

  async cancelSalesOrder(tenantId: string, orderId: string): Promise<SalesOrderDto> {
    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Sales order not found');
    }
    if (
      order.status !== SalesOrderStatus.DRAFT &&
      order.status !== SalesOrderStatus.CONFIRMED
    ) {
      throw new BadRequestException(`Cannot cancel order in status ${order.status}`);
    }

    const lines = await this.salesOrderLines.find({
      where: { salesOrderId: order.id, tenantId },
    });
    if (lines.some((line) => Number(line.shippedQuantity) > 0)) {
      throw new BadRequestException('Cannot cancel sales order with shipped quantity');
    }

    order.status = SalesOrderStatus.CANCELLED;
    await this.salesOrders.save(order);
    return this.toDto(order, lines);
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

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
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

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const shipMap = new Map(
        (input.lines ??
          lines.map((line) => ({
            lineId: line.id,
            quantity: Number(line.quantity) - Number(line.shippedQuantity),
          }))
        ).map((line) => [line.lineId, line.quantity]),
      );

      for (const line of lines) {
        const qty = shipMap.get(line.id);
        if (qty == null || qty <= 0) {
          continue;
        }

        const remaining = Number(line.quantity) - Number(line.shippedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException(
            `Ship quantity ${qty} exceeds remaining ${remaining} on line ${line.id}`,
          );
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'sales_order',
          referenceId: order.id,
          manager,
        });

        line.shippedQuantity = String(Number(line.shippedQuantity) + qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { salesOrderId: order.id } });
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

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      if (
        order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
        order.status !== SalesOrderStatus.SHIPPED
      ) {
        throw new BadRequestException(`Cannot unship order in status ${order.status}`);
      }

      const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
      const unshipMap = new Map(
        (input.lines ??
          lines.map((line) => ({
            lineId: line.id,
            quantity: Number(line.shippedQuantity),
          }))
        ).map((line) => [line.lineId, line.quantity]),
      );

      for (const line of lines) {
        const qty = unshipMap.get(line.id);
        if (qty == null || qty <= 0) {
          continue;
        }

        const shipped = Number(line.shippedQuantity);
        if (qty > shipped + 1e-9) {
          throw new BadRequestException(
            `Unship quantity ${qty} exceeds shipped ${shipped} on line ${line.id}`,
          );
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'sales_order_unship',
          referenceId: order.id,
          manager,
        });

        line.shippedQuantity = String(shipped - qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { salesOrderId: order.id } });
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

  private async toDto(
    row: SalesOrderEntity,
    lines?: SalesOrderLineEntity[],
  ): Promise<SalesOrderDto> {
    const resolvedLines =
      lines ??
      (await this.salesOrderLines.find({
        where: { salesOrderId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        shippedQuantity: Number(line.shippedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
    };
  }
}
