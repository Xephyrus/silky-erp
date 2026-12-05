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
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  PurchaseReturnStatus,
  StockMovementType,
} from '@silky/common';
import type {
  CreatePurchaseOrderRequest,
  CreatePurchaseReturnRequest,
  CreateVendorRequest,
  ListMasterQuery,
  ListPurchaseOrdersQuery,
  ListPurchaseReturnsQuery,
  PageMeta,
  PostPurchaseReturnRequest,
  PurchaseOrderDto,
  PurchaseReturnDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  UpdatePurchaseReturnRequest,
  UpdateVendorRequest,
  VendorDto,
} from '@silky/contracts';
import {
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
    @InjectRepository(PurchaseReturnEntity)
    private readonly purchaseReturns: Repository<PurchaseReturnEntity>,
    @InjectRepository(PurchaseReturnLineEntity)
    private readonly purchaseReturnLines: Repository<PurchaseReturnLineEntity>,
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
    const contact = this.normalizePartnerContact(input);
    const saved = await this.vendors.save(
      this.vendors.create({
        tenantId,
        code,
        name: input.name.trim(),
        ...contact,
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
      await this.assertUniqueVendorCode(tenantId, code, vendorId);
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

  private toVendorDto(row: VendorEntity): VendorDto {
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
    for (const line of input.lines) {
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

      return this.toDto(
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
        for (const line of input.lines) {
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

      return this.toDto(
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
    for (const line of input.lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('Line quantity must be positive');
      }
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('Line unit price must be >= 0');
      }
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

      return this.toDto(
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
      if (order.warehouseId && order.warehouseId !== input.warehouseId) {
        throw new BadRequestException(
          'Receive warehouse must match the warehouse locked on first receive',
        );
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

      if (!order.warehouseId) {
        order.warehouseId = input.warehouseId;
      }

      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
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

      const refreshed = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      this.applyReceiveStatus(order, refreshed);
      const fullyReversed = refreshed.every((line) => Number(line.receivedQuantity) <= 0);
      if (fullyReversed) {
        order.warehouseId = null;
      }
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

  async listPurchaseReturns(
    tenantId: string,
    query: ListPurchaseReturnsQuery = {},
  ): Promise<{ items: PurchaseReturnDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseReturns
      .createQueryBuilder('pr')
      .where('pr.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseReturnStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('pr.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(pr.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.vendorId) {
      qb.andWhere('pr.vendorId = :vendorId', { vendorId: query.vendorId });
    }

    if (query.purchaseOrderId) {
      qb.andWhere('pr.purchaseOrderId = :purchaseOrderId', {
        purchaseOrderId: query.purchaseOrderId,
      });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('pr.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('pr.createdAt <= :to', { to });
    }

    qb.orderBy('pr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toReturnDto(row)));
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

  async getPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    const row = await this.purchaseReturns.findOne({ where: { id: returnId, tenantId } });
    if (!row) {
      throw new NotFoundException('Purchase return not found');
    }
    return this.toReturnDto(row);
  }

  async createPurchaseReturn(
    tenantId: string,
    input: CreatePurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Purchase return requires at least one line');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    await this.assertPurchaseReturnSource(tenantId, input.vendorId, input.purchaseOrderId, input.lines);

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
      const returns = manager.getRepository(PurchaseReturnEntity);
      const lines = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await returns.save(
        returns.create({
          tenantId,
          number: nextDocumentNumber('PR'),
          vendorId: input.vendorId,
          purchaseOrderId: input.purchaseOrderId?.trim() || null,
          warehouseId: null,
          status: PurchaseReturnStatus.DRAFT,
          reason,
          returnedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            purchaseReturnId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            returnedQuantity: '0',
            unitPrice: String(line.unitPrice),
            purchaseOrderLineId: line.purchaseOrderLineId?.trim() || null,
          }),
        ),
      );

      return this.toReturnDto(
        doc,
        await lines.find({ where: { purchaseReturnId: doc.id, tenantId } }),
      );
    });
  }

  async updatePurchaseReturn(
    tenantId: string,
    returnId: string,
    input: UpdatePurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    if (
      input.vendorId === undefined &&
      input.purchaseOrderId === undefined &&
      input.reason === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('Purchase return requires at least one line');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const lines = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Purchase return not found');
      }
      if (doc.status !== PurchaseReturnStatus.DRAFT) {
        throw new BadRequestException(`Cannot update return in status ${doc.status}`);
      }

      if (input.vendorId !== undefined) {
        const vendor = await this.vendors.findOne({
          where: { id: input.vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('Vendor not found');
        }
        doc.vendorId = input.vendorId;
      }

      if (input.purchaseOrderId !== undefined) {
        doc.purchaseOrderId = input.purchaseOrderId?.trim() || null;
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
        (await lines.find({ where: { purchaseReturnId: doc.id, tenantId } })).map((line) => ({
          itemId: line.itemId,
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          purchaseOrderLineId: line.purchaseOrderLineId ?? undefined,
        }));

      await this.assertPurchaseReturnSource(
        tenantId,
        doc.vendorId,
        doc.purchaseOrderId ?? undefined,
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
        await lines.delete({ purchaseReturnId: doc.id, tenantId });
        await lines.save(
          input.lines.map((line) =>
            lines.create({
              tenantId,
              purchaseReturnId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              returnedQuantity: '0',
              unitPrice: String(line.unitPrice),
              purchaseOrderLineId: line.purchaseOrderLineId?.trim() || null,
            }),
          ),
        );
      }

      return this.toReturnDto(
        doc,
        await lines.find({ where: { purchaseReturnId: doc.id, tenantId } }),
      );
    });
  }

  async deletePurchaseReturn(tenantId: string, returnId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const lines = manager.getRepository(PurchaseReturnLineEntity);
      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Purchase return not found');
      }
      if (doc.status !== PurchaseReturnStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete return in status ${doc.status}`);
      }
      await lines.delete({ purchaseReturnId: doc.id, tenantId });
      await returns.remove(doc);
    });
  }

  async submitPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    const doc = await this.purchaseReturns.findOne({ where: { id: returnId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Purchase return not found');
    }
    if (doc.status !== PurchaseReturnStatus.DRAFT) {
      throw new BadRequestException(`Cannot submit return in status ${doc.status}`);
    }
    doc.status = PurchaseReturnStatus.SUBMITTED;
    await this.purchaseReturns.save(doc);
    return this.toReturnDto(doc);
  }

  async cancelPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    const doc = await this.purchaseReturns.findOne({ where: { id: returnId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Purchase return not found');
    }
    if (
      doc.status !== PurchaseReturnStatus.DRAFT &&
      doc.status !== PurchaseReturnStatus.SUBMITTED
    ) {
      throw new BadRequestException(`Cannot cancel return in status ${doc.status}`);
    }

    const lines = await this.purchaseReturnLines.find({
      where: { purchaseReturnId: doc.id, tenantId },
    });
    if (lines.some((line) => Number(line.returnedQuantity) > 0)) {
      throw new BadRequestException('Cannot cancel purchase return with returned quantity');
    }

    doc.status = PurchaseReturnStatus.CANCELLED;
    await this.purchaseReturns.save(doc);
    return this.toReturnDto(doc, lines);
  }

  async postPurchaseReturn(
    tenantId: string,
    returnId: string,
    input: PostPurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    await this.inventoryService.assertWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const linesRepo = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Purchase return not found');
      }
      if (
        doc.status === PurchaseReturnStatus.DRAFT ||
        doc.status === PurchaseReturnStatus.CANCELLED ||
        doc.status === PurchaseReturnStatus.RETURNED
      ) {
        throw new BadRequestException(`Cannot post return in status ${doc.status}`);
      }
      if (doc.warehouseId && doc.warehouseId !== input.warehouseId) {
        throw new BadRequestException('Return warehouse must match the first posted warehouse');
      }

      const lines = await linesRepo.find({ where: { purchaseReturnId: doc.id, tenantId } });
      const postMap = new Map(
        (input.lines ??
          lines.map((line) => ({
            lineId: line.id,
            quantity: Number(line.quantity) - Number(line.returnedQuantity),
          }))
        ).map((line) => [line.lineId, line.quantity]),
      );

      for (const line of lines) {
        const qty = postMap.get(line.id);
        if (qty == null || qty <= 0) {
          continue;
        }

        const remaining = Number(line.quantity) - Number(line.returnedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException(
            `Return quantity ${qty} exceeds remaining ${remaining} on line ${line.id}`,
          );
        }

        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'purchase_return',
          referenceId: doc.id,
          manager,
        });

        line.returnedQuantity = String(Number(line.returnedQuantity) + qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { purchaseReturnId: doc.id, tenantId } });
      this.applyPurchaseReturnStatus(doc, refreshed);
      doc.warehouseId = input.warehouseId;
      if (!doc.returnedAt) {
        doc.returnedAt = new Date();
      }
      await returns.save(doc);

      return this.toReturnDto(doc, refreshed);
    });
  }

  private async assertPurchaseReturnSource(
    tenantId: string,
    vendorId: string,
    purchaseOrderId: string | undefined,
    lines: Array<{
      itemId: string;
      quantity: number;
      purchaseOrderLineId?: string;
    }>,
  ): Promise<void> {
    if (!purchaseOrderId) {
      return;
    }

    const order = await this.purchaseOrders.findOne({
      where: { id: purchaseOrderId, tenantId },
    });
    if (!order) {
      throw new NotFoundException('Linked purchase order not found');
    }
    if (
      order.status === PurchaseOrderStatus.DRAFT ||
      order.status === PurchaseOrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        `Cannot link purchase return to order in status ${order.status}`,
      );
    }
    if (order.vendorId !== vendorId) {
      throw new BadRequestException('Purchase return vendor must match linked purchase order');
    }

    const poLines = await this.purchaseOrderLines.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    const poLineMap = new Map(poLines.map((line) => [line.id, line]));

    for (const line of lines) {
      if (!line.purchaseOrderLineId) {
        continue;
      }
      const poLine = poLineMap.get(line.purchaseOrderLineId);
      if (!poLine) {
        throw new BadRequestException(
          `Purchase order line ${line.purchaseOrderLineId} not found on linked order`,
        );
      }
      if (poLine.itemId !== line.itemId) {
        throw new BadRequestException('Return line item must match linked purchase order line');
      }
      if (line.quantity > Number(poLine.receivedQuantity) + 1e-9) {
        throw new BadRequestException(
          `Return quantity ${line.quantity} exceeds received ${poLine.receivedQuantity} on PO line`,
        );
      }
    }
  }

  private applyPurchaseReturnStatus(
    doc: PurchaseReturnEntity,
    lines: PurchaseReturnLineEntity[],
  ): void {
    const fullyReturned = lines.every(
      (line) => Number(line.returnedQuantity) >= Number(line.quantity) - 1e-9,
    );
    const anyReturned = lines.some((line) => Number(line.returnedQuantity) > 0);
    doc.status = fullyReturned
      ? PurchaseReturnStatus.RETURNED
      : anyReturned
        ? PurchaseReturnStatus.PARTIALLY_RETURNED
        : PurchaseReturnStatus.SUBMITTED;
  }

  private async toReturnDto(
    row: PurchaseReturnEntity,
    lines?: PurchaseReturnLineEntity[],
  ): Promise<PurchaseReturnDto> {
    const resolvedLines =
      lines ??
      (await this.purchaseReturnLines.find({
        where: { purchaseReturnId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      purchaseOrderId: row.purchaseOrderId ?? null,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      reason: row.reason ?? null,
      returnedAt: row.returnedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        returnedQuantity: Number(line.returnedQuantity),
        unitPrice: Number(line.unitPrice),
        purchaseOrderLineId: line.purchaseOrderLineId ?? null,
      })),
    };
  }
}
