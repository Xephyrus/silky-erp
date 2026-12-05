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
  PurchaseOrderStatus,
  StockMovementType,
} from '@silky/common';
import type {
  CreatePurchaseOrderRequest,
  CreateVendorRequest,
  ListMasterQuery,
  ListPurchaseOrdersQuery,
  PageMeta,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  UpdateVendorRequest,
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

  async listVendors(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<VendorDto[]> {
    const rows = await this.vendors.find({
      where: query.deletedOnly
        ? { tenantId, deletedAt: Not(IsNull()) }
        : { tenantId },
      withDeleted: Boolean(query.deletedOnly),
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toVendorDto(row));
  }

  async getVendor(tenantId: string, vendorId: string): Promise<VendorDto> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('Vendor not found');
    }
    return this.toVendorDto(row);
  }

  async createVendor(tenantId: string, input: CreateVendorRequest): Promise<VendorDto> {
    const code = input.code.trim();
    await this.assertUniqueVendorCode(tenantId, code);
    const saved = await this.vendors.save(
      this.vendors.create({
        tenantId,
        code,
        name: input.name.trim(),
      }),
    );
    return this.toVendorDto(saved);
  }

  async updateVendor(
    tenantId: string,
    vendorId: string,
    input: UpdateVendorRequest,
  ): Promise<VendorDto> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('Vendor not found');
    }
    if (input.code === undefined && input.name === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueVendorCode(tenantId, code, vendorId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    return this.toVendorDto(await this.vendors.save(row));
  }

  async deleteVendor(tenantId: string, vendorId: string): Promise<void> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('Vendor not found');
    }

    const openStatuses = [
      PurchaseOrderStatus.DRAFT,
      PurchaseOrderStatus.SUBMITTED,
      PurchaseOrderStatus.PARTIALLY_RECEIVED,
    ];
    const openOrders = await this.purchaseOrders
      .createQueryBuilder('po')
      .where('po.tenantId = :tenantId', { tenantId })
      .andWhere('po.vendorId = :vendorId', { vendorId })
      .andWhere('po.status IN (:...statuses)', { statuses: openStatuses })
      .getCount();
    if (openOrders > 0) {
      throw new BadRequestException('Cannot delete vendor with open purchase orders');
    }

    await this.vendors.softRemove(row);
  }

  async restoreVendor(tenantId: string, vendorId: string): Promise<VendorDto> {
    const row = await this.vendors.findOne({
      where: { id: vendorId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('Vendor not found');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('Vendor is not deleted');
    }
    await this.vendors.recover(row);
    return this.toVendorDto(row);
  }

  private async assertUniqueVendorCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.vendors.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException(`Vendor code already exists: ${code}`);
    }
  }

  private toVendorDto(row: VendorEntity): VendorDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
    };
  }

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

  async getPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    const order = await this.purchaseOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    return this.toDto(order);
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
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toDto(order, await lines.find({ where: { purchaseOrderId: order.id } }));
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
        await lines.delete({ purchaseOrderId: order.id, tenantId });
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
      }

      return this.toDto(
        order,
        await lines.find({ where: { purchaseOrderId: order.id, tenantId } }),
      );
    });
  }

  async submitPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    const order = await this.purchaseOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    if (order.status !== PurchaseOrderStatus.DRAFT) {
      throw new BadRequestException(`Cannot submit order in status ${order.status}`);
    }

    order.status = PurchaseOrderStatus.SUBMITTED;
    order.orderedAt = new Date();
    await this.purchaseOrders.save(order);
    return this.toDto(order);
  }

  async cancelPurchaseOrder(tenantId: string, orderId: string): Promise<PurchaseOrderDto> {
    const order = await this.purchaseOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Purchase order not found');
    }
    if (
      order.status !== PurchaseOrderStatus.DRAFT &&
      order.status !== PurchaseOrderStatus.SUBMITTED
    ) {
      throw new BadRequestException(`Cannot cancel order in status ${order.status}`);
    }

    const lines = await this.purchaseOrderLines.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
      throw new BadRequestException('Cannot cancel purchase order with received quantity');
    }

    order.status = PurchaseOrderStatus.CANCELLED;
    await this.purchaseOrders.save(order);
    return this.toDto(order, lines);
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
        order.status === PurchaseOrderStatus.DRAFT ||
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
      this.applyReceiveStatus(order, refreshed);
      await orders.save(order);

      return this.toDto(order, refreshed);
    });
  }

  async unreceivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: UnreceivePurchaseOrderRequest,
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
        order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
        order.status !== PurchaseOrderStatus.RECEIVED
      ) {
        throw new BadRequestException(`Cannot unreceive order in status ${order.status}`);
      }

      const lines = await linesRepo.find({ where: { purchaseOrderId: order.id, tenantId } });
      const unreceiveMap = new Map(
        (input.lines ??
          lines.map((line) => ({
            lineId: line.id,
            quantity: Number(line.receivedQuantity),
          }))
        ).map((line) => [line.lineId, line.quantity]),
      );

      for (const line of lines) {
        const qty = unreceiveMap.get(line.id);
        if (qty == null || qty <= 0) {
          continue;
        }

        const received = Number(line.receivedQuantity);
        if (qty > received + 1e-9) {
          throw new BadRequestException(
            `Unreceive quantity ${qty} exceeds received ${received} on line ${line.id}`,
          );
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'purchase_order_unreceive',
          referenceId: order.id,
          manager,
        });

        line.receivedQuantity = String(received - qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { purchaseOrderId: order.id } });
      this.applyReceiveStatus(order, refreshed);
      await orders.save(order);

      return this.toDto(order, refreshed);
    });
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
