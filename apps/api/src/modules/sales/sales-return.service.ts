import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesCreditNoteStatus,
  SalesOrderStatus,
  SalesReturnStatus,
  SerialNumberSourceType,
  StockMovementType,
} from '@silky/common';
import type {
  ConfirmSalesReturnRequest,
  CreateSalesReturnRequest,
  ListSalesReturnsQuery,
  PageMeta,
  ReceiveSalesReturnRequest,
  SalesReturnDto,
  SubmitSalesReturnRequest,
  UnreceiveSalesReturnRequest,
  UpdateSalesReturnRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  SalesCreditNoteEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { sumLineAmount } from '../approval/document-amount.util.js';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class SalesReturnService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(SalesReturnEntity)
    private readonly salesReturns: Repository<SalesReturnEntity>,
    @InjectRepository(SalesReturnLineEntity)
    private readonly salesReturnLines: Repository<SalesReturnLineEntity>,
  ) {}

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
        throw new BadRequestException({
          message: 'sales.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('sr.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('sr.createdAt <= :to', { to });
    }

    qb.orderBy('sr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const returnIds = rows.map((row) => row.id);
    const allLines =
      returnIds.length === 0
        ? []
        : await this.salesReturnLines.find({
            where: { tenantId, salesReturnId: In(returnIds) },
          });
    const linesByReturnId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByReturnId.get(line.salesReturnId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByReturnId.set(line.salesReturnId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toSalesReturnDto(row, linesByReturnId.get(row.id) ?? [])),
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

  async getSalesReturn(tenantId: string, returnId: string): Promise<SalesReturnDto> {
    const row = await this.salesReturns.findOne({ where: { id: returnId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.return.notFound');
    }
    return this.toSalesReturnDto(row);
  }

  async createSalesReturn(
    tenantId: string,
    input: CreateSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('sales.return.requiresAtLeastOneLine');
    }

    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('sales.customer.notFound');
    }

    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
      this.assertSalesReturnLineInput(line);
    }

    const reason = input.reason?.trim() || null;
    if (reason && reason.length > 200) {
      throw new BadRequestException('sales.return.reasonTooLong');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const lines = manager.getRepository(SalesReturnLineEntity);

      const pricedLines = await this.assertSalesReturnSource(
        tenantId,
        input.customerId,
        input.salesOrderId,
        input.lines,
        { manager },
      );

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
        pricedLines.map((line) =>
          lines.create({
            tenantId,
            salesReturnId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            receivedQuantity: '0',
            unitPrice: String(line.unitPrice),
            salesOrderLineId: line.salesOrderLineId ?? null,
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('sales.return.requiresAtLeastOneLine');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const lines = manager.getRepository(SalesReturnLineEntity);

      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      if (doc.status !== SalesReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.return.cannotUpdateStatus',
          args: { status: doc.status },
        });
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('sales.customer.notFound');
        }
        doc.customerId = input.customerId;
      }

      if (input.salesOrderId !== undefined) {
        doc.salesOrderId = input.salesOrderId?.trim() || null;
      }

      if (input.reason !== undefined) {
        const reason = input.reason?.trim() || null;
        if (reason && reason.length > 200) {
          throw new BadRequestException('sales.return.reasonTooLong');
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

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
          this.assertSalesReturnLineInput(line);
        }
      }

      const pricedLines = await this.assertSalesReturnSource(
        tenantId,
        doc.customerId,
        doc.salesOrderId ?? undefined,
        nextLines,
        { manager, excludeReturnId: doc.id },
      );

      await returns.save(doc);

      if (input.lines !== undefined) {
        await lines.delete({ salesReturnId: doc.id, tenantId });
        await lines.save(
          pricedLines.map((line) =>
            lines.create({
              tenantId,
              salesReturnId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              receivedQuantity: '0',
              unitPrice: String(line.unitPrice),
              salesOrderLineId: line.salesOrderLineId ?? null,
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
        throw new NotFoundException('sales.return.notFound');
      }
      if (doc.status !== SalesReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.return.cannotDeleteStatus',
          args: { status: doc.status },
        });
      }
      await lines.delete({ salesReturnId: doc.id, tenantId });
      await returns.remove(doc);
    });
  }

  async submitSalesReturn(
    tenantId: string,
    returnId: string,
    input: SubmitSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    const warehouseId = input.warehouseId?.trim();
    if (!warehouseId) {
      throw new BadRequestException('sales.warehouseIdRequiredToSubmit');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const linesRepo = manager.getRepository(SalesReturnLineEntity);
      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      if (doc.status !== SalesReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.return.cannotSubmitStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      await this.reassertSalesReturnCapacity(tenantId, doc, lines, manager);

      doc.status = SalesReturnStatus.PENDING_APPROVAL;
      doc.warehouseId = warehouseId;
      await returns.save(doc);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SALES_RETURN,
          documentId: doc.id,
          documentAmount: sumLineAmount(lines),
        },
        manager,
      );
      return this.toSalesReturnDto(doc, lines);
    });
  }

  async confirmSalesReturn(
    _tenantId: string,
    _returnId: string,
    _input: ConfirmSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    throw new BadRequestException('sales.return.mustSubmitForApproval');
  }

  async applyApprovedSalesReturn(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): Promise<void> {
    const returns = manager.getRepository(SalesReturnEntity);
    const linesRepo = manager.getRepository(SalesReturnLineEntity);
    const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
    if (!doc) {
      throw new NotFoundException('sales.return.notFound');
    }
    if (doc.status !== SalesReturnStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.return.cannotApproveStatus',
        args: { status: doc.status },
      });
    }
    if (!doc.warehouseId?.trim()) {
      throw new BadRequestException('sales.return.warehouseIdRequiredOnPending');
    }
    const lines = await linesRepo.find({
      where: { salesReturnId: doc.id, tenantId },
    });
    await this.reassertSalesReturnCapacity(tenantId, doc, lines, manager);
    doc.status = SalesReturnStatus.CONFIRMED;
    await returns.save(doc);
  }

  async revertSalesReturnApproval(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): Promise<void> {
    const returns = manager.getRepository(SalesReturnEntity);
    const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
    if (!doc) {
      throw new NotFoundException('sales.return.notFound');
    }
    if (doc.status !== SalesReturnStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.return.cannotRevertApprovalStatus',
        args: { status: doc.status },
      });
    }
    doc.status = SalesReturnStatus.DRAFT;
    doc.warehouseId = null;
    await returns.save(doc);
  }

  async cancelSalesReturn(tenantId: string, returnId: string): Promise<SalesReturnDto> {
    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const linesRepo = manager.getRepository(SalesReturnLineEntity);
      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      if (
        doc.status !== SalesReturnStatus.DRAFT &&
        doc.status !== SalesReturnStatus.PENDING_APPROVAL &&
        doc.status !== SalesReturnStatus.CONFIRMED
      ) {
        throw new BadRequestException({
          message: 'sales.return.cannotCancelStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      if (lines.some((line) => Number(line.receivedQuantity) > 0)) {
        throw new BadRequestException('sales.return.cannotCancelWithReceivedQty');
      }

      if (doc.status === SalesReturnStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.SALES_RETURN,
          doc.id,
          manager,
        );
      }

      doc.status = SalesReturnStatus.CANCELLED;
      await returns.save(doc);
      return this.toSalesReturnDto(doc, lines);
    });
  }

  async receiveSalesReturn(
    tenantId: string,
    returnId: string,
    input: ReceiveSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const linesRepo = manager.getRepository(SalesReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      if (
        doc.status !== SalesReturnStatus.CONFIRMED &&
        doc.status !== SalesReturnStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException({
          message: 'sales.return.cannotReceiveStatus',
          args: { status: doc.status },
        });
      }
      if (!doc.warehouseId) {
        throw new BadRequestException('sales.return.noWarehouseConfirmFirst');
      }
      if (input.warehouseId !== doc.warehouseId) {
        throw new BadRequestException('sales.return.receiveWarehouseMismatch');
      }

      const lines = await linesRepo.find({ where: { salesReturnId: doc.id, tenantId } });
      await this.reassertSalesReturnCapacity(tenantId, doc, lines, manager);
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

      const defaultBin = await this.inventoryService.getDefaultBin(
        tenantId,
        input.warehouseId,
        manager,
      );

      for (const plan of receivePlan) {
        const qty = requireFiniteNumber(plan.quantity, 'sales.return.receiveQuantityPositive');
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'sales.return.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const remaining = Number(line.quantity) - Number(line.receivedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'sales.return.receiveExceedsRemaining',
            args: { qty, remaining, lineId: line.id },
          });
        }

        const receiveBinId = plan.binId?.trim() || input.binId?.trim() || defaultBin.id;
        const receiveLot =
          plan.lotCode !== undefined
            ? plan.lotCode
            : input.lotCode !== undefined
              ? input.lotCode
              : undefined;
        await this.inventoryService.restoreSerialConsumed(tenantId, {
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          binId: receiveBinId,
          ...(receiveLot !== undefined
            ? { lotCode: this.inventoryService.normalizeLotCode(receiveLot) }
            : {}),
          quantity: qty,
          serialNumbers: plan.serialNumbers,
          ...(doc.salesOrderId
            ? {
                outboundSourceType: SerialNumberSourceType.SALES_ORDER,
                outboundSourceId: doc.salesOrderId,
              }
            : {}),
          manager,
        });
        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          binId: receiveBinId,
          ...(receiveLot !== undefined ? { lotCode: receiveLot } : {}),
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

  /**
   * Reverse prior return INBOUND. PARTIALLY_RECEIVED | RECEIVED.
   * Omit lines to unreceive all currently received qty.
   */
  async unreceiveSalesReturn(
    tenantId: string,
    returnId: string,
    input: UnreceiveSalesReturnRequest,
  ): Promise<SalesReturnDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(SalesReturnEntity);
      const linesRepo = manager.getRepository(SalesReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      if (
        doc.status !== SalesReturnStatus.PARTIALLY_RECEIVED &&
        doc.status !== SalesReturnStatus.RECEIVED
      ) {
        throw new BadRequestException({
          message: 'sales.return.cannotUnreceiveStatus',
          args: { status: doc.status },
        });
      }
      if (!doc.warehouseId) {
        throw new BadRequestException('sales.return.noWarehouseConfirmFirst');
      }
      if (input.warehouseId !== doc.warehouseId) {
        throw new BadRequestException('sales.return.receiveWarehouseMismatch');
      }

      const openCredit = await manager.getRepository(SalesCreditNoteEntity).findOne({
        where: {
          tenantId,
          salesReturnId: doc.id,
          status: Not(SalesCreditNoteStatus.CANCELLED),
        },
      });
      if (openCredit) {
        throw new BadRequestException('sales.return.cannotUnreceiveWithActiveCreditNote');
      }

      const lines = await linesRepo.find({ where: { salesReturnId: doc.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unreceivePlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines
          .map((line) => ({
            lineId: line.id,
            quantity: Number(line.receivedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!unreceivePlan.length) {
        throw new BadRequestException('sales.return.nothingLeftToUnreceive');
      }

      for (const plan of unreceivePlan) {
        const qty = requireFiniteNumber(plan.quantity, 'sales.return.unreceiveQuantityPositive');
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'sales.return.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const received = Number(line.receivedQuantity);
        if (qty > received + 1e-9) {
          throw new BadRequestException({
            message: 'sales.return.unreceiveExceedsReceived',
            args: { qty, received, lineId: line.id },
          });
        }

        const sliceBin = plan.binId?.trim() ?? input.binId?.trim();
        const sliceLot = plan.lotCode ?? input.lotCode;
        const sliceSpecified = Boolean(sliceBin) && sliceLot !== undefined;
        await this.inventoryService.reversePriorInbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          inboundReferenceType: 'sales_return',
          reverseReferenceType: 'sales_return_unreceive',
          referenceId: doc.id,
          manager,
          ...(sliceSpecified ? { binId: sliceBin!, lotCode: sliceLot } : {}),
        });

        // Re-consume AVAILABLE codes restored by receive.
        await this.inventoryService.consumeSerialOutbound(tenantId, {
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          serialNumbers: plan.serialNumbers,
          ...(sliceBin ? { binId: sliceBin } : {}),
          ...(sliceLot !== undefined
            ? { lotCode: this.inventoryService.normalizeLotCode(sliceLot) }
            : {}),
          sourceType: doc.salesOrderId
            ? SerialNumberSourceType.SALES_ORDER
            : SerialNumberSourceType.SALES_RETURN,
          sourceId: doc.salesOrderId ?? doc.id,
          sourceLineId: doc.salesOrderId ? (line.salesOrderLineId ?? null) : line.id,
          manager,
        });

        line.receivedQuantity = String(received - qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { salesReturnId: doc.id, tenantId } });
      this.applySalesReturnStatus(doc, refreshed);
      const anyReceived = refreshed.some((line) => Number(line.receivedQuantity) > 1e-9);
      if (!anyReceived) {
        doc.receivedAt = null;
      }
      await returns.save(doc);

      return this.toSalesReturnDto(doc, refreshed);
    });
  }

  /**
   * Service-level guard in addition to the DTO: unlinked returns take the
   * caller's unit price, so reject non-finite or negative prices before they
   * can reach a return line.
   */
  private assertSalesReturnLineInput(line: {
    quantity: number | string;
    unitPrice: number | string | null | undefined;
  }): void {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException('sales.return.lineQtyMustBePositive');
    }
    if (line.unitPrice == null || line.unitPrice === '') {
      throw new BadRequestException('sales.return.lineUnitPriceNonNegative');
    }
    const unitPrice = Number(line.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new BadRequestException('sales.return.lineUnitPriceNonNegative');
    }
  }

  private async assertSalesReturnSource(
    tenantId: string,
    customerId: string,
    salesOrderId: string | undefined,
    lines: Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      salesOrderLineId?: string;
    }>,
    options?: { manager?: EntityManager; excludeReturnId?: string },
  ): Promise<
    Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      salesOrderLineId: string | null;
    }>
  > {
    const manager = options?.manager;
    const ordersRepo = manager ? manager.getRepository(SalesOrderEntity) : this.salesOrders;
    const soLinesRepo = manager
      ? manager.getRepository(SalesOrderLineEntity)
      : this.salesOrderLines;
    const returnLinesRepo = manager
      ? manager.getRepository(SalesReturnLineEntity)
      : this.salesReturnLines;

    let soLineMap = new Map<string, SalesOrderLineEntity>();
    if (salesOrderId) {
      const order = manager
        ? await findOneForUpdate(manager, ordersRepo, {
            id: salesOrderId,
            tenantId,
          })
        : await ordersRepo.findOne({ where: { id: salesOrderId, tenantId } });
      if (!order) {
        throw new NotFoundException('sales.return.linkedOrderNotFound');
      }
      if (order.status === SalesOrderStatus.DRAFT || order.status === SalesOrderStatus.CANCELLED) {
        throw new BadRequestException({
          message: 'sales.return.cannotLinkOrderStatus',
          args: { status: order.status },
        });
      }
      if (order.customerId !== customerId) {
        throw new BadRequestException('sales.return.customerMustMatchOrder');
      }

      const soLines = await soLinesRepo.find({
        where: { salesOrderId: order.id, tenantId },
      });
      soLineMap = new Map(soLines.map((line) => [line.id, line]));

      for (const line of lines) {
        if (!line.salesOrderLineId?.trim()) {
          throw new BadRequestException('sales.return.linesRequireSoLineId');
        }
      }
    }

    const requestBySource = new Map<string, number>();
    for (const line of lines) {
      const sourceId = line.salesOrderLineId?.trim();
      if (!sourceId) continue;
      requestBySource.set(sourceId, (requestBySource.get(sourceId) ?? 0) + Number(line.quantity));
    }

    const occupiedBySource = new Map<string, number>();
    const sourceIds = [...requestBySource.keys()];
    if (sourceIds.length > 0) {
      const qb = returnLinesRepo
        .createQueryBuilder('line')
        .innerJoin(SalesReturnEntity, 'hdr', 'hdr.id = line.salesReturnId')
        .where('line.tenantId = :tenantId', { tenantId })
        .andWhere('line.salesOrderLineId IN (:...sourceIds)', { sourceIds })
        .andWhere('hdr.status != :cancelled', {
          cancelled: SalesReturnStatus.CANCELLED,
        });
      if (options?.excludeReturnId) {
        qb.andWhere('hdr.id != :excludeReturnId', {
          excludeReturnId: options.excludeReturnId,
        });
      }
      const existing = await qb.getMany();
      for (const row of existing) {
        if (!row.salesOrderLineId) continue;
        occupiedBySource.set(
          row.salesOrderLineId,
          (occupiedBySource.get(row.salesOrderLineId) ?? 0) + Number(row.quantity),
        );
      }
    }

    const priced: Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      salesOrderLineId: string | null;
    }> = [];

    for (const line of lines) {
      this.assertSalesReturnLineInput(line);
      const sourceId = line.salesOrderLineId?.trim() || null;
      if (!sourceId) {
        priced.push({
          itemId: line.itemId,
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          salesOrderLineId: null,
        });
        continue;
      }
      if (!salesOrderId) {
        throw new BadRequestException('sales.return.soLineIdRequiresOrderId');
      }
      const soLine = soLineMap.get(sourceId);
      if (!soLine) {
        throw new BadRequestException({
          message: 'sales.return.soLineNotOnLinkedOrder',
          args: { lineId: sourceId },
        });
      }
      if (soLine.itemId !== line.itemId) {
        throw new BadRequestException('sales.return.itemMustMatchSoLine');
      }
      const shipped = Number(soLine.shippedQuantity);
      const requested = requestBySource.get(sourceId) ?? 0;
      const occupied = occupiedBySource.get(sourceId) ?? 0;
      if (occupied + requested > shipped + 1e-9) {
        throw new BadRequestException({
          message: 'sales.return.qtyExceedsSoShipped',
          args: {
            qty: occupied + requested,
            shipped,
            occupied,
          },
        });
      }
      priced.push({
        itemId: line.itemId,
        quantity: line.quantity,
        unitPrice: Number(soLine.unitPrice),
        salesOrderLineId: sourceId,
      });
    }

    return priced;
  }

  private async reassertSalesReturnCapacity(
    tenantId: string,
    doc: SalesReturnEntity,
    lines: SalesReturnLineEntity[],
    manager: EntityManager,
  ): Promise<void> {
    if (!doc.salesOrderId) {
      return;
    }
    await this.assertSalesReturnSource(
      tenantId,
      doc.customerId,
      doc.salesOrderId,
      lines.map((line) => ({
        itemId: line.itemId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        salesOrderLineId: line.salesOrderLineId ?? undefined,
      })),
      { manager, excludeReturnId: doc.id },
    );
  }

  private applySalesReturnStatus(doc: SalesReturnEntity, lines: SalesReturnLineEntity[]): void {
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

  private normalizeOptionalText(value: string | null | undefined, maxLen: number): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException({
        message: 'sales.textTooLong',
        args: { maxLen },
      });
    }
    return trimmed;
  }
}
