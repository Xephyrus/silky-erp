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
  SerialNumberSourceType,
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
  ItemEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { computeUninvoicedAmount } from '../../common/invoice-amount.util.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { sumLineAmount } from '../approval/document-amount.util.js';
import { FinanceService } from '../finance/finance.service.js';
import { GlService } from '../finance/gl.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { roundUnitCost } from '../inventory/unit-cost.util.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { PriceListService } from './price-list.service.js';

@Injectable()
export class SalesOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly financeService: FinanceService,
    private readonly glService: GlService,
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
        throw new BadRequestException({
          message: 'sales.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('so.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('so.createdAt <= :to', { to });
    }

    qb.orderBy('so.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const orderIds = rows.map((row) => row.id);
    const [allLines, linkedBySalesOrderId] = await Promise.all([
      orderIds.length === 0
        ? Promise.resolve([] as SalesOrderLineEntity[])
        : this.salesOrderLines.find({
            where: { tenantId, salesOrderId: In(orderIds) },
          }),
      this.purchaseService.listLinkedPurchaseOrderIdsBySalesOrders(
        tenantId,
        orderIds,
      ),
    ]);
    const linesByOrderId = new Map<string, SalesOrderLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesByOrderId.get(line.salesOrderId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByOrderId.set(line.salesOrderId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toSalesOrderDto(
          row,
          linesByOrderId.get(row.id) ?? [],
          linkedBySalesOrderId.get(row.id) ?? [],
        ),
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

  async getSalesOrder(tenantId: string, orderId: string): Promise<SalesOrderDto> {
    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('sales.order.notFound');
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
      throw new NotFoundException('sales.customer.notFound');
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
      'order',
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
        throw new NotFoundException('sales.order.notFound');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.order.cannotDeleteStatus',
          args: { status: order.status },
        });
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('sales.order.requiresAtLeastOneLine');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const lines = manager.getRepository(SalesOrderLineEntity);

      const order = await orders.findOne({ where: { id: orderId, tenantId } });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.order.cannotUpdateStatus',
          args: { status: order.status },
        });
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('sales.customer.notFound');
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
          'order',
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
      throw new BadRequestException('sales.warehouseIdRequiredToSubmit');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SalesOrderEntity);
      const linesRepo = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: orderId, tenantId });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.order.cannotSubmitStatus',
          args: { status: order.status },
        });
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
    throw new BadRequestException('sales.order.mustSubmitForApproval');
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
      throw new NotFoundException('sales.order.notFound');
    }
    if (order.status !== SalesOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.order.cannotApproveStatus',
        args: { status: order.status },
      });
    }
    const warehouseId = order.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('sales.order.warehouseIdRequiredOnPending');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const lines = await linesRepo.find({ where: { salesOrderId: order.id, tenantId } });
    const customers = manager.getRepository(CustomerEntity);
    const customer = await findOneForUpdate(manager, customers, {
      id: order.customerId,
      tenantId,
    });
    if (!customer) {
      throw new NotFoundException('sales.customer.notFound');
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
      throw new NotFoundException('sales.order.notFound');
    }
    if (order.status !== SalesOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.order.cannotRevertApprovalStatus',
        args: { status: order.status },
      });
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
        throw new NotFoundException('sales.order.notFound');
      }
      if (
        order.status !== SalesOrderStatus.DRAFT &&
        order.status !== SalesOrderStatus.PENDING_APPROVAL &&
        order.status !== SalesOrderStatus.CONFIRMED
      ) {
        throw new BadRequestException({
          message: 'sales.order.cannotCancelStatus',
          args: { status: order.status },
        });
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
        throw new BadRequestException('sales.order.cannotCancelWithShippedQty');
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
      throw new BadRequestException({
        message: 'common.fieldRequired',
        args: { field: 'warehouseId' },
      });
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('sales.order.notFound');
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException({
        message: 'sales.order.purchaseShortageDraftOnly',
        args: { status: order.status },
      });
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
      throw new BadRequestException({
        message: 'common.fieldRequired',
        args: { field: 'warehouseId' },
      });
    }
    if (!input.vendorId?.trim()) {
      throw new BadRequestException({
        message: 'common.fieldRequired',
        args: { field: 'vendorId' },
      });
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const order = await this.salesOrders.findOne({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('sales.order.notFound');
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException({
        message: 'sales.order.cannotCreatePurchaseStatus',
        args: { status: order.status },
      });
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
      throw new BadRequestException('sales.order.noPurchaseShortage');
    }

    const requested =
      input.lines ??
      [...shortageByItem.values()].map((line) => ({
        itemId: line.itemId,
        quantity: line.shortageQuantity,
        unitPrice: 0,
      }));

    if (!requested.length) {
      throw new BadRequestException('purchase.order.requiresAtLeastOneLine');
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
        throw new BadRequestException('sales.order.duplicatePurchaseLineItem');
      }
      seen.add(line.itemId);
      const short = shortageByItem.get(line.itemId);
      if (!short) {
        throw new BadRequestException({
          message: 'sales.order.itemHasNoShortage',
          args: { itemId: line.itemId },
        });
      }
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('sales.order.lineQtyMustBePositive');
      }
      if (line.quantity > short.shortageQuantity + 1e-9) {
        throw new BadRequestException({
          message: 'sales.order.qtyExceedsShortage',
          args: {
            qty: line.quantity,
            itemId: line.itemId,
            shortage: short.shortageQuantity,
          },
        });
      }
      const unitPrice = line.unitPrice === undefined ? 0 : line.unitPrice;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException('sales.order.lineUnitPriceNonNegative');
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
    linkedPurchaseOrderIds?: string[],
  ): Promise<SalesOrderDto> {
    const resolvedLines =
      lines ??
      (await this.salesOrderLines.find({
        where: { salesOrderId: row.id, tenantId: row.tenantId },
      }));
    const resolvedLinked =
      linkedPurchaseOrderIds ??
      (await this.purchaseService.listLinkedPurchaseOrderIds(
        row.tenantId,
        row.id,
      ));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      warehouseId: row.warehouseId ?? null,
      status: row.status,
      orderedAt: row.orderedAt?.toISOString() ?? null,
      linkedPurchaseOrderIds: resolvedLinked,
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
      throw new NotFoundException('sales.customer.notFound');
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
      const lineAmount = roundUnitCost(
        Number(line.quantity) * Number(line.unitPrice),
      );
      orderedByOrder.set(
        line.salesOrderId,
        roundUnitCost(
          (orderedByOrder.get(line.salesOrderId) ?? 0) + lineAmount,
        ),
      );
    }
    const invoicedByOrder = new Map<string, number>();
    for (const invoice of invoices) {
      invoicedByOrder.set(
        invoice.salesOrderId,
        roundUnitCost(
          (invoicedByOrder.get(invoice.salesOrderId) ?? 0) +
            Number(invoice.totalAmount),
        ),
      );
    }

    return orders.reduce(
      (sum, order) =>
        roundUnitCost(
          sum +
            computeUninvoicedAmount(
              orderedByOrder.get(order.id) ?? 0,
              invoicedByOrder.get(order.id) ?? 0,
            ),
        ),
      0,
    );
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
    const levels = await this.inventoryService.listAllStockLevels(tenantId, {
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
      throw new BadRequestException('sales.order.cannotCancelOrDeleteWithLinkedPos');
    }
  }
}
