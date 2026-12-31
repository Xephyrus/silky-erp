import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseOrderStatus,
  PurchaseReturnStatus,
  SerialNumberSourceType,
  StockMovementType,
} from '@silky/common';
import type {
  CreatePurchaseReturnRequest,
  ListPurchaseReturnsQuery,
  PageMeta,
  PostPurchaseReturnRequest,
  PurchaseReturnDto,
  UnreturnPurchaseReturnRequest,
  UpdatePurchaseReturnRequest,
} from '@silky/contracts';
import {
  PurchaseDebitNoteEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireFiniteNumber } from '../../common/number-guard.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { sumLineAmount } from '../approval/document-amount.util.js';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class PurchaseReturnService {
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
    @InjectRepository(PurchaseReturnEntity)
    private readonly purchaseReturns: Repository<PurchaseReturnEntity>,
    @InjectRepository(PurchaseReturnLineEntity)
    private readonly purchaseReturnLines: Repository<PurchaseReturnLineEntity>,
  ) {}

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
        throw new BadRequestException({
          message: 'purchase.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('pr.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('pr.createdAt <= :to', { to });
    }

    qb.orderBy('pr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const returnIds = rows.map((row) => row.id);
    const allLines =
      returnIds.length === 0
        ? []
        : await this.purchaseReturnLines.find({
            where: { tenantId, purchaseReturnId: In(returnIds) },
          });
    const linesByReturnId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByReturnId.get(line.purchaseReturnId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByReturnId.set(line.purchaseReturnId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toReturnDto(row, linesByReturnId.get(row.id) ?? [])),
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

  async getPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    const row = await this.purchaseReturns.findOne({ where: { id: returnId, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.return.notFound');
    }
    return this.toReturnDto(row);
  }

  async createPurchaseReturn(
    tenantId: string,
    input: CreatePurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('purchase.return.requiresAtLeastOneLine');
    }

    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('purchase.vendor.notFound');
    }

    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('purchase.return.lineQtyMustBePositive');
      }
    }

    const reason = input.reason?.trim() || null;
    if (reason && reason.length > 200) {
      throw new BadRequestException('purchase.return.reasonTooLong');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const lines = manager.getRepository(PurchaseReturnLineEntity);

      const pricedLines = await this.assertPurchaseReturnSource(
        tenantId,
        input.vendorId,
        input.purchaseOrderId,
        input.lines,
        { manager },
      );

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
        pricedLines.map((line) =>
          lines.create({
            tenantId,
            purchaseReturnId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            returnedQuantity: '0',
            unitPrice: String(line.unitPrice),
            purchaseOrderLineId: line.purchaseOrderLineId ?? null,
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('purchase.return.requiresAtLeastOneLine');
    }

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const lines = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await returns.findOne({ where: { id: returnId, tenantId } });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      if (doc.status !== PurchaseReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.return.cannotUpdateStatus',
          args: { status: doc.status },
        });
      }

      if (input.vendorId !== undefined) {
        const vendor = await this.vendors.findOne({
          where: { id: input.vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('purchase.vendor.notFound');
        }
        doc.vendorId = input.vendorId;
      }

      if (input.purchaseOrderId !== undefined) {
        doc.purchaseOrderId = input.purchaseOrderId?.trim() || null;
      }

      if (input.reason !== undefined) {
        const reason = input.reason?.trim() || null;
        if (reason && reason.length > 200) {
          throw new BadRequestException('purchase.return.reasonTooLong');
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

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
          if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
            throw new BadRequestException('purchase.return.lineQtyMustBePositive');
          }
        }
      }

      const pricedLines = await this.assertPurchaseReturnSource(
        tenantId,
        doc.vendorId,
        doc.purchaseOrderId ?? undefined,
        nextLines,
        { manager, excludeReturnId: doc.id },
      );

      await returns.save(doc);

      if (input.lines !== undefined) {
        await lines.delete({ purchaseReturnId: doc.id, tenantId });
        await lines.save(
          pricedLines.map((line) =>
            lines.create({
              tenantId,
              purchaseReturnId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              returnedQuantity: '0',
              unitPrice: String(line.unitPrice),
              purchaseOrderLineId: line.purchaseOrderLineId ?? null,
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
        throw new NotFoundException('purchase.return.notFound');
      }
      if (doc.status !== PurchaseReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.return.cannotDeleteStatus',
          args: { status: doc.status },
        });
      }
      await lines.delete({ purchaseReturnId: doc.id, tenantId });
      await returns.remove(doc);
    });
  }

  async submitPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const linesRepo = manager.getRepository(PurchaseReturnLineEntity);
      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      if (doc.status !== PurchaseReturnStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.return.cannotSubmitStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      await this.reassertPurchaseReturnCapacity(tenantId, doc, lines, manager);

      doc.status = PurchaseReturnStatus.PENDING_APPROVAL;
      await returns.save(doc);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.PURCHASE_RETURN,
          documentId: doc.id,
          documentAmount: sumLineAmount(lines),
        },
        manager,
      );
      return this.toReturnDto(doc, lines);
    });
  }

  async applyApprovedPurchaseReturn(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): Promise<void> {
    const returns = manager.getRepository(PurchaseReturnEntity);
    const linesRepo = manager.getRepository(PurchaseReturnLineEntity);
    const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
    if (!doc) {
      throw new NotFoundException('purchase.return.notFound');
    }
    if (doc.status !== PurchaseReturnStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.return.cannotApproveStatus',
        args: { status: doc.status },
      });
    }
    const lines = await linesRepo.find({
      where: { purchaseReturnId: doc.id, tenantId },
    });
    await this.reassertPurchaseReturnCapacity(tenantId, doc, lines, manager);
    doc.status = PurchaseReturnStatus.SUBMITTED;
    await returns.save(doc);
  }

  async revertPurchaseReturnApproval(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): Promise<void> {
    const returns = manager.getRepository(PurchaseReturnEntity);
    const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
    if (!doc) {
      throw new NotFoundException('purchase.return.notFound');
    }
    if (doc.status !== PurchaseReturnStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.return.cannotRevertApprovalStatus',
        args: { status: doc.status },
      });
    }
    doc.status = PurchaseReturnStatus.DRAFT;
    await returns.save(doc);
  }

  async cancelPurchaseReturn(tenantId: string, returnId: string): Promise<PurchaseReturnDto> {
    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const linesRepo = manager.getRepository(PurchaseReturnLineEntity);
      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      if (
        doc.status !== PurchaseReturnStatus.DRAFT &&
        doc.status !== PurchaseReturnStatus.PENDING_APPROVAL &&
        doc.status !== PurchaseReturnStatus.SUBMITTED
      ) {
        throw new BadRequestException({
          message: 'purchase.return.cannotCancelStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      if (lines.some((line) => Number(line.returnedQuantity) > 0)) {
        throw new BadRequestException('purchase.return.cannotCancelWithReturnedQty');
      }

      if (doc.status === PurchaseReturnStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.PURCHASE_RETURN,
          doc.id,
          manager,
        );
      }

      doc.status = PurchaseReturnStatus.CANCELLED;
      await returns.save(doc);
      return this.toReturnDto(doc, lines);
    });
  }

  async postPurchaseReturn(
    tenantId: string,
    returnId: string,
    input: PostPurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const linesRepo = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      if (
        doc.status !== PurchaseReturnStatus.SUBMITTED &&
        doc.status !== PurchaseReturnStatus.PARTIALLY_RETURNED
      ) {
        throw new BadRequestException({
          message: 'purchase.return.cannotPostStatus',
          args: { status: doc.status },
        });
      }
      if (doc.warehouseId && doc.warehouseId !== input.warehouseId) {
        throw new BadRequestException('purchase.return.warehouseMismatch');
      }

      const lines = await linesRepo.find({ where: { purchaseReturnId: doc.id, tenantId } });
      await this.reassertPurchaseReturnCapacity(tenantId, doc, lines, manager);
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const postPlan: Array<{
        lineId: string;
        quantity: number;
        binId?: string;
        lotCode?: string;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines.map((line) => ({
          lineId: line.id,
          quantity: Number(line.quantity) - Number(line.returnedQuantity),
        }));

      for (const plan of postPlan) {
        const qty = requireFiniteNumber(plan.quantity, 'purchase.return.postQuantityPositive');
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'purchase.return.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const remaining = Number(line.quantity) - Number(line.returnedQuantity);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'purchase.return.qtyExceedsRemaining',
            args: { qty, remaining, lineId: line.id },
          });
        }

        const sliceBin = plan.binId?.trim() ?? input.binId?.trim();
        const sliceLot = plan.lotCode ?? input.lotCode;
        // Void (delete) AVAILABLE codes so the same physical SN can re-enter later.
        // Omit inbound source match — codes originated from PO/adjust/WO/etc.
        await this.inventoryService.voidSerialInbound(tenantId, {
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          serialNumbers: plan.serialNumbers,
          manager,
        });
        await this.inventoryService.adjustStock({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          ...(sliceBin ? { binId: sliceBin } : {}),
          ...(sliceLot !== undefined ? { lotCode: sliceLot } : {}),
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

  /**
   * Reverse prior return OUTBOUND. PARTIALLY_RETURNED | RETURNED.
   * Omit lines to unreturn all currently returned qty.
   */
  async unreturnPurchaseReturn(
    tenantId: string,
    returnId: string,
    input: UnreturnPurchaseReturnRequest,
  ): Promise<PurchaseReturnDto> {
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    return this.dataSource.transaction(async (manager) => {
      const returns = manager.getRepository(PurchaseReturnEntity);
      const linesRepo = manager.getRepository(PurchaseReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, { id: returnId, tenantId });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      if (
        doc.status !== PurchaseReturnStatus.PARTIALLY_RETURNED &&
        doc.status !== PurchaseReturnStatus.RETURNED
      ) {
        throw new BadRequestException({
          message: 'purchase.return.cannotUnreturnStatus',
          args: { status: doc.status },
        });
      }
      if (!doc.warehouseId) {
        throw new BadRequestException('purchase.return.noLockedReturnWarehouse');
      }
      if (input.warehouseId !== doc.warehouseId) {
        throw new BadRequestException('purchase.return.warehouseMismatch');
      }

      const openDebit = await manager.getRepository(PurchaseDebitNoteEntity).findOne({
        where: {
          tenantId,
          purchaseReturnId: doc.id,
          status: Not(PurchaseDebitNoteStatus.CANCELLED),
        },
      });
      if (openDebit) {
        throw new BadRequestException('purchase.return.cannotUnreturnWithActiveDebitNote');
      }

      const lines = await linesRepo.find({ where: { purchaseReturnId: doc.id, tenantId } });
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const unreturnPlan: Array<{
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
            quantity: Number(line.returnedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!unreturnPlan.length) {
        throw new BadRequestException('purchase.return.nothingLeftToUnreturn');
      }

      for (const plan of unreturnPlan) {
        const qty = requireFiniteNumber(plan.quantity, 'purchase.return.unreturnQuantityPositive');
        if (qty <= 0) {
          continue;
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'purchase.return.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }

        const returned = Number(line.returnedQuantity);
        if (qty > returned + 1e-9) {
          throw new BadRequestException({
            message: 'purchase.return.unreturnExceedsReturned',
            args: { qty, returned, lineId: line.id },
          });
        }

        const sliceBin = plan.binId?.trim() ?? input.binId?.trim();
        const sliceLot = plan.lotCode ?? input.lotCode;
        const sliceSpecified = Boolean(sliceBin) && sliceLot !== undefined;
        const restored = await this.inventoryService.reversePriorOutbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: input.warehouseId,
          quantity: qty,
          outboundReferenceType: 'purchase_return',
          reverseReferenceType: 'purchase_return_unreturn',
          referenceId: doc.id,
          manager,
          ...(sliceSpecified ? { binId: sliceBin!, lotCode: sliceLot } : {}),
        });

        // Forward void-deleted AVAILABLE codes; re-register on restored slices.
        const normalizedCodes = plan.serialNumbers ?? [];
        // Preserve original PO provenance so later PO unreceive can void these serials
        // again. Standalone returns keep the return document as their source.
        const serialSource =
          doc.purchaseOrderId && line.purchaseOrderLineId
            ? {
                sourceType: SerialNumberSourceType.PURCHASE_ORDER,
                sourceId: doc.purchaseOrderId,
                sourceLineId: line.purchaseOrderLineId,
              }
            : {
                sourceType: SerialNumberSourceType.PURCHASE_RETURN,
                sourceId: doc.id,
                sourceLineId: line.id,
              };
        let codeOffset = 0;
        for (const slice of restored) {
          const sliceQty = slice.quantity;
          const take = normalizedCodes.length > 0 ? Math.round(sliceQty) : 0;
          const sliceCodes =
            normalizedCodes.length > 0
              ? normalizedCodes.slice(codeOffset, codeOffset + take)
              : undefined;
          if (normalizedCodes.length > 0) {
            codeOffset += take;
          }
          await this.inventoryService.registerSerialInbound(tenantId, {
            itemId: line.itemId,
            warehouseId: input.warehouseId,
            binId: slice.binId,
            lotCode: slice.lotCode,
            quantity: sliceQty,
            serialNumbers: sliceCodes,
            ...serialSource,
            manager,
          });
        }
        if (normalizedCodes.length > 0 && codeOffset !== normalizedCodes.length) {
          throw new BadRequestException('inventory.serial.codesRequired');
        }

        line.returnedQuantity = String(returned - qty);
        await linesRepo.save(line);
      }

      const refreshed = await linesRepo.find({ where: { purchaseReturnId: doc.id, tenantId } });
      this.applyPurchaseReturnStatus(doc, refreshed);
      const anyReturned = refreshed.some((line) => Number(line.returnedQuantity) > 1e-9);
      if (!anyReturned) {
        doc.warehouseId = null;
        doc.returnedAt = null;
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
      unitPrice: number;
      purchaseOrderLineId?: string;
    }>,
    options?: { manager?: EntityManager; excludeReturnId?: string },
  ): Promise<
    Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      purchaseOrderLineId: string | null;
    }>
  > {
    const manager = options?.manager;
    const ordersRepo = manager ? manager.getRepository(PurchaseOrderEntity) : this.purchaseOrders;
    const poLinesRepo = manager
      ? manager.getRepository(PurchaseOrderLineEntity)
      : this.purchaseOrderLines;
    const returnLinesRepo = manager
      ? manager.getRepository(PurchaseReturnLineEntity)
      : this.purchaseReturnLines;

    let poLineMap = new Map<string, PurchaseOrderLineEntity>();
    if (purchaseOrderId) {
      const order = manager
        ? await findOneForUpdate(manager, ordersRepo, {
            id: purchaseOrderId,
            tenantId,
          })
        : await ordersRepo.findOne({ where: { id: purchaseOrderId, tenantId } });
      if (!order) {
        throw new NotFoundException('purchase.return.linkedOrderNotFound');
      }
      if (
        order.status === PurchaseOrderStatus.DRAFT ||
        order.status === PurchaseOrderStatus.CANCELLED
      ) {
        throw new BadRequestException({
          message: 'purchase.return.cannotLinkOrderStatus',
          args: { status: order.status },
        });
      }
      if (order.vendorId !== vendorId) {
        throw new BadRequestException('purchase.return.vendorMustMatchOrder');
      }

      const poLines = await poLinesRepo.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      poLineMap = new Map(poLines.map((line) => [line.id, line]));

      for (const line of lines) {
        if (!line.purchaseOrderLineId?.trim()) {
          throw new BadRequestException('purchase.return.linesRequirePoLineId');
        }
      }
    }

    const requestBySource = new Map<string, number>();
    for (const line of lines) {
      const sourceId = line.purchaseOrderLineId?.trim();
      if (!sourceId) continue;
      requestBySource.set(sourceId, (requestBySource.get(sourceId) ?? 0) + Number(line.quantity));
    }

    const occupiedBySource = new Map<string, number>();
    const sourceIds = [...requestBySource.keys()];
    if (sourceIds.length > 0) {
      const qb = returnLinesRepo
        .createQueryBuilder('line')
        .innerJoin(PurchaseReturnEntity, 'hdr', 'hdr.id = line.purchaseReturnId')
        .where('line.tenantId = :tenantId', { tenantId })
        .andWhere('line.purchaseOrderLineId IN (:...sourceIds)', { sourceIds })
        .andWhere('hdr.status != :cancelled', {
          cancelled: PurchaseReturnStatus.CANCELLED,
        });
      if (options?.excludeReturnId) {
        qb.andWhere('hdr.id != :excludeReturnId', {
          excludeReturnId: options.excludeReturnId,
        });
      }
      const existing = await qb.getMany();
      for (const row of existing) {
        if (!row.purchaseOrderLineId) continue;
        occupiedBySource.set(
          row.purchaseOrderLineId,
          (occupiedBySource.get(row.purchaseOrderLineId) ?? 0) + Number(row.quantity),
        );
      }
    }

    const priced: Array<{
      itemId: string;
      quantity: number;
      unitPrice: number;
      purchaseOrderLineId: string | null;
    }> = [];

    for (const line of lines) {
      const sourceId = line.purchaseOrderLineId?.trim() || null;
      if (!sourceId) {
        priced.push({
          itemId: line.itemId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          purchaseOrderLineId: null,
        });
        continue;
      }
      if (!purchaseOrderId) {
        throw new BadRequestException('purchase.return.poLineIdRequiresOrderId');
      }
      const poLine = poLineMap.get(sourceId);
      if (!poLine) {
        throw new BadRequestException({
          message: 'purchase.return.poLineNotOnLinkedOrder',
          args: { lineId: sourceId },
        });
      }
      if (poLine.itemId !== line.itemId) {
        throw new BadRequestException('purchase.return.itemMustMatchPoLine');
      }
      const received = Number(poLine.receivedQuantity);
      const requested = requestBySource.get(sourceId) ?? 0;
      const occupied = occupiedBySource.get(sourceId) ?? 0;
      if (occupied + requested > received + 1e-9) {
        throw new BadRequestException({
          message: 'purchase.return.qtyExceedsPoReceived',
          args: { qty: occupied + requested, received, occupied },
        });
      }
      priced.push({
        itemId: line.itemId,
        quantity: line.quantity,
        unitPrice: Number(poLine.unitPrice),
        purchaseOrderLineId: sourceId,
      });
    }

    return priced;
  }

  private async reassertPurchaseReturnCapacity(
    tenantId: string,
    doc: PurchaseReturnEntity,
    lines: PurchaseReturnLineEntity[],
    manager: EntityManager,
  ): Promise<void> {
    if (!doc.purchaseOrderId) {
      return;
    }
    await this.assertPurchaseReturnSource(
      tenantId,
      doc.vendorId,
      doc.purchaseOrderId,
      lines.map((line) => ({
        itemId: line.itemId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        purchaseOrderLineId: line.purchaseOrderLineId ?? undefined,
      })),
      { manager, excludeReturnId: doc.id },
    );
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
