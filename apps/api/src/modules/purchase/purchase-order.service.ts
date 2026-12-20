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
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  QualityInspectionSourceType,
  SerialNumberSourceType,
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
  ItemEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { blendUnitCost, roundUnitCost } from '../inventory/unit-cost.util.js';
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
        throw new BadRequestException({
          message: 'purchase.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('po.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('po.createdAt <= :to', { to });
    }

    qb.orderBy('po.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const orderIds = rows.map((row) => row.id);
    const allLines =
      orderIds.length === 0
        ? []
        : await this.purchaseOrderLines.find({
            where: { tenantId, purchaseOrderId: In(orderIds) },
          });
    const linesByOrderId = new Map<string, PurchaseOrderLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesByOrderId.get(line.purchaseOrderId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByOrderId.set(line.purchaseOrderId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toPurchaseOrderDto(row, linesByOrderId.get(row.id) ?? []),
      ),
    );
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
      throw new NotFoundException('purchase.order.notFound');
    }
    return this.toPurchaseOrderDto(order);
  }

  async createPurchaseOrder(
    tenantId: string,
    input: CreatePurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    for (const [index, line] of input.lines.entries()) {
      this.assertPoLineAmounts(line, index);
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

    let warehouseId: string | null = null;
    if (input.warehouseId != null && String(input.warehouseId).trim()) {
      warehouseId = String(input.warehouseId).trim();
      await this.inventoryService.assertFulfillmentWarehouse(
        tenantId,
        warehouseId,
      );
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
          subcontractOrderId: null,
          warehouseId,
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
        throw new NotFoundException('purchase.order.notFound');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.order.cannotDeleteStatus',
          args: { status: order.status },
        });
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(PurchaseOrderEntity);
      const lines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.order.cannotUpdateStatus',
          args: { status: order.status },
        });
      }

      if (input.vendorId !== undefined) {
        const vendor = await this.vendors.findOne({
          where: { id: input.vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('purchase.vendor.notFound');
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
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('purchase.vendor.notFound');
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
          subcontractOrderId: null,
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
    const map = await this.listLinkedPurchaseOrderIdsBySalesOrders(
      tenantId,
      [salesOrderId],
      options,
    );
    return map.get(salesOrderId) ?? [];
  }

  /** Batch variant for sales-order list pages (avoids 1 query per SO). */
  async listLinkedPurchaseOrderIdsBySalesOrders(
    tenantId: string,
    salesOrderIds: string[],
    options?: { includeCancelled?: boolean },
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    for (const id of salesOrderIds) {
      result.set(id, []);
    }
    if (salesOrderIds.length === 0) {
      return result;
    }
    const qb = this.purchaseOrders
      .createQueryBuilder('po')
      .select('po.id', 'id')
      .addSelect('po.salesOrderId', 'salesOrderId')
      .where('po.tenantId = :tenantId', { tenantId })
      .andWhere('po.salesOrderId IN (:...salesOrderIds)', { salesOrderIds });
    if (!options?.includeCancelled) {
      qb.andWhere('po.status != :cancelled', {
        cancelled: PurchaseOrderStatus.CANCELLED,
      });
    }
    const rows = await qb.getRawMany<{ id: string; salesOrderId: string }>();
    for (const row of rows) {
      const bucket = result.get(row.salesOrderId);
      if (bucket) {
        bucket.push(row.id);
      } else {
        result.set(row.salesOrderId, [row.id]);
      }
    }
    return result;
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
        throw new NotFoundException('purchase.order.notFound');
      }
      if (order.status !== PurchaseOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.order.cannotSubmitStatus',
          args: { status: order.status },
        });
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
      throw new NotFoundException('purchase.order.notFound');
    }
    if (order.status !== PurchaseOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.order.cannotApproveStatus',
        args: { status: order.status },
      });
    }
    order.orderedAt = new Date();
    // Subcontract-linked POs may already have receivedQuantity from
    // markReceivedFromSubcontract while still DRAFT; promote receive status.
    if (order.subcontractOrderId) {
      const lines = await manager.getRepository(PurchaseOrderLineEntity).find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const anyReceived = lines.some((line) => Number(line.receivedQuantity) > 1e-9);
      const fullyReceived =
        lines.length > 0 &&
        lines.every(
          (line) =>
            Number(line.receivedQuantity) + 1e-9 >= Number(line.quantity),
        );
      if (fullyReceived) {
        order.status = PurchaseOrderStatus.RECEIVED;
      } else if (anyReceived) {
        order.status = PurchaseOrderStatus.PARTIALLY_RECEIVED;
      } else {
        order.status = PurchaseOrderStatus.SUBMITTED;
      }
    } else {
      order.status = PurchaseOrderStatus.SUBMITTED;
    }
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
      throw new NotFoundException('purchase.order.notFound');
    }
    if (order.status !== PurchaseOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.order.cannotRevertApprovalStatus',
        args: { status: order.status },
      });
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
        throw new NotFoundException('purchase.order.notFound');
      }
      if (
        order.status !== PurchaseOrderStatus.DRAFT &&
        order.status !== PurchaseOrderStatus.PENDING_APPROVAL &&
        order.status !== PurchaseOrderStatus.SUBMITTED
      ) {
        throw new BadRequestException({
          message: 'purchase.order.cannotCancelStatus',
          args: { status: order.status },
        });
      }

      const lines = await linesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
        throw new BadRequestException('purchase.order.cannotCancelWithReceivedQty');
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
      const pendingInvoice = await manager
        .getRepository(PurchaseInvoiceEntity)
        .findOne({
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

      for (const plan of receivePlan) {
        const qty = requireFiniteNumber(
          plan.quantity,
          'purchase.order.receiveQuantityPositive',
        );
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

        const remaining = Number(line.quantity) - Number(line.receivedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'purchase.order.receiveExceedsRemaining',
            args: { qty, remaining, lineId: line.id },
          });
        }

        line.receivedQuantity = String(Number(line.receivedQuantity) + qty);
        await linesRepo.save(line);

        const binIdRaw = plan.binId ?? input.binId;
        const lotCode = this.inventoryService.normalizeLotCode(
          plan.lotCode ?? input.lotCode,
        );
        const binId =
          binIdRaw?.trim() ||
          (await this.inventoryService.getDefaultBin(
            tenantId,
            input.warehouseId,
            manager,
          )).id;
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
          serialNumbers: plan.serialNumbers,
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
          serialNumbers: plan.serialNumbers,
          manager,
        });
        await this.blendReceivedUnitCost(
          tenantId,
          line.itemId,
          qty,
          Number(line.unitPrice),
          manager,
        );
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
      throw new BadRequestException({
        message: 'purchase.order.lineQuantityMustBePositive',
        args: { label },
      });
    }
    const unitPrice = Number(line.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new BadRequestException({
        message: 'purchase.order.lineUnitPriceNonNegative',
        args: { label },
      });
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
      levels.reduce(
        (sum, row) => roundUnitCost(sum + Number(row.quantity)),
        0,
      ),
    );
    const priorQty = roundUnitCost(Math.max(0, onHandAfter - receivedQty));
    item.unitCost = String(
      blendUnitCost({
        priorQty,
        priorUnitCost: Number(item.unitCost ?? 0),
        addQty: receivedQty,
        addAmount: roundUnitCost(receivedQty * unitPrice),
      }),
    );
    await items.save(item);
  }

  /**
   * Cancel the DRAFT/pending linked AP PO when its subcontract order is cancelled.
   * Blocks when any qty was advanced via receive or an open invoice exists.
   */
  async cancelLinkedSubcontractPo(
    tenantId: string,
    purchaseOrderId: string,
    manager: EntityManager,
  ): Promise<void> {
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
      order.status !== PurchaseOrderStatus.SUBMITTED
    ) {
      throw new BadRequestException({
        message: 'purchase.order.cannotCancelStatus',
        args: { status: order.status },
      });
    }
    const lines = await linesRepo.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
      throw new BadRequestException('purchase.order.cannotCancelWithReceivedQty');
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
        'manufacturing.subcontract.cannotCancelWithLinkedInvoice',
      );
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
  }

  /**
   * DRAFT PO linked to a subcontract order for processing-fee AP only.
   * Inventory is owned by the subcontract receive path.
   */
  async createLinkedSubcontractPo(
    tenantId: string,
    input: {
      subcontractOrderId: string;
      vendorId: string;
      warehouseId: string;
      itemId: string;
      quantity: number;
      unitPrice: number;
    },
    manager: EntityManager,
  ): Promise<PurchaseOrderEntity> {
    const orders = manager.getRepository(PurchaseOrderEntity);
    const lines = manager.getRepository(PurchaseOrderLineEntity);
    const order = await orders.save(
      orders.create({
        tenantId,
        number: nextDocumentNumber('PO'),
        vendorId: input.vendorId,
        salesOrderId: null,
        subcontractOrderId: input.subcontractOrderId,
        warehouseId: input.warehouseId,
        status: PurchaseOrderStatus.DRAFT,
        orderedAt: null,
      }),
    );
    await lines.save(
      lines.create({
        tenantId,
        purchaseOrderId: order.id,
        itemId: input.itemId,
        salesOrderLineId: null,
        quantity: String(input.quantity),
        receivedQuantity: '0',
        unitPrice: String(input.unitPrice),
      }),
    );
    return order;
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
    const remaining =
      Number(line.quantity) - Number(line.receivedQuantity);
    if (qty > remaining + 1e-9) {
      throw new BadRequestException({
        message: 'purchase.order.receiveExceedsRemaining',
        args: { qty, remaining, lineId: line.id },
      });
    }
    line.receivedQuantity = String(
      Math.round((Number(line.receivedQuantity) + qty + Number.EPSILON) * 10000) /
        10000,
    );
    await linesRepo.save(line);

    const allLines = await linesRepo.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    const fullyReceived = allLines.every(
      (row) =>
        Number(row.receivedQuantity) + 1e-9 >= Number(row.quantity),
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
      subcontractOrderId: row.subcontractOrderId ?? null,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: roundUnitCost(Number(line.quantity)),
        receivedQuantity: roundUnitCost(Number(line.receivedQuantity)),
        unitPrice: roundUnitCost(Number(line.unitPrice)),
        salesOrderLineId: line.salesOrderLineId ?? null,
      })),
    };
  }
}
