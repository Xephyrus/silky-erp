import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SalesOrderStatus, StockMovementType } from '@silky/common';
import type {
  CreateCustomerRequest,
  CreateSalesOrderRequest,
  CustomerDto,
  SalesOrderDto,
  ShipSalesOrderRequest,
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

  async listCustomers(tenantId: string): Promise<CustomerDto[]> {
    const rows = await this.customers.find({ where: { tenantId } });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
    }));
  }

  async createCustomer(
    tenantId: string,
    input: CreateCustomerRequest,
  ): Promise<CustomerDto> {
    const saved = await this.customers.save(
      this.customers.create({
        tenantId,
        code: input.code.trim(),
        name: input.name.trim(),
      }),
    );
    return {
      id: saved.id,
      tenantId: saved.tenantId,
      code: saved.code,
      name: saved.name,
    };
  }

  async listSalesOrders(tenantId: string): Promise<SalesOrderDto[]> {
    const rows = await this.salesOrders.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    return Promise.all(rows.map((row) => this.toDto(row)));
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
          status: SalesOrderStatus.CONFIRMED,
          orderedAt: new Date(),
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
      const fullyShipped = refreshed.every(
        (line) => Number(line.shippedQuantity) >= Number(line.quantity) - 1e-9,
      );
      const anyShipped = refreshed.some((line) => Number(line.shippedQuantity) > 0);
      order.status = fullyShipped
        ? SalesOrderStatus.SHIPPED
        : anyShipped
          ? SalesOrderStatus.PARTIALLY_SHIPPED
          : order.status;
      await orders.save(order);

      return this.toDto(order, refreshed);
    });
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
