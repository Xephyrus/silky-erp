import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  PurchaseReturnStatus,
} from '@silky/common';
import type {
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseDebitNotePaymentDto,
  PurchaseInvoiceDto,
  PurchasePaymentDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  TenantEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { computeUninvoicedAmount } from '../../common/invoice-amount.util.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { toIsoDateOnly } from './accounting-period.service.js';
import { normalizeNotes } from './finance-notes.util.js';
import { resolveDocFx } from './fx.util.js';
import { moneyProduct, round4 } from './gl-math.util.js';
import { GlService } from './gl.service.js';

@Injectable()
export class ApDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
  ) {}

  private readonly issuedInvoiceStatuses = [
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
        throw new BadRequestException({ message: 'finance.journal.invalidStatus', args: { status: query.status } });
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
        throw new BadRequestException({ message: 'inventory.query.invalidFromDatetime', args: { from: query.from } });
      }
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidToDatetime', args: { to: query.to } });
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
    const items = await Promise.all(
      rows.map((row) =>
        this.toPurchaseInvoiceDto(row, paymentsByInvoiceId.get(row.id) ?? []),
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
    return this.toPurchaseInvoiceDto(row);
  }

  async createPurchaseInvoice(
    tenantId: string,
    input: CreatePurchaseInvoiceRequest,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: input.purchaseOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('purchase.order.notFound');
      }
      this.assertPurchaseOrderBillable(order);

      // Order row lock above serialises draft creation; plain read avoids
      // lock-order inversion with issue (invoice first, then order).
      // Block DRAFT and PENDING_APPROVAL so release of active_source_key cannot
      // open a second overlapping in-flight bill for the same received qty.
      const existingOpen = await invoices.findOne({
        where: {
          tenantId,
          purchaseOrderId: order.id,
          status: In([
            PurchaseInvoiceStatus.DRAFT,
            PurchaseInvoiceStatus.PENDING_APPROVAL,
          ]),
        },
      });
      if (existingOpen) {
        throw new BadRequestException(
          existingOpen.status === PurchaseInvoiceStatus.PENDING_APPROVAL
            ? 'purchase.invoice.pendingAlreadyExists'
            : 'purchase.invoice.draftAlreadyExists',
        );
      }

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const receivedAmount = this.sumPurchaseReceivedAmount(lines);
      const issuedAmount = await this.sumIssuedPurchaseInvoiceAmount(
        manager,
        tenantId,
        order.id,
      );
      const totalBase = computeUninvoicedAmount(receivedAmount, issuedAmount);
      if (totalBase <= 0) {
        throw new BadRequestException(
          'purchase.invoice.noUninvoicedAmountToIssue',
        );
      }

      // Keep unique active_source_key as one-draft-at-a-time guard. Earlier
      // issued invoices for this PO release the key first (AR parity).
      await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);

      const fx = await this.resolveFx(
        manager,
        tenantId,
        input.currency,
        input.exchangeRate,
      );
      const totalAmount =
        fx.currency === fx.baseCurrency
          ? totalBase
          : round4(totalBase / fx.exchangeRate);
      if (totalAmount <= 0) {
        throw new BadRequestException(
          'purchase.invoice.noUninvoicedAmountToIssue',
        );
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
        }),
      );
      return this.toPurchaseInvoiceDto(saved, []);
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
      input.exchangeRate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException({ message: 'purchase.invoice.cannotUpdateStatus', args: { status: row.status } });
      }
      if (input.notes !== undefined) {
        row.notes = normalizeNotes(input.notes);
      }
      if (input.taxRateId !== undefined) {
        const tax = await this.glService.resolveTaxSplit(
          tenantId,
          Number(row.totalAmount),
          input.taxRateId,
          manager,
        );
        row.taxRateId = tax.taxRateId;
        row.taxAmount = String(tax.taxAmount);
        row.netAmount = String(tax.netAmount);
      }
      if (input.currency !== undefined || input.exchangeRate !== undefined) {
        const fx = await this.resolveFx(
          manager,
          tenantId,
          input.currency ?? row.currency,
          input.exchangeRate ?? Number(row.exchangeRate),
        );
        row.currency = fx.currency;
        row.exchangeRate = String(fx.exchangeRate);
      }
      return this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async deletePurchaseInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException({ message: 'purchase.invoice.cannotDeleteStatus', args: { status: row.status } });
      }
      await payments.delete({ purchaseInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issuePurchaseInvoice(
    _tenantId: string,
    _id: string,
  ): Promise<PurchaseInvoiceDto> {
    throw new BadRequestException('purchase.invoice.mustSubmitForApproval');
  }

  async submitPurchaseInvoice(
    tenantId: string,
    id: string,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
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

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const receivedAmount = this.sumPurchaseReceivedAmount(lines);
      const issuedAmount = await this.sumIssuedPurchaseInvoiceAmount(
        manager,
        tenantId,
        order.id,
        row.id,
      );
      const totalBase = computeUninvoicedAmount(receivedAmount, issuedAmount);
      if (totalBase <= 0) {
        throw new BadRequestException(
          'purchase.invoice.noUninvoicedAmountToIssue',
        );
      }

      const fx = await this.resolveFx(
        manager,
        tenantId,
        row.currency,
        row.exchangeRate,
      );
      const totalAmount =
        fx.currency === fx.baseCurrency
          ? totalBase
          : round4(totalBase / fx.exchangeRate);
      if (totalAmount <= 0) {
        throw new BadRequestException(
          'purchase.invoice.noUninvoicedAmountToIssue',
        );
      }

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
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.PURCHASE_INVOICE,
          documentId: saved.id,
          documentAmount: totalBase,
        },
        manager,
      );
      return this.toPurchaseInvoiceDto(saved);
    });
  }

  async applyApprovedPurchaseInvoice(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const invoices = manager.getRepository(PurchaseInvoiceEntity);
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

    const lines = await orderLines.find({
      where: { purchaseOrderId: order.id, tenantId },
    });
    const receivedAmount = this.sumPurchaseReceivedAmount(lines);
    const issuedAmount = await this.sumIssuedPurchaseInvoiceAmount(
      manager,
      tenantId,
      order.id,
      row.id,
    );
    const totalBase = computeUninvoicedAmount(receivedAmount, issuedAmount);
    if (totalBase <= 0) {
      throw new BadRequestException(
        'purchase.invoice.noUninvoicedAmountToIssue',
      );
    }

    const fx = await this.resolveFx(
      manager,
      tenantId,
      row.currency,
      row.exchangeRate,
    );
    const totalAmount =
      fx.currency === fx.baseCurrency
        ? totalBase
        : round4(totalBase / fx.exchangeRate);
    if (totalAmount <= 0) {
      throw new BadRequestException(
        'purchase.invoice.noUninvoicedAmountToIssue',
      );
    }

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
    row.status = PurchaseInvoiceStatus.ISSUED;
    await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);
    row.activeSourceKey = order.id;
    row.issuedAt = new Date();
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

  async voidPurchaseInvoice(
    tenantId: string,
    id: string,
  ): Promise<PurchaseInvoiceDto> {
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
      await this.glService.reverseJournalForDocument(
        tenantId,
        'purchase_invoice',
        row.id,
        manager,
      );
      row.status = PurchaseInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async cancelPurchaseInvoice(
    tenantId: string,
    id: string,
  ): Promise<PurchaseInvoiceDto> {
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
      await this.glService.assertCancelAllowed(
        tenantId,
        'purchase_invoice',
        row.id,
        manager,
      );
      row.status = PurchaseInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toPurchaseInvoiceDto(await invoices.save(row));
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
        throw new BadRequestException({ message: 'purchase.invoice.cannotRecordPaymentStatus', args: { status: row.status } });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'purchase.invoice.paymentExceedsOpenBalance', args: { amount, openBalance: round4(total - paid) } });
      }

      const bank = await this.resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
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
      this.applyPurchaseInvoicePaidStatus(row);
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
      // Load via txn manager so response includes the just-saved payment (Postgres).
      const paymentRows = await payments.find({
        where: { purchaseInvoiceId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return this.toPurchaseInvoiceDto(saved, paymentRows);
    });
  }

  async listPurchaseDebitNotes(
    tenantId: string,
    query: ListPurchaseDebitNotesQuery = {},
  ): Promise<{ items: PurchaseDebitNoteDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseDebitNotes
      .createQueryBuilder('dn')
      .where('dn.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseDebitNoteStatus).includes(query.status)) {
        throw new BadRequestException({ message: 'finance.journal.invalidStatus', args: { status: query.status } });
      }
      qb.andWhere('dn.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(dn.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.vendorId) {
      qb.andWhere('dn.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.purchaseReturnId) {
      qb.andWhere('dn.purchaseReturnId = :purchaseReturnId', {
        purchaseReturnId: query.purchaseReturnId,
      });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidFromDatetime', args: { from: query.from } });
      }
      qb.andWhere('dn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidToDatetime', args: { to: query.to } });
      }
      qb.andWhere('dn.createdAt <= :to', { to });
    }

    qb.orderBy('dn.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const noteIds = rows.map((row) => row.id);
    const allPayments =
      noteIds.length === 0
        ? []
        : await this.purchaseDebitNotePayments.find({
            where: { tenantId, purchaseDebitNoteId: In(noteIds) },
            order: { paidAt: 'ASC' },
          });
    const paymentsByNoteId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByNoteId.get(payment.purchaseDebitNoteId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByNoteId.set(payment.purchaseDebitNoteId, [payment]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toPurchaseDebitNoteDto(row, paymentsByNoteId.get(row.id) ?? []),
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

  async getPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): Promise<PurchaseDebitNoteDto> {
    const row = await this.purchaseDebitNotes.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.debitNote.notFound');
    }
    return this.toPurchaseDebitNoteDto(row);
  }

  async createPurchaseDebitNote(
    tenantId: string,
    input: CreatePurchaseDebitNoteRequest,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const returns = manager.getRepository(PurchaseReturnEntity);
      const returnLines = manager.getRepository(PurchaseReturnLineEntity);
      const invoices = manager.getRepository(PurchaseInvoiceEntity);

      const doc = await findOneForUpdate(manager, returns, {
        id: input.purchaseReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      this.assertPurchaseReturnDebitable(doc);

      const existing = await findOneForUpdate(manager, notes, {
        tenantId,
        purchaseReturnId: doc.id,
        status: Not(PurchaseDebitNoteStatus.CANCELLED),
      });
      if (existing) {
        throw new BadRequestException(
          'purchase.debitNote.activeAlreadyExists',
        );
      }

      const lines = await returnLines.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('purchase.debitNote.noReturnedAmount');
      }

      let purchaseInvoiceId: string | null = null;
      if (doc.purchaseOrderId) {
        const invoice = await invoices.findOne({
          where: {
            tenantId,
            purchaseOrderId: doc.purchaseOrderId,
            status: Not(PurchaseInvoiceStatus.CANCELLED),
          },
        });
        purchaseInvoiceId = invoice?.id ?? null;
      }

      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        input.taxRateId,
        manager,
      );
      const fx = await this.resolveFx(
        manager,
        tenantId,
        input.currency,
        input.exchangeRate,
      );

      const saved = await notes.save(
        notes.create({
          tenantId,
          number: nextDocumentNumber('DN'),
          vendorId: doc.vendorId,
          purchaseReturnId: doc.id,
          purchaseOrderId: doc.purchaseOrderId,
          purchaseInvoiceId,
          activeSourceKey: doc.id,
          status: PurchaseDebitNoteStatus.DRAFT,
          totalAmount: String(totalAmount),
          paidAmount: '0',
          taxRateId: tax.taxRateId,
          taxAmount: String(tax.taxAmount),
          netAmount: String(tax.netAmount),
          currency: fx.currency,
          exchangeRate: String(fx.exchangeRate),
          notes: normalizeNotes(input.notes),
          issuedAt: null,
        }),
      );
      return this.toPurchaseDebitNoteDto(saved, []);
    });
  }

  async updatePurchaseDebitNote(
    tenantId: string,
    id: string,
    input: UpdatePurchaseDebitNoteRequest,
  ): Promise<PurchaseDebitNoteDto> {
    if (
      input.notes === undefined &&
      input.taxRateId === undefined &&
      input.currency === undefined &&
      input.exchangeRate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotUpdateStatus',
          args: { status: row.status },
        });
      }
      if (input.notes !== undefined) {
        row.notes = normalizeNotes(input.notes);
      }
      if (input.taxRateId !== undefined) {
        const tax = await this.glService.resolveTaxSplit(
          tenantId,
          Number(row.totalAmount),
          input.taxRateId,
          manager,
        );
        row.taxRateId = tax.taxRateId;
        row.taxAmount = String(tax.taxAmount);
        row.netAmount = String(tax.netAmount);
      }
      if (input.currency !== undefined || input.exchangeRate !== undefined) {
        const fx = await this.resolveFx(
          manager,
          tenantId,
          input.currency ?? row.currency,
          input.exchangeRate ?? Number(row.exchangeRate),
        );
        row.currency = fx.currency;
        row.exchangeRate = String(fx.exchangeRate);
      }
      return this.toPurchaseDebitNoteDto(await notes.save(row));
    });
  }

  async deletePurchaseDebitNote(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
        throw new BadRequestException({ message: 'purchase.debitNote.cannotDeleteStatus', args: { status: row.status } });
      }
      await payments.delete({ purchaseDebitNoteId: row.id, tenantId });
      await notes.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issuePurchaseDebitNote(
    _tenantId: string,
    _id: string,
  ): Promise<PurchaseDebitNoteDto> {
    throw new BadRequestException('purchase.debitNote.mustSubmitForApproval');
  }

  async submitPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const returns = manager.getRepository(PurchaseReturnEntity);
      const returnLines = manager.getRepository(PurchaseReturnLineEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotSubmitStatus',
          args: { status: row.status },
        });
      }

      const doc = await findOneForUpdate(manager, returns, {
        id: row.purchaseReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('purchase.return.notFound');
      }
      this.assertPurchaseReturnDebitable(doc);

      const lines = await returnLines.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('purchase.debitNote.noReturnedAmount');
      }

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
      row.status = PurchaseDebitNoteStatus.PENDING_APPROVAL;
      const saved = await notes.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.PURCHASE_DEBIT_NOTE,
          documentId: saved.id,
          documentAmount: totalAmount,
        },
        manager,
      );
      return this.toPurchaseDebitNoteDto(saved);
    });
  }

  async applyApprovedPurchaseDebitNote(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const notes = manager.getRepository(PurchaseDebitNoteEntity);
    const returns = manager.getRepository(PurchaseReturnEntity);
    const returnLines = manager.getRepository(PurchaseReturnLineEntity);

    const row = await findOneForUpdate(manager, notes, { id, tenantId });
    if (!row) {
      throw new NotFoundException('purchase.debitNote.notFound');
    }
    if (row.status !== PurchaseDebitNoteStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.debitNote.cannotIssueStatus',
        args: { status: row.status },
      });
    }

    const doc = await findOneForUpdate(manager, returns, {
      id: row.purchaseReturnId,
      tenantId,
    });
    if (!doc) {
      throw new NotFoundException('purchase.return.notFound');
    }
    this.assertPurchaseReturnDebitable(doc);

    const lines = await returnLines.find({
      where: { purchaseReturnId: doc.id, tenantId },
    });
    const totalAmount = this.sumPurchaseReturnReturnedAmount(lines);
    if (totalAmount <= 0) {
      throw new BadRequestException('purchase.debitNote.noReturnedAmount');
    }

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
    row.status = PurchaseDebitNoteStatus.ISSUED;
    row.activeSourceKey = doc.id;
    row.issuedAt = new Date();
    const saved = await notes.save(row);
    await this.glService.postPurchaseDebitNoteIssue(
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

  async revertPurchaseDebitNoteApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const notes = manager.getRepository(PurchaseDebitNoteEntity);
    const row = await findOneForUpdate(manager, notes, { id, tenantId });
    if (!row) {
      throw new NotFoundException('purchase.debitNote.notFound');
    }
    if (row.status !== PurchaseDebitNoteStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'purchase.debitNote.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = PurchaseDebitNoteStatus.DRAFT;
    await notes.save(row);
  }

  async cancelPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (
        row.status !== PurchaseDebitNoteStatus.DRAFT &&
        row.status !== PurchaseDebitNoteStatus.PENDING_APPROVAL &&
        row.status !== PurchaseDebitNoteStatus.ISSUED
      ) {
        throw new BadRequestException({ message: 'purchase.debitNote.cannotCancelStatus', args: { status: row.status } });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('purchase.debitNote.cannotCancelWithPayments');
      }
      if (row.status === PurchaseDebitNoteStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.PURCHASE_DEBIT_NOTE,
          row.id,
          manager,
        );
      }
      if (row.status === PurchaseDebitNoteStatus.ISSUED) {
        await this.glService.assertCancelAllowed(
          tenantId,
          'purchase_debit_note',
          row.id,
          manager,
        );
      }
      row.status = PurchaseDebitNoteStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toPurchaseDebitNoteDto(await notes.save(row));
    });
  }

  async recordPurchaseDebitNotePayment(
    tenantId: string,
    id: string,
    input: RecordPurchaseDebitNotePaymentRequest,
  ): Promise<PurchaseDebitNoteDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('purchase.debitNote.paymentAmountMustBePositive');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (
        row.status !== PurchaseDebitNoteStatus.ISSUED &&
        row.status !== PurchaseDebitNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({ message: 'purchase.debitNote.cannotRecordPaymentStatus', args: { status: row.status } });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'purchase.debitNote.paymentExceedsOpenBalance', args: { amount, openBalance: round4(total - paid) } });
      }

      const bank = await this.resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
      );

      const payment = await payments.save(
        payments.create({
          tenantId,
          purchaseDebitNoteId: row.id,
          amount: String(amount),
          currency: row.currency ?? 'CNY',
          exchangeRate: String(row.exchangeRate ?? 1),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
          bankAccountId: bank?.id ?? null,
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applyPurchaseDebitNotePaidStatus(row);
      const saved = await notes.save(row);
      await this.glService.postDebitNoteSettlement(
        tenantId,
        {
          id: payment.id,
          amount: Number(payment.amount),
          noteNumber: saved.number,
          exchangeRate: Number(payment.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
          debitAccountId: bank?.glAccountId,
        },
        manager,
      );
      const paymentRows = await payments.find({
        where: { purchaseDebitNoteId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return this.toPurchaseDebitNoteDto(saved, paymentRows);
    });
  }

  private assertPurchaseOrderBillable(order: PurchaseOrderEntity): void {
    if (
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
      order.status !== PurchaseOrderStatus.RECEIVED
    ) {
      throw new BadRequestException({ message: 'purchase.invoice.orderMustBeReceived', args: { status: order.status } });
    }
  }

  private sumPurchaseReceivedAmount(lines: PurchaseOrderLineEntity[]): number {
    return round4(
      lines.reduce(
        (sum, line) =>
          round4(
            sum +
              moneyProduct(
                Number(line.receivedQuantity),
                Number(line.unitPrice),
              ),
          ),
        0,
      ),
    );
  }

  private async sumIssuedPurchaseInvoiceAmount(
    manager: EntityManager,
    tenantId: string,
    purchaseOrderId: string,
    excludeInvoiceId?: string,
  ): Promise<number> {
    const rows = await manager.getRepository(PurchaseInvoiceEntity).find({
      where: {
        tenantId,
        purchaseOrderId,
        status: In(this.issuedInvoiceStatuses),
        ...(excludeInvoiceId ? { id: Not(excludeInvoiceId) } : {}),
      },
      select: ['totalAmount', 'exchangeRate'],
    });
    return round4(
      rows.reduce(
        (sum, row) =>
          round4(
            sum +
              moneyProduct(
                Number(row.totalAmount),
                Number(row.exchangeRate ?? 1),
              ),
          ),
        0,
      ),
    );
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

  private assertPurchaseReturnDebitable(doc: PurchaseReturnEntity): void {
    if (
      doc.status !== PurchaseReturnStatus.PARTIALLY_RETURNED &&
      doc.status !== PurchaseReturnStatus.RETURNED
    ) {
      throw new BadRequestException({ message: 'purchase.debitNote.returnMustBeReturned', args: { status: doc.status } });
    }
  }

  private sumPurchaseReturnReturnedAmount(lines: PurchaseReturnLineEntity[]): number {
    return round4(
      lines.reduce(
        (sum, line) =>
          round4(
            sum +
              moneyProduct(
                Number(line.returnedQuantity),
                Number(line.unitPrice),
              ),
          ),
        0,
      ),
    );
  }

  private applyPurchaseInvoicePaidStatus(row: PurchaseInvoiceEntity): void {
    const total = round4(Number(row.totalAmount));
    const paid = round4(Number(row.paidAmount));
    if (paid + 1e-9 >= total) {
      row.status = PurchaseInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = PurchaseInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = PurchaseInvoiceStatus.ISSUED;
    }
  }

  private applyPurchaseDebitNotePaidStatus(row: PurchaseDebitNoteEntity): void {
    const total = round4(Number(row.totalAmount));
    const paid = round4(Number(row.paidAmount));
    if (paid + 1e-9 >= total) {
      row.status = PurchaseDebitNoteStatus.PAID;
    } else if (paid > 0) {
      row.status = PurchaseDebitNoteStatus.PARTIALLY_PAID;
    } else {
      row.status = PurchaseDebitNoteStatus.ISSUED;
    }
  }

  private normalizeNotes(value?: string | null): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > 500) {
      throw new BadRequestException('common.notesMaxLength');
    }
    return trimmed;
  }

  private async toPurchaseInvoiceDto(
    row: PurchaseInvoiceEntity,
    payments?: PurchasePaymentEntity[],
  ): Promise<PurchaseInvoiceDto> {
    const resolved =
      payments ??
      (await this.purchasePayments.find({
        where: { purchaseInvoiceId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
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
      payments: resolved.map((payment) => this.toPurchasePaymentDto(payment)),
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
    };
  }

  private async toPurchaseDebitNoteDto(
    row: PurchaseDebitNoteEntity,
    payments?: PurchaseDebitNotePaymentEntity[],
  ): Promise<PurchaseDebitNoteDto> {
    const resolved =
      payments ??
      (await this.purchaseDebitNotePayments.find({
        where: { purchaseDebitNoteId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      purchaseReturnId: row.purchaseReturnId,
      purchaseOrderId: row.purchaseOrderId ?? null,
      purchaseInvoiceId: row.purchaseInvoiceId ?? null,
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
      payments: resolved.map((payment) => this.toPurchaseDebitNotePaymentDto(payment)),
    };
  }

  private toPurchaseDebitNotePaymentDto(
    row: PurchaseDebitNotePaymentEntity,
  ): PurchaseDebitNotePaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      purchaseDebitNoteId: row.purchaseDebitNoteId,
      amount: round4(Number(row.amount)),
      currency: row.currency ?? 'CNY',
      exchangeRate: round4(Number(row.exchangeRate ?? 1)),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
      bankAccountId: row.bankAccountId ?? null,
    };
  }

  /**
   * Resolve optional bank for AP payments. Omit/blank → null (GL defaults to 1001).
   * Currency must match tenant base (same rule as payroll payout).
   */
  private async resolvePaymentBankAccount(
    manager: EntityManager,
    tenantId: string,
    bankAccountId: string | undefined | null,
  ): Promise<BankAccountEntity | null> {
    const id =
      bankAccountId != null && String(bankAccountId).trim()
        ? String(bankAccountId).trim()
        : '';
    if (!id) return null;

    const bank = await manager.getRepository(BankAccountEntity).findOne({
      where: { id, tenantId },
    });
    if (!bank) {
      throw new NotFoundException('finance.bank.accountNotFound');
    }
    if (!bank.isActive) {
      throw new BadRequestException('finance.bank.accountInactive');
    }
    const tenant = await manager.getRepository(TenantEntity).findOne({
      where: { id: tenantId },
    });
    const baseCurrency = tenant?.baseCurrency || 'CNY';
    if (bank.currency && bank.currency !== baseCurrency) {
      throw new BadRequestException(
        'purchase.invoice.payBankBaseCurrencyOnly',
      );
    }
    return bank;
  }

  private async resolveFx(
    manager: EntityManager,
    tenantId: string,
    currency?: string | null,
    exchangeRate?: number | string | null,
  ): Promise<{ currency: string; exchangeRate: number; baseCurrency: string }> {
    const tenant = await manager.getRepository(TenantEntity).findOne({
      where: { id: tenantId },
    });
    if (!tenant) {
      throw new NotFoundException('org.tenantNotFound');
    }
    const baseCurrency = tenant.baseCurrency || 'CNY';
    try {
      return {
        ...resolveDocFx({
          baseCurrency,
          currency,
          exchangeRate,
        }),
        baseCurrency,
      };
    } catch (err) {
      if (err instanceof Error) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }
}
