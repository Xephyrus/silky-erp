import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
} from '@silky/common';
import type {
  CreatePurchaseInvoiceRequest,
  ListPurchaseInvoicesQuery,
  PageMeta,
  PurchaseInvoiceDto,
  PurchaseInvoiceLineDto,
  PurchaseInvoiceLineInput,
  PurchasePaymentDto,
  RecordPurchasePaymentRequest,
  UpdatePurchaseInvoiceRequest,
} from '@silky/contracts';
import {
  PurchaseInvoiceEntity,
  PurchaseInvoiceLineEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  TenantEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { toIsoDateOnly } from '../periods/accounting-period.service.js';
import { normalizeNotes } from './finance-notes.util.js';
import {
  applyIssuedDocPaidStatus,
  normalizeDueDate,
  resolveDocFxForTenant,
  resolveDueDateFromTerms,
  resolvePaymentBankAccount,
} from './finance-payment.util.js';
import { moneyProduct, round4 } from '../gl/gl-math.util.js';
import { GlService } from '../gl/gl.service.js';
import {
  assertApThreeWayMatch,
  poUnitPriceToDoc,
  reconstructIssuedApInvoiceLines,
  resolveLegacyInvoiceLines,
  seedApInvoiceLinesFromPo,
  sumInvoiceLineAmounts,
  type ApMatchInvoiceLine,
  type ApMatchPoLine,
} from './ap-three-way-match.util.js';

const ISSUED_FAMILY_STATUSES: PurchaseInvoiceStatus[] = [
  PurchaseInvoiceStatus.ISSUED,
  PurchaseInvoiceStatus.PARTIALLY_PAID,
  PurchaseInvoiceStatus.PAID,
];

@Injectable()
export class ApInvoiceService {
  private readonly logger = new Logger(ApInvoiceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchaseInvoiceLineEntity)
    private readonly purchaseInvoiceLines: Repository<PurchaseInvoiceLineEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
  ) {}

  /** Qty already consumed by other open/issued bills (excludes CANCELLED/DRAFT). */
  private readonly consumingInvoiceStatuses = [
    PurchaseInvoiceStatus.PENDING_APPROVAL,
    PurchaseInvoiceStatus.ISSUED,
    PurchaseInvoiceStatus.PARTIALLY_PAID,
    PurchaseInvoiceStatus.PAID,
  ];

  async listPurchaseInvoices(
    tenantId: string,
    query: ListPurchaseInvoicesQuery = {},
  ): Promise<{ items: PurchaseInvoiceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseInvoices
      .createQueryBuilder('inv')
      .where('inv.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseInvoiceStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('inv.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(inv.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.vendorId) {
      qb.andWhere('inv.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.purchaseOrderId) {
      qb.andWhere('inv.purchaseOrderId = :purchaseOrderId', {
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
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('inv.createdAt <= :to', { to });
    }

    qb.orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const invoiceIds = rows.map((row) => row.id);
    const allPayments =
      invoiceIds.length === 0
        ? []
        : await this.purchasePayments.find({
            where: { tenantId, purchaseInvoiceId: In(invoiceIds) },
            order: { paidAt: 'ASC' },
          });
    const paymentsByInvoiceId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByInvoiceId.get(payment.purchaseInvoiceId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByInvoiceId.set(payment.purchaseInvoiceId, [payment]);
      }
    }
    const allLines =
      invoiceIds.length === 0
        ? []
        : await this.purchaseInvoiceLines.find({
            where: { tenantId, purchaseInvoiceId: In(invoiceIds) },
            order: { createdAt: 'ASC' },
          });
    const linesByInvoiceId = new Map<string, PurchaseInvoiceLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesByInvoiceId.get(line.purchaseInvoiceId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByInvoiceId.set(line.purchaseInvoiceId, [line]);
      }
    }
    await this.ensureHistoricalIssuedLinesForRows(tenantId, rows, linesByInvoiceId);
    const items = await Promise.all(
      rows.map((row) =>
        this.toPurchaseInvoiceDto(
          row,
          paymentsByInvoiceId.get(row.id) ?? [],
          linesByInvoiceId.get(row.id) ?? [],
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

  async getPurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    const row = await this.purchaseInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.invoice.notFound');
    }
    const lines = await this.purchaseInvoiceLines.find({
      where: { purchaseInvoiceId: row.id, tenantId: row.tenantId },
      order: { createdAt: 'ASC' },
    });
    const ensured = await this.ensureHistoricalIssuedLines(row, lines);
    return this.toPurchaseInvoiceDto(row, undefined, ensured);
  }

  async createPurchaseInvoice(
    tenantId: string,
    input: CreatePurchaseInvoiceRequest,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, {
        id: input.purchaseOrderId,
        tenantId,
      });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      this.assertPurchaseOrderBillable(order);

      const existingOpen = await invoices.findOne({
        where: {
          tenantId,
          purchaseOrderId: order.id,
          status: In([PurchaseInvoiceStatus.DRAFT, PurchaseInvoiceStatus.PENDING_APPROVAL]),
        },
      });
      if (existingOpen) {
        throw new BadRequestException(
          existingOpen.status === PurchaseInvoiceStatus.PENDING_APPROVAL
            ? 'purchase.invoice.pendingAlreadyExists'
            : 'purchase.invoice.draftAlreadyExists',
        );
      }

      const poLines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const alreadyInvoiced = await this.sumConsumedQtyByPoLine(manager, tenantId, order.id);

      await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);

      const fx = await resolveDocFxForTenant(manager, tenantId, input.currency, input.exchangeRate);

      const matchLines = this.resolveBilledLines({
        inputLines: input.lines,
        poLines,
        alreadyInvoiced,
        currency: fx.currency,
        baseCurrency: fx.baseCurrency,
        exchangeRate: fx.exchangeRate,
      });
      if (matchLines.length === 0) {
        throw new BadRequestException('purchase.invoice.noUninvoicedAmountToIssue');
      }

      await this.assertMatchAgainstPo(
        manager,
        tenantId,
        poLines,
        matchLines,
        alreadyInvoiced,
        fx.currency,
        fx.baseCurrency,
        fx.exchangeRate,
      );

      const totalAmount = sumInvoiceLineAmounts(matchLines);
      if (totalAmount <= 0) {
        throw new BadRequestException('purchase.invoice.noUninvoicedAmountToIssue');
      }
      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        input.taxRateId,
        manager,
      );

      const saved = await invoices.save(
        invoices.create({
          tenantId,
          number: nextDocumentNumber('PINV'),
          vendorId: order.vendorId,
          purchaseOrderId: order.id,
          activeSourceKey: order.id,
          status: PurchaseInvoiceStatus.DRAFT,
          totalAmount: String(totalAmount),
          paidAmount: '0',
          taxRateId: tax.taxRateId,
          taxAmount: String(tax.taxAmount),
          netAmount: String(tax.netAmount),
          currency: fx.currency,
          exchangeRate: String(fx.exchangeRate),
          notes: normalizeNotes(input.notes),
          issuedAt: null,
          dueDate: normalizeDueDate(input.dueDate, 'purchase.invoice.invalidDueDate'),
        }),
      );
      const savedLines = await this.replaceInvoiceLines(
        invoiceLines,
        tenantId,
        saved.id,
        matchLines,
      );
      return await this.toPurchaseInvoiceDto(saved, [], savedLines);
    });
  }

  async updatePurchaseInvoice(
    tenantId: string,
    id: string,
    input: UpdatePurchaseInvoiceRequest,
  ): Promise<PurchaseInvoiceDto> {
    if (
      input.notes === undefined &&
      input.taxRateId === undefined &&
      input.currency === undefined &&
      input.exchangeRate === undefined &&
      input.dueDate === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotUpdateStatus',
          args: { status: row.status },
        });
      }
      if (input.notes !== undefined) {
        row.notes = normalizeNotes(input.notes);
      }
      if (input.dueDate !== undefined) {
        row.dueDate = normalizeDueDate(input.dueDate, 'purchase.invoice.invalidDueDate');
      }
      if (input.currency !== undefined || input.exchangeRate !== undefined) {
        const fx = await resolveDocFxForTenant(
          manager,
          tenantId,
          input.currency ?? row.currency,
          input.exchangeRate ?? Number(row.exchangeRate),
        );
        row.currency = fx.currency;
        row.exchangeRate = String(fx.exchangeRate);
      }

      const poLines = await orderLines.find({
        where: { purchaseOrderId: row.purchaseOrderId, tenantId },
      });
      const alreadyInvoiced = await this.sumConsumedQtyByPoLine(
        manager,
        tenantId,
        row.purchaseOrderId,
        row.id,
      );
      const fx = await resolveDocFxForTenant(
        manager,
        tenantId,
        row.currency,
        Number(row.exchangeRate),
      );

      const currencyChanged = input.currency !== undefined || input.exchangeRate !== undefined;
      let matchLines: ApMatchInvoiceLine[];
      if (input.lines !== undefined) {
        matchLines = this.normalizeInputLines(input.lines);
        if (matchLines.length === 0) {
          throw new BadRequestException('purchase.invoice.linesRequired');
        }
      } else {
        const existing = await invoiceLines.find({
          where: { tenantId, purchaseInvoiceId: row.id },
          order: { createdAt: 'ASC' },
        });
        if (existing.length === 0) {
          matchLines = seedApInvoiceLinesFromPo({
            poLines: poLines.map((line) => ({
              id: line.id,
              receivedQuantity: Number(line.receivedQuantity),
              unitPrice: Number(line.unitPrice),
            })),
            alreadyInvoicedByPoLineId: alreadyInvoiced,
            currency: fx.currency,
            baseCurrency: fx.baseCurrency,
            exchangeRate: fx.exchangeRate,
          });
        } else if (currencyChanged) {
          // Keep billed qty; refresh unit prices into the new document currency.
          const poById = new Map(poLines.map((line) => [line.id, line]));
          matchLines = existing.map((line) => {
            const poLine = poById.get(line.purchaseOrderLineId);
            return {
              purchaseOrderLineId: line.purchaseOrderLineId,
              quantity: Number(line.quantity),
              unitPrice: poLine
                ? poUnitPriceToDoc(
                    Number(poLine.unitPrice),
                    fx.currency,
                    fx.baseCurrency,
                    fx.exchangeRate,
                  )
                : Number(line.unitPrice),
            };
          });
        } else {
          matchLines = existing.map((line) => ({
            purchaseOrderLineId: line.purchaseOrderLineId,
            quantity: Number(line.quantity),
            unitPrice: Number(line.unitPrice),
          }));
        }
      }

      await this.assertMatchAgainstPo(
        manager,
        tenantId,
        poLines,
        matchLines,
        alreadyInvoiced,
        fx.currency,
        fx.baseCurrency,
        fx.exchangeRate,
      );

      const totalAmount = sumInvoiceLineAmounts(matchLines);
      if (totalAmount <= 0) {
        throw new BadRequestException('purchase.invoice.noUninvoicedAmountToIssue');
      }
      row.totalAmount = String(totalAmount);
      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        input.taxRateId !== undefined ? input.taxRateId : row.taxRateId,
        manager,
      );
      row.taxRateId = tax.taxRateId;
      row.taxAmount = String(tax.taxAmount);
      row.netAmount = String(tax.netAmount);

      const saved = await invoices.save(row);
      const savedLines = await this.replaceInvoiceLines(
        invoiceLines,
        tenantId,
        saved.id,
        matchLines,
      );
      return await this.toPurchaseInvoiceDto(saved, undefined, savedLines);
    });
  }

  async deletePurchaseInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotDeleteStatus',
          args: { status: row.status },
        });
      }
      await payments.delete({ purchaseInvoiceId: row.id, tenantId });
      await invoiceLines.delete({ purchaseInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issuePurchaseInvoice(_tenantId: string, _id: string): Promise<PurchaseInvoiceDto> {
    throw new BadRequestException('purchase.invoice.mustSubmitForApproval');
  }

  async submitPurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotSubmitStatus',
          args: { status: row.status },
        });
      }

      const order = await findOneForUpdate(manager, orders, {
        id: row.purchaseOrderId,
        tenantId,
      });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      this.assertPurchaseOrderBillable(order);

      const poLines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const alreadyInvoiced = await this.sumConsumedQtyByPoLine(
        manager,
        tenantId,
        order.id,
        row.id,
      );
      const fx = await resolveDocFxForTenant(
        manager,
        tenantId,
        row.currency,
        Number(row.exchangeRate),
      );
      // Pre-three-way-match bills have no line rows. Seed them lazily from the
      // PO so old DRAFT/PENDING_APPROVAL documents remain submittable/approvable.
      const billedRows = await this.ensureInvoiceLines(
        invoiceLines,
        tenantId,
        row.id,
        poLines,
        alreadyInvoiced,
        fx.currency,
        fx.baseCurrency,
        fx.exchangeRate,
      );
      const matchLines = billedRows.map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      }));
      await this.assertMatchAgainstPo(
        manager,
        tenantId,
        poLines,
        matchLines,
        alreadyInvoiced,
        fx.currency,
        fx.baseCurrency,
        fx.exchangeRate,
      );

      const totalAmount = sumInvoiceLineAmounts(matchLines);
      row.totalAmount = String(totalAmount);
      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        row.taxRateId,
        manager,
      );
      row.taxRateId = tax.taxRateId;
      row.taxAmount = String(tax.taxAmount);
      row.netAmount = String(tax.netAmount);
      row.status = PurchaseInvoiceStatus.PENDING_APPROVAL;
      const saved = await invoices.save(row);
      const totalBase = moneyProduct(totalAmount, fx.exchangeRate);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.PURCHASE_INVOICE,
          documentId: saved.id,
          documentAmount: totalBase,
        },
        manager,
      );
      return await this.toPurchaseInvoiceDto(saved, undefined, billedRows);
    });
  }

  async applyApprovedPurchaseInvoice(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const invoices = manager.getRepository(PurchaseInvoiceEntity);
    const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
    const orders = manager.getRepository(PurchaseOrderEntity);
    const orderLines = manager.getRepository(PurchaseOrderLineEntity);

    const row = await findOneForUpdate(manager, invoices, { id, tenantId });
    if (!row) {
      throw new NotFoundException('purchase.invoice.notFound');
    }
    if (row.status !== PurchaseInvoiceStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.invoice.cannotIssueStatus',
        args: { status: row.status },
      });
    }

    const order = await findOneForUpdate(manager, orders, {
      id: row.purchaseOrderId,
      tenantId,
    });
    if (!order) {
      throw new NotFoundException('purchase.order.notFound');
    }
    this.assertPurchaseOrderBillable(order);

    const poLines = await orderLines.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    const alreadyInvoiced = await this.sumConsumedQtyByPoLine(manager, tenantId, order.id, row.id);
    const fx = await resolveDocFxForTenant(
      manager,
      tenantId,
      row.currency,
      Number(row.exchangeRate),
    );
    const billedRows = await this.ensureInvoiceLines(
      invoiceLines,
      tenantId,
      row.id,
      poLines,
      alreadyInvoiced,
      fx.currency,
      fx.baseCurrency,
      fx.exchangeRate,
    );
    const matchLines = billedRows.map((line) => ({
      purchaseOrderLineId: line.purchaseOrderLineId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    await this.assertMatchAgainstPo(
      manager,
      tenantId,
      poLines,
      matchLines,
      alreadyInvoiced,
      fx.currency,
      fx.baseCurrency,
      fx.exchangeRate,
    );

    const totalAmount = sumInvoiceLineAmounts(matchLines);
    row.totalAmount = String(totalAmount);
    const tax = await this.glService.resolveTaxSplit(tenantId, totalAmount, row.taxRateId, manager);
    row.taxRateId = tax.taxRateId;
    row.taxAmount = String(tax.taxAmount);
    row.netAmount = String(tax.netAmount);
    row.status = PurchaseInvoiceStatus.ISSUED;
    await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);
    row.activeSourceKey = order.id;
    row.issuedAt = new Date();
    if (!row.dueDate?.trim()) {
      const vendor = await manager.getRepository(VendorEntity).findOne({
        where: { id: row.vendorId, tenantId },
      });
      row.dueDate = resolveDueDateFromTerms(toIsoDateOnly(row.issuedAt), vendor?.paymentTermsDays);
    }
    const saved = await invoices.save(row);
    await this.glService.postPurchaseInvoiceIssue(
      tenantId,
      {
        id: saved.id,
        number: saved.number,
        totalAmount: Number(saved.totalAmount),
        netAmount: Number(saved.netAmount),
        taxAmount: Number(saved.taxAmount),
        exchangeRate: Number(saved.exchangeRate ?? 1),
        entryDate: toIsoDateOnly(saved.issuedAt ?? new Date()),
      },
      manager,
    );
  }

  async revertPurchaseInvoiceApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const invoices = manager.getRepository(PurchaseInvoiceEntity);
    const row = await findOneForUpdate(manager, invoices, { id, tenantId });
    if (!row) {
      throw new NotFoundException('purchase.invoice.notFound');
    }
    if (row.status !== PurchaseInvoiceStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.invoice.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = PurchaseInvoiceStatus.DRAFT;
    await invoices.save(row);
  }

  async voidPurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.ISSUED) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotVoidStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('purchase.invoice.cannotVoidWithPayments');
      }
      await this.glService.reverseJournalForDocument(tenantId, 'purchase_invoice', row.id, manager);
      row.status = PurchaseInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return await this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async cancelPurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (
        row.status !== PurchaseInvoiceStatus.DRAFT &&
        row.status !== PurchaseInvoiceStatus.PENDING_APPROVAL &&
        row.status !== PurchaseInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotCancelStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('purchase.invoice.cannotCancelWithPayments');
      }
      if (row.status === PurchaseInvoiceStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.PURCHASE_INVOICE,
          row.id,
          manager,
        );
      }
      await this.glService.assertCancelAllowed(tenantId, 'purchase_invoice', row.id, manager);
      row.status = PurchaseInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return await this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async recordPurchasePayment(
    tenantId: string,
    id: string,
    input: RecordPurchasePaymentRequest,
  ): Promise<PurchaseInvoiceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('purchase.invoice.paymentAmountMustBePositive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (
        row.status !== PurchaseInvoiceStatus.ISSUED &&
        row.status !== PurchaseInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotRecordPaymentStatus',
          args: { status: row.status },
        });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({
          message: 'purchase.invoice.paymentExceedsOpenBalance',
          args: { amount, openBalance: round4(total - paid) },
        });
      }

      const bank = await resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
        'purchase.invoice.payBankBaseCurrencyOnly',
      );

      const payment = await payments.save(
        payments.create({
          tenantId,
          purchaseInvoiceId: row.id,
          amount: String(amount),
          currency: row.currency ?? 'CNY',
          exchangeRate: String(row.exchangeRate ?? 1),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
          bankAccountId: bank?.id ?? null,
        }),
      );

      row.paidAmount = String(nextPaid);
      applyIssuedDocPaidStatus(row, {
        paid: PurchaseInvoiceStatus.PAID,
        partiallyPaid: PurchaseInvoiceStatus.PARTIALLY_PAID,
        issued: PurchaseInvoiceStatus.ISSUED,
      });
      const saved = await invoices.save(row);
      await this.glService.postApPayment(
        tenantId,
        {
          id: payment.id,
          amount: Number(payment.amount),
          invoiceNumber: saved.number,
          exchangeRate: Number(payment.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
          creditAccountId: bank?.glAccountId,
        },
        manager,
      );
      const paymentRows = await payments.find({
        where: { purchaseInvoiceId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return await this.toPurchaseInvoiceDto(saved, paymentRows);
    });
  }

  async reversePurchasePayment(
    tenantId: string,
    invoiceId: string,
    paymentId: string,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id: invoiceId, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (
        row.status !== PurchaseInvoiceStatus.ISSUED &&
        row.status !== PurchaseInvoiceStatus.PARTIALLY_PAID &&
        row.status !== PurchaseInvoiceStatus.PAID
      ) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotRecordPaymentStatus',
          args: { status: row.status },
        });
      }

      const payment = await findOneForUpdate(manager, payments, {
        id: paymentId,
        purchaseInvoiceId: row.id,
        tenantId,
        reversedAt: IsNull(),
      });
      if (!payment) {
        throw new NotFoundException('finance.payment.notFound');
      }

      const amount = round4(Number(payment.amount));
      const paid = round4(Number(row.paidAmount));
      if (amount > paid + 1e-9) {
        throw new BadRequestException('finance.payment.inconsistent');
      }

      row.paidAmount = String(round4(paid - amount));
      applyIssuedDocPaidStatus(row, {
        paid: PurchaseInvoiceStatus.PAID,
        partiallyPaid: PurchaseInvoiceStatus.PARTIALLY_PAID,
        issued: PurchaseInvoiceStatus.ISSUED,
      });
      const saved = await invoices.save(row);

      payment.reversedAt = new Date();
      await payments.save(payment);
      await this.glService.reverseJournalForDocument(
        tenantId,
        'purchase_payment',
        payment.id,
        manager,
      );

      const paymentRows = await payments.find({
        where: { purchaseInvoiceId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return await this.toPurchaseInvoiceDto(saved, paymentRows);
    });
  }

  private assertPurchaseOrderBillable(order: PurchaseOrderEntity): void {
    if (
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
      order.status !== PurchaseOrderStatus.RECEIVED
    ) {
      throw new BadRequestException({
        message: 'purchase.invoice.orderMustBeReceived',
        args: { status: order.status },
      });
    }
  }

  private resolveBilledLines(input: {
    inputLines?: PurchaseInvoiceLineInput[];
    poLines: PurchaseOrderLineEntity[];
    alreadyInvoiced: Map<string, number>;
    currency: string;
    baseCurrency: string;
    exchangeRate: number;
  }): ApMatchInvoiceLine[] {
    if (input.inputLines !== undefined) {
      return this.normalizeInputLines(input.inputLines);
    }
    return seedApInvoiceLinesFromPo({
      poLines: input.poLines.map((line) => ({
        id: line.id,
        receivedQuantity: Number(line.receivedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
      alreadyInvoicedByPoLineId: input.alreadyInvoiced,
      currency: input.currency,
      baseCurrency: input.baseCurrency,
      exchangeRate: input.exchangeRate,
    });
  }

  private normalizeInputLines(lines: PurchaseInvoiceLineInput[]): ApMatchInvoiceLine[] {
    if (!Array.isArray(lines)) {
      throw new BadRequestException('purchase.invoice.linesRequired');
    }
    return lines.map((line, index) => {
      const purchaseOrderLineId = String(line?.purchaseOrderLineId ?? '').trim();
      if (!purchaseOrderLineId) {
        throw new BadRequestException({
          message: 'common.fieldRequired',
          args: { field: `lines[${index}].purchaseOrderLineId` },
        });
      }
      return {
        purchaseOrderLineId,
        quantity: round4(Number(line.quantity)),
        unitPrice: round4(Number(line.unitPrice)),
      };
    });
  }

  private async assertMatchAgainstPo(
    manager: EntityManager,
    tenantId: string,
    poLines: PurchaseOrderLineEntity[],
    matchLines: ApMatchInvoiceLine[],
    alreadyInvoiced: Map<string, number>,
    currency: string,
    baseCurrency: string,
    exchangeRate: number,
  ): Promise<void> {
    const tenant = await manager.getRepository(TenantEntity).findOne({
      where: { id: tenantId },
    });
    const qtyTolerancePct = Number(tenant?.apMatchQtyTolerancePct ?? 0);
    const priceTolerancePct = Number(tenant?.apMatchPriceTolerancePct ?? 2);
    const matchPoLines: ApMatchPoLine[] = poLines.map((line) => ({
      purchaseOrderLineId: line.id,
      receivedQuantity: Number(line.receivedQuantity),
      unitPriceDoc: poUnitPriceToDoc(Number(line.unitPrice), currency, baseCurrency, exchangeRate),
    }));
    assertApThreeWayMatch(matchLines, matchPoLines, alreadyInvoiced, {
      qtyTolerancePct,
      priceTolerancePct,
    });
  }

  private async sumConsumedQtyByPoLine(
    manager: EntityManager,
    tenantId: string,
    purchaseOrderId: string,
    excludeInvoiceId?: string,
  ): Promise<Map<string, number>> {
    const invoices = await manager.getRepository(PurchaseInvoiceEntity).find({
      where: {
        tenantId,
        purchaseOrderId,
        status: In(this.consumingInvoiceStatuses),
        ...(excludeInvoiceId ? { id: Not(excludeInvoiceId) } : {}),
      },
      select: ['id'],
    });
    const map = new Map<string, number>();
    if (invoices.length === 0) return map;
    const lines = await manager.getRepository(PurchaseInvoiceLineEntity).find({
      where: {
        tenantId,
        purchaseInvoiceId: In(invoices.map((row) => row.id)),
      },
    });
    for (const line of lines) {
      const prev = map.get(line.purchaseOrderLineId) ?? 0;
      map.set(line.purchaseOrderLineId, round4(prev + Number(line.quantity)));
    }
    return map;
  }

  private isIssuedFamilyStatus(status: PurchaseInvoiceStatus): boolean {
    return ISSUED_FAMILY_STATUSES.includes(status);
  }

  /**
   * Persist reconstructed lines for lineless issued-family bills (pre-173438).
   * Failure leaves lines empty and does not throw (read paths stay available).
   */
  private async ensureHistoricalIssuedLines(
    invoice: PurchaseInvoiceEntity,
    existingLines: PurchaseInvoiceLineEntity[],
  ): Promise<PurchaseInvoiceLineEntity[]> {
    if (!this.isIssuedFamilyStatus(invoice.status) || existingLines.length > 0) {
      return existingLines;
    }
    try {
      await this.backfillOlderLinelessIssuedOnPo(invoice);
      return await this.dataSource.transaction(async (manager) => {
        const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
        const current = await invoiceLines.find({
          where: { tenantId: invoice.tenantId, purchaseInvoiceId: invoice.id },
          order: { createdAt: 'ASC' },
        });
        if (current.length > 0) return current;

        const rebuilt = await this.reconstructAndPersistIssuedLines(manager, invoice);
        return rebuilt;
      });
    } catch (error) {
      // Keep empty lines; avoid 500 on get/list for unrecoverable history.
      this.logger.warn(
        `Historical issued AP line backfill failed for ${invoice.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return existingLines;
    }
  }

  /**
   * Smoke-only: hard-delete lines on an issued-family bill so lazy backfill
   * can be exercised. Requires non-production NODE_ENV and `SILKY_SMOKE_HOOKS=1`.
   */
  async smokeClearIssuedInvoiceLines(
    tenantId: string,
    id: string,
  ): Promise<{ cleared: number }> {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.SILKY_SMOKE_HOOKS !== '1'
    ) {
      throw new NotFoundException('purchase.invoice.notFound');
    }
    const row = await this.purchaseInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.invoice.notFound');
    }
    if (!this.isIssuedFamilyStatus(row.status)) {
      throw new BadRequestException({
        message: 'purchase.invoice.cannotUpdateStatus',
        args: { status: row.status },
      });
    }
    const result = await this.purchaseInvoiceLines.delete({
      tenantId,
      purchaseInvoiceId: id,
    });
    return { cleared: result.affected ?? 0 };
  }

  /** List path: backfill empty issued-family rows chronologically per PO. */
  private async ensureHistoricalIssuedLinesForRows(
    tenantId: string,
    rows: PurchaseInvoiceEntity[],
    linesByInvoiceId: Map<string, PurchaseInvoiceLineEntity[]>,
  ): Promise<void> {
    const needing = rows.filter(
      (row) =>
        this.isIssuedFamilyStatus(row.status) &&
        (linesByInvoiceId.get(row.id)?.length ?? 0) === 0,
    );
    if (needing.length === 0) return;

    needing.sort((a, b) => {
      const byPo = a.purchaseOrderId.localeCompare(b.purchaseOrderId);
      if (byPo !== 0) return byPo;
      const byTime = a.createdAt.getTime() - b.createdAt.getTime();
      if (byTime !== 0) return byTime;
      return a.number.localeCompare(b.number);
    });

    for (const invoice of needing) {
      const ensured = await this.ensureHistoricalIssuedLines(
        invoice,
        linesByInvoiceId.get(invoice.id) ?? [],
      );
      linesByInvoiceId.set(invoice.id, ensured);
    }
  }

  /**
   * Ensure older lineless issued bills on the same PO are written first so
   * already-invoiced qty reflects chronological consumption.
   */
  private async backfillOlderLinelessIssuedOnPo(
    invoice: PurchaseInvoiceEntity,
  ): Promise<void> {
    const siblings = await this.purchaseInvoices.find({
      where: {
        tenantId: invoice.tenantId,
        purchaseOrderId: invoice.purchaseOrderId,
        status: In(ISSUED_FAMILY_STATUSES),
      },
      order: { createdAt: 'ASC', number: 'ASC' },
    });
    for (const sibling of siblings) {
      if (sibling.id === invoice.id) break;
      const lines = await this.purchaseInvoiceLines.find({
        where: { tenantId: sibling.tenantId, purchaseInvoiceId: sibling.id },
      });
      if (lines.length > 0) continue;
      try {
        await this.dataSource.transaction(async (manager) => {
          const invoiceLines = manager.getRepository(PurchaseInvoiceLineEntity);
          const current = await invoiceLines.find({
            where: { tenantId: sibling.tenantId, purchaseInvoiceId: sibling.id },
          });
          if (current.length > 0) return;
          await this.reconstructAndPersistIssuedLines(manager, sibling);
        });
      } catch {
        // Leave sibling empty; continue with the target invoice.
      }
    }
  }

  private async reconstructAndPersistIssuedLines(
    manager: EntityManager,
    invoice: PurchaseInvoiceEntity,
  ): Promise<PurchaseInvoiceLineEntity[]> {
    const orderLines = await manager.getRepository(PurchaseOrderLineEntity).find({
      where: { tenantId: invoice.tenantId, purchaseOrderId: invoice.purchaseOrderId },
      order: { createdAt: 'ASC' },
    });
    const alreadyInvoiced = await this.sumConsumedQtyByPoLine(
      manager,
      invoice.tenantId,
      invoice.purchaseOrderId,
      invoice.id,
    );
    const tenant = await manager.getRepository(TenantEntity).findOne({
      where: { id: invoice.tenantId },
    });
    const baseCurrency = tenant?.baseCurrency?.trim().toUpperCase() || 'CNY';
    const currency = (invoice.currency ?? 'CNY').trim().toUpperCase() || 'CNY';
    const exchangeRate = Number(invoice.exchangeRate ?? 1);

    const matchLines = reconstructIssuedApInvoiceLines({
      poLines: orderLines.map((line) => ({
        id: line.id,
        receivedQuantity: Number(line.receivedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
      alreadyInvoicedByPoLineId: alreadyInvoiced,
      headerTotalAmount: Number(invoice.totalAmount),
      currency,
      baseCurrency,
      exchangeRate,
    });
    if (matchLines.length === 0) {
      return [];
    }
    return this.replaceInvoiceLines(
      manager.getRepository(PurchaseInvoiceLineEntity),
      invoice.tenantId,
      invoice.id,
      matchLines,
    );
  }

  private async replaceInvoiceLines(
    invoiceLines: Repository<PurchaseInvoiceLineEntity>,
    tenantId: string,
    purchaseInvoiceId: string,
    matchLines: ApMatchInvoiceLine[],
  ): Promise<PurchaseInvoiceLineEntity[]> {
    await invoiceLines.delete({ tenantId, purchaseInvoiceId });
    return invoiceLines.save(
      matchLines.map((line) =>
        invoiceLines.create({
          tenantId,
          purchaseInvoiceId,
          purchaseOrderLineId: line.purchaseOrderLineId,
          quantity: String(round4(line.quantity)),
          unitPrice: String(round4(line.unitPrice)),
          amount: String(
            line.amount != null && Number.isFinite(Number(line.amount))
              ? round4(Number(line.amount))
              : moneyProduct(Number(line.quantity), Number(line.unitPrice)),
          ),
        }),
      ),
    );
  }

  private async ensureInvoiceLines(
    invoiceLines: Repository<PurchaseInvoiceLineEntity>,
    tenantId: string,
    purchaseInvoiceId: string,
    poLines: PurchaseOrderLineEntity[],
    alreadyInvoiced: Map<string, number>,
    currency: string,
    baseCurrency: string,
    exchangeRate: number,
  ): Promise<PurchaseInvoiceLineEntity[]> {
    const existing = await invoiceLines.find({
      where: { tenantId, purchaseInvoiceId },
      order: { createdAt: 'ASC' },
    });
    const resolved = resolveLegacyInvoiceLines({
      existingLines: existing.map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      })),
      poLines: poLines.map((line) => ({
        id: line.id,
        receivedQuantity: Number(line.receivedQuantity),
        unitPrice: Number(line.unitPrice),
      })),
      alreadyInvoicedByPoLineId: alreadyInvoiced,
      currency,
      baseCurrency,
      exchangeRate,
    });
    if (existing.length > 0) return existing;
    if (resolved.length === 0) {
      throw new BadRequestException('purchase.invoice.noUninvoicedAmountToIssue');
    }
    return this.replaceInvoiceLines(invoiceLines, tenantId, purchaseInvoiceId, resolved);
  }

  private async releaseOrderInvoiceSourceKey(
    manager: EntityManager,
    tenantId: string,
    purchaseOrderId: string,
  ): Promise<void> {
    await manager.getRepository(PurchaseInvoiceEntity).update(
      {
        tenantId,
        purchaseOrderId,
        status: Not(PurchaseInvoiceStatus.CANCELLED),
        activeSourceKey: Not(IsNull()),
      },
      { activeSourceKey: null },
    );
  }

  private async toPurchaseInvoiceDto(
    row: PurchaseInvoiceEntity,
    payments?: PurchasePaymentEntity[],
    lines?: PurchaseInvoiceLineEntity[],
  ): Promise<PurchaseInvoiceDto> {
    const resolvedPayments =
      payments ??
      (await this.purchasePayments.find({
        where: { purchaseInvoiceId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    const resolvedLines =
      lines ??
      (await this.purchaseInvoiceLines.find({
        where: { purchaseInvoiceId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      purchaseOrderId: row.purchaseOrderId,
      status: row.status,
      totalAmount: round4(Number(row.totalAmount)),
      paidAmount: round4(Number(row.paidAmount)),
      taxRateId: row.taxRateId ?? null,
      taxAmount: round4(Number(row.taxAmount ?? 0)),
      netAmount: round4(Number(row.netAmount ?? row.totalAmount)),
      currency: row.currency ?? 'CNY',
      exchangeRate: round4(Number(row.exchangeRate ?? 1)),
      notes: row.notes ?? null,
      issuedAt: row.issuedAt?.toISOString() ?? null,
      dueDate: row.dueDate ?? null,
      lines: resolvedLines.map((line) => this.toPurchaseInvoiceLineDto(line)),
      payments: resolvedPayments.map((payment) => this.toPurchasePaymentDto(payment)),
    };
  }

  private toPurchaseInvoiceLineDto(row: PurchaseInvoiceLineEntity): PurchaseInvoiceLineDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      purchaseInvoiceId: row.purchaseInvoiceId,
      purchaseOrderLineId: row.purchaseOrderLineId,
      quantity: round4(Number(row.quantity)),
      unitPrice: round4(Number(row.unitPrice)),
      amount: round4(Number(row.amount)),
    };
  }

  private toPurchasePaymentDto(row: PurchasePaymentEntity): PurchasePaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      purchaseInvoiceId: row.purchaseInvoiceId,
      amount: round4(Number(row.amount)),
      currency: row.currency ?? 'CNY',
      exchangeRate: round4(Number(row.exchangeRate ?? 1)),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
      bankAccountId: row.bankAccountId ?? null,
      reversedAt: row.reversedAt?.toISOString() ?? null,
    };
  }
}
