import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PurchaseOrderStatus, StockMovementType } from '@silky/common';
import type {
  CreatePurchaseOrderRequest,
  CreateVendorRequest,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  VendorDto,
} from '@silky/contracts';
import {
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
  ) {}

  async listVendors(tenantId: string): Promise<VendorDto[]> {
    const rows = await this.vendors.find({ where: { tenantId } });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
    }));
  }

  async createVendor(tenantId: string, input: CreateVendorRequest): Promise<VendorDto> {
    const saved = await this.vendors.save(
      this.vendors.create({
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

  async listPurchaseOrders(tenantId: string): Promise<PurchaseOrderDto[]> {
    const rows = await this.purchaseOrders.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    return Promise.all(rows.map((row) => this.toDto(row)));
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

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.save(
        orders.create({
          tenantId,
          number: `PO-${Date.now()}`,
          vendorId: input.vendorId,
          status: PurchaseOrderStatus.SUBMITTED,
          orderedAt: new Date(),
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            purchaseOrderId: order.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toDto(order, await lines.find({ where: { purchaseOrderId: order.id } }));
    });
  }

  async receivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: ReceivePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    await this.inventoryService.assertWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const linesRepo = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      if (
        order.status === PurchaseOrderStatus.CANCELLED ||
        order.status === PurchaseOrderStatus.RECEIVED
      ) {
        throw new BadRequestException(`Cannot receive order in status ${order.status}`);
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const receiveMap = new Map(
        (input.lines ?? lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.receivedQuantity),
        }))).map((line) => [line.lineId, line.quantity]),
      );

      for (const line of lines) {
        const qty = receiveMap.get(line.id);
        if (qty == null || qty <= 0) {
          continue;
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
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'purchase_order',
          referenceId: order.id,
          manager,
        });
      }

      const refreshed = await linesRepo.find({ where: { purchaseOrderId: order.id } });
      const fullyReceived = refreshed.every(
        (line) => Number(line.receivedQuantity) >= Number(line.quantity) - 1e-9,
      );
      const anyReceived = refreshed.some((line) => Number(line.receivedQuantity) > 0);
      order.status = fullyReceived
        ? PurchaseOrderStatus.RECEIVED
        : anyReceived
          ? PurchaseOrderStatus.PARTIALLY_RECEIVED
          : order.status;
      await orders.save(order);

      return this.toDto(order, refreshed);
    });
  }

  private async toDto(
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
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        receivedQuantity: Number(line.receivedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
    };
  }
}
