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
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesReturnStatus,
} from '@silky/common';
import type {
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  PageMeta,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  SalesCreditNoteDto,
  SalesCreditNotePaymentDto,
  SalesInvoiceDto,
  SalesPaymentDto,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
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
export class ArDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesPaymentEntity)
    private readonly salesPayments: Repository<SalesPaymentEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(SalesCreditNotePaymentEntity)
    private readonly salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,
  ) {}

  /**
   * Amounts of ISSUED/PARTIALLY_PAID/PAID invoices are already in open AR.
   * Drafts never reserve shipped quantity until they are issued.
   */
  private readonly issuedInvoiceStatuses = [
    SalesInvoiceStatus.ISSUED,
    SalesInvoiceStatus.PARTIALLY_PAID,
    SalesInvoiceStatus.PAID,
  ];

  async listSalesInvoices(
    tenantId: string,
    query: ListSalesInvoicesQuery = {},
  ): Promise<{ items: SalesInvoiceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesInvoices
      .createQueryBuilder('inv')
      .where('inv.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesInvoiceStatus).includes(query.status)) {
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
    if (query.customerId) {
      qb.andWhere('inv.customerId = :customerId', { customerId: query.customerId });
    }
    if (query.salesOrderId) {
      qb.andWhere('inv.salesOrderId = :salesOrderId', {
        salesOrderId: query.salesOrderId,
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
        : await this.salesPayments.find({
            where: { tenantId, salesInvoiceId: In(invoiceIds) },
            order: { paidAt: 'ASC' },
          });
    const paymentsByInvoiceId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByInvoiceId.get(payment.salesInvoiceId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByInvoiceId.set(payment.salesInvoiceId, [payment]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toSalesInvoiceDto(row, paymentsByInvoiceId.get(row.id) ?? []),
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

  async getSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    const row = await this.salesInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.invoice.notFound');
    }
    return this.toSalesInvoiceDto(row);
  }

  async createSalesInvoice(
    tenantId: string,
    input: CreateSalesInvoiceRequest,
  ): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: input.salesOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      this.assertSalesOrderBillable(order);

      // The order row lock above serialises draft creation, so a plain read is
      // enough (and avoids lock-order inversion with issue, which locks the
      // invoice first and then the order).
      // Block DRAFT and PENDING_APPROVAL so release of active_source_key cannot
      // open a second overlapping in-flight invoice for the same shipped qty.
      const existingOpen = await invoices.findOne({
        where: {
          tenantId,
          salesOrderId: order.id,
          status: In([
            SalesInvoiceStatus.DRAFT,
            SalesInvoiceStatus.PENDING_APPROVAL,
          ]),
        },
      });
      if (existingOpen) {
        throw new BadRequestException(
          existingOpen.status === SalesInvoiceStatus.PENDING_APPROVAL
            ? 'sales.invoice.pendingAlreadyExists'
            : 'sales.invoice.draftAlreadyExists',
        );
      }

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const shippedAmount = this.sumSalesShippedAmount(lines);
      const invoicedAmount = await this.sumIssuedSalesInvoiceAmount(
        manager,
        tenantId,
        order.id,
      );
      const totalBase = computeUninvoicedAmount(shippedAmount, invoicedAmount);
      if (totalBase <= 0) {
        throw new BadRequestException(
          'sales.invoice.noUninvoicedAmount',
        );
      }

      // Keep the unique active_source_key index as the one-draft-at-a-time
      // guard. Earlier issued invoices for this order release the key first;
      // their amounts stay in open AR.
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
        throw new BadRequestException('sales.invoice.noUninvoicedAmount');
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
          number: nextDocumentNumber('INV'),
          customerId: order.customerId,
          salesOrderId: order.id,
          activeSourceKey: order.id,
          status: SalesInvoiceStatus.DRAFT,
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
      return this.toSalesInvoiceDto(saved, []);
    });
  }

  async updateSalesInvoice(
    tenantId: string,
    id: string,
    input: UpdateSalesInvoiceRequest,
  ): Promise<SalesInvoiceDto> {
    if (
      input.notes === undefined &&
      input.taxRateId === undefined &&
      input.currency === undefined &&
      input.exchangeRate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException({ message: 'sales.invoice.cannotUpdateStatus', args: { status: row.status } });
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
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async deleteSalesInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException({ message: 'sales.invoice.cannotDeleteStatus', args: { status: row.status } });
      }
      await payments.delete({ salesInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issueSalesInvoice(_tenantId: string, _id: string): Promise<SalesInvoiceDto> {
    throw new BadRequestException('sales.invoice.mustSubmitForApproval');
  }

  async submitSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.invoice.cannotSubmitStatus',
          args: { status: row.status },
        });
      }

      const order = await findOneForUpdate(manager, orders, {
        id: row.salesOrderId,
        tenantId,
      });
      if (!order) {
        throw new NotFoundException('sales.order.notFound');
      }
      this.assertSalesOrderBillable(order);

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const shippedAmount = this.sumSalesShippedAmount(lines);
      const invoicedAmount = await this.sumIssuedSalesInvoiceAmount(
        manager,
        tenantId,
        order.id,
        row.id,
      );
      const totalBase = computeUninvoicedAmount(shippedAmount, invoicedAmount);
      if (totalBase <= 0) {
        throw new BadRequestException(
          'sales.invoice.noUninvoicedAmountToIssue',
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
        throw new BadRequestException('sales.invoice.noUninvoicedAmountToIssue');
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
      row.status = SalesInvoiceStatus.PENDING_APPROVAL;
      const saved = await invoices.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SALES_INVOICE,
          documentId: saved.id,
          documentAmount: totalBase,
        },
        manager,
      );
      return this.toSalesInvoiceDto(saved);
    });
  }

  async applyApprovedSalesInvoice(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const invoices = manager.getRepository(SalesInvoiceEntity);
    const orders = manager.getRepository(SalesOrderEntity);
    const orderLines = manager.getRepository(SalesOrderLineEntity);

    const row = await findOneForUpdate(manager, invoices, { id, tenantId });
    if (!row) {
      throw new NotFoundException('sales.invoice.notFound');
    }
    if (row.status !== SalesInvoiceStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.invoice.cannotIssueStatus',
        args: { status: row.status },
      });
    }

    const order = await findOneForUpdate(manager, orders, {
      id: row.salesOrderId,
      tenantId,
    });
    if (!order) {
      throw new NotFoundException('sales.order.notFound');
    }
    this.assertSalesOrderBillable(order);

    const lines = await orderLines.find({
      where: { salesOrderId: order.id, tenantId },
    });
    const shippedAmount = this.sumSalesShippedAmount(lines);
    const invoicedAmount = await this.sumIssuedSalesInvoiceAmount(
      manager,
      tenantId,
      order.id,
      row.id,
    );
    const totalBase = computeUninvoicedAmount(shippedAmount, invoicedAmount);
    if (totalBase <= 0) {
      throw new BadRequestException('sales.invoice.noUninvoicedAmountToIssue');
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
      throw new BadRequestException('sales.invoice.noUninvoicedAmountToIssue');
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
    row.status = SalesInvoiceStatus.ISSUED;
    await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);
    row.activeSourceKey = order.id;
    row.issuedAt = new Date();
    const saved = await invoices.save(row);
    await this.glService.postSalesInvoiceIssue(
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

  async revertSalesInvoiceApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const invoices = manager.getRepository(SalesInvoiceEntity);
    const row = await findOneForUpdate(manager, invoices, { id, tenantId });
    if (!row) {
      throw new NotFoundException('sales.invoice.notFound');
    }
    if (row.status !== SalesInvoiceStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.invoice.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = SalesInvoiceStatus.DRAFT;
    await invoices.save(row);
  }

  /**
   * Controlled void for an issued (unpaid) invoice: reverse the GL journal and
   * release the order source key so the order can be shipped/unship corrected.
   */
  async voidSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (row.status !== SalesInvoiceStatus.ISSUED) {
        throw new BadRequestException({
          message: 'sales.invoice.cannotVoidStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('sales.invoice.cannotVoidWithPayments');
      }
      await this.glService.reverseJournalForDocument(
        tenantId,
        'sales_invoice',
        row.id,
        manager,
      );
      row.status = SalesInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async cancelSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (
        row.status !== SalesInvoiceStatus.DRAFT &&
        row.status !== SalesInvoiceStatus.PENDING_APPROVAL &&
        row.status !== SalesInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException({
          message: 'sales.invoice.cannotCancelStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('sales.invoice.cannotCancelWithPayments');
      }
      if (row.status === SalesInvoiceStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.SALES_INVOICE,
          row.id,
          manager,
        );
      }
      await this.glService.assertCancelAllowed(
        tenantId,
        'sales_invoice',
        row.id,
        manager,
      );
      row.status = SalesInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async recordSalesPayment(
    tenantId: string,
    id: string,
    input: RecordSalesPaymentRequest,
  ): Promise<SalesInvoiceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('sales.invoice.paymentAmountMustBePositive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (
        row.status !== SalesInvoiceStatus.ISSUED &&
        row.status !== SalesInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({ message: 'sales.invoice.cannotRecordPaymentStatus', args: { status: row.status } });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'sales.invoice.paymentExceedsOpenBalance', args: { amount, openBalance: round4(total - paid) } });
      }

      const bank = await this.resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
      );

      const payment = await payments.save(
        payments.create({
          tenantId,
          salesInvoiceId: row.id,
          amount: String(amount),
          currency: row.currency ?? 'CNY',
          exchangeRate: String(row.exchangeRate ?? 1),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
          bankAccountId: bank?.id ?? null,
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applySalesInvoicePaidStatus(row);
      const saved = await invoices.save(row);
      await this.glService.postArReceipt(
        tenantId,
        {
          id: payment.id,
          amount: Number(payment.amount),
          invoiceNumber: saved.number,
          exchangeRate: Number(payment.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
          debitAccountId: bank?.glAccountId,
        },
        manager,
      );
      // Load via txn manager so response includes the just-saved payment (Postgres).
      const paymentRows = await payments.find({
        where: { salesInvoiceId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return this.toSalesInvoiceDto(saved, paymentRows);
    });
  }

  async listSalesCreditNotes(
    tenantId: string,
    query: ListSalesCreditNotesQuery = {},
  ): Promise<{ items: SalesCreditNoteDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesCreditNotes
      .createQueryBuilder('cn')
      .where('cn.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesCreditNoteStatus).includes(query.status)) {
        throw new BadRequestException({ message: 'finance.journal.invalidStatus', args: { status: query.status } });
      }
      qb.andWhere('cn.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(cn.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.customerId) {
      qb.andWhere('cn.customerId = :customerId', { customerId: query.customerId });
    }
    if (query.salesReturnId) {
      qb.andWhere('cn.salesReturnId = :salesReturnId', {
        salesReturnId: query.salesReturnId,
      });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidFromDatetime', args: { from: query.from } });
      }
      qb.andWhere('cn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidToDatetime', args: { to: query.to } });
      }
      qb.andWhere('cn.createdAt <= :to', { to });
    }

    qb.orderBy('cn.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const noteIds = rows.map((row) => row.id);
    const allPayments =
      noteIds.length === 0
        ? []
        : await this.salesCreditNotePayments.find({
            where: { tenantId, salesCreditNoteId: In(noteIds) },
            order: { paidAt: 'ASC' },
          });
    const paymentsByNoteId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByNoteId.get(payment.salesCreditNoteId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByNoteId.set(payment.salesCreditNoteId, [payment]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toSalesCreditNoteDto(row, paymentsByNoteId.get(row.id) ?? []),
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

  async getSalesCreditNote(tenantId: string, id: string): Promise<SalesCreditNoteDto> {
    const row = await this.salesCreditNotes.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.creditNote.notFound');
    }
    return this.toSalesCreditNoteDto(row);
  }

  async createSalesCreditNote(
    tenantId: string,
    input: CreateSalesCreditNoteRequest,
  ): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const returns = manager.getRepository(SalesReturnEntity);
      const returnLines = manager.getRepository(SalesReturnLineEntity);

      const doc = await findOneForUpdate(manager, returns, {
        id: input.salesReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      this.assertSalesReturnCreditable(doc);

      const existing = await findOneForUpdate(manager, notes, {
        tenantId,
        salesReturnId: doc.id,
        status: Not(SalesCreditNoteStatus.CANCELLED),
      });
      if (existing) {
        throw new BadRequestException(
          'sales.creditNote.activeAlreadyExists',
        );
      }

      const lines = await returnLines.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      const totalBase = this.sumSalesReturnReceivedAmount(lines);
      if (totalBase <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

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
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const creditLimit = await this.resolveCreditNoteLimit(
        manager,
        tenantId,
        doc,
        totalBase,
      );

      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        input.taxRateId,
        manager,
      );

      const saved = await notes.save(
        notes.create({
          tenantId,
          number: nextDocumentNumber('CN'),
          customerId: doc.customerId,
          salesReturnId: doc.id,
          salesOrderId: doc.salesOrderId,
          salesInvoiceId: creditLimit.salesInvoiceId,
          activeSourceKey: doc.id,
          status: SalesCreditNoteStatus.DRAFT,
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
      return this.toSalesCreditNoteDto(saved, []);
    });
  }

  async updateSalesCreditNote(
    tenantId: string,
    id: string,
    input: UpdateSalesCreditNoteRequest,
  ): Promise<SalesCreditNoteDto> {
    if (
      input.notes === undefined &&
      input.taxRateId === undefined &&
      input.currency === undefined &&
      input.exchangeRate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const row = await this.salesCreditNotes.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.creditNote.notFound');
    }
    if (row.status !== SalesCreditNoteStatus.DRAFT) {
      throw new BadRequestException({ message: 'sales.creditNote.cannotUpdateStatus', args: { status: row.status } });
    }
    if (input.notes !== undefined) {
      row.notes = normalizeNotes(input.notes);
    }
    if (input.taxRateId !== undefined) {
      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        Number(row.totalAmount),
        input.taxRateId,
      );
      row.taxRateId = tax.taxRateId;
      row.taxAmount = String(tax.taxAmount);
      row.netAmount = String(tax.netAmount);
    }
    if (input.currency !== undefined || input.exchangeRate !== undefined) {
      const fx = await this.resolveFx(
        this.dataSource.manager,
        tenantId,
        input.currency ?? row.currency,
        input.exchangeRate ?? Number(row.exchangeRate),
      );
      row.currency = fx.currency;
      row.exchangeRate = String(fx.exchangeRate);
    }
    return this.toSalesCreditNoteDto(await this.salesCreditNotes.save(row));
  }

  async deleteSalesCreditNote(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (row.status !== SalesCreditNoteStatus.DRAFT) {
        throw new BadRequestException({ message: 'sales.creditNote.cannotDeleteStatus', args: { status: row.status } });
      }
      await payments.delete({ salesCreditNoteId: row.id, tenantId });
      await notes.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issueSalesCreditNote(
    _tenantId: string,
    _id: string,
  ): Promise<SalesCreditNoteDto> {
    throw new BadRequestException('sales.creditNote.mustSubmitForApproval');
  }

  async submitSalesCreditNote(
    tenantId: string,
    id: string,
  ): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const returns = manager.getRepository(SalesReturnEntity);
      const returnLines = manager.getRepository(SalesReturnLineEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (row.status !== SalesCreditNoteStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.creditNote.cannotSubmitStatus',
          args: { status: row.status },
        });
      }

      const doc = await findOneForUpdate(manager, returns, {
        id: row.salesReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('sales.return.notFound');
      }
      this.assertSalesReturnCreditable(doc);

      const lines = await returnLines.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      const totalBase = this.sumSalesReturnReceivedAmount(lines);
      if (totalBase <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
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
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const creditLimit = await this.resolveCreditNoteLimit(
        manager,
        tenantId,
        doc,
        totalBase,
        row.id,
      );
      row.salesInvoiceId = creditLimit.salesInvoiceId;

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
      row.status = SalesCreditNoteStatus.PENDING_APPROVAL;
      const saved = await notes.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SALES_CREDIT_NOTE,
          documentId: saved.id,
          documentAmount: totalBase,
        },
        manager,
      );
      return this.toSalesCreditNoteDto(saved);
    });
  }

  async applyApprovedSalesCreditNote(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const notes = manager.getRepository(SalesCreditNoteEntity);
    const returns = manager.getRepository(SalesReturnEntity);
    const returnLines = manager.getRepository(SalesReturnLineEntity);

    const row = await findOneForUpdate(manager, notes, { id, tenantId });
    if (!row) {
      throw new NotFoundException('sales.creditNote.notFound');
    }
    if (row.status !== SalesCreditNoteStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.creditNote.cannotIssueStatus',
        args: { status: row.status },
      });
    }

    const doc = await findOneForUpdate(manager, returns, {
      id: row.salesReturnId,
      tenantId,
    });
    if (!doc) {
      throw new NotFoundException('sales.return.notFound');
    }
    this.assertSalesReturnCreditable(doc);

    const lines = await returnLines.find({
      where: { salesReturnId: doc.id, tenantId },
    });
    const totalBase = this.sumSalesReturnReceivedAmount(lines);
    if (totalBase <= 0) {
      throw new BadRequestException('sales.creditNote.noReceivedAmount');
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
      throw new BadRequestException('sales.creditNote.noReceivedAmount');
    }

    const creditLimit = await this.resolveCreditNoteLimit(
      manager,
      tenantId,
      doc,
      totalBase,
      row.id,
    );
    row.salesInvoiceId = creditLimit.salesInvoiceId;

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
    row.status = SalesCreditNoteStatus.ISSUED;
    row.activeSourceKey = doc.id;
    row.issuedAt = new Date();
    const saved = await notes.save(row);
    await this.glService.postSalesCreditNoteIssue(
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

  async revertSalesCreditNoteApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const notes = manager.getRepository(SalesCreditNoteEntity);
    const row = await findOneForUpdate(manager, notes, { id, tenantId });
    if (!row) {
      throw new NotFoundException('sales.creditNote.notFound');
    }
    if (row.status !== SalesCreditNoteStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'sales.creditNote.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = SalesCreditNoteStatus.DRAFT;
    await notes.save(row);
  }

  async cancelSalesCreditNote(tenantId: string, id: string): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (
        row.status !== SalesCreditNoteStatus.DRAFT &&
        row.status !== SalesCreditNoteStatus.PENDING_APPROVAL &&
        row.status !== SalesCreditNoteStatus.ISSUED
      ) {
        throw new BadRequestException({ message: 'sales.creditNote.cannotCancelStatus', args: { status: row.status } });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('sales.creditNote.cannotCancelWithPayments');
      }
      if (row.status === SalesCreditNoteStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.SALES_CREDIT_NOTE,
          row.id,
          manager,
        );
      }
      if (row.status === SalesCreditNoteStatus.ISSUED) {
        await this.glService.assertCancelAllowed(
          tenantId,
          'sales_credit_note',
          row.id,
          manager,
        );
      }
      row.status = SalesCreditNoteStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toSalesCreditNoteDto(await notes.save(row));
    });
  }

  async recordSalesCreditNotePayment(
    tenantId: string,
    id: string,
    input: RecordSalesCreditNotePaymentRequest,
  ): Promise<SalesCreditNoteDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('sales.creditNote.paymentAmountMustBePositive');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (
        row.status !== SalesCreditNoteStatus.ISSUED &&
        row.status !== SalesCreditNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'sales.creditNote.cannotRecordPaymentStatus',
          args: { status: row.status },
        });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'sales.creditNote.paymentExceedsOpenBalance', args: { amount, openBalance: round4(total - paid) } });
      }

      const bank = await this.resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
      );

      const payment = await payments.save(
        payments.create({
          tenantId,
          salesCreditNoteId: row.id,
          amount: String(amount),
          currency: row.currency ?? 'CNY',
          exchangeRate: String(row.exchangeRate ?? 1),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
          bankAccountId: bank?.id ?? null,
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applySalesCreditNotePaidStatus(row);
      const saved = await notes.save(row);
      await this.glService.postCreditNoteRefund(
        tenantId,
        {
          id: payment.id,
          amount: Number(payment.amount),
          noteNumber: saved.number,
          exchangeRate: Number(payment.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
          creditAccountId: bank?.glAccountId,
        },
        manager,
      );
      const paymentRows = await payments.find({
        where: { salesCreditNoteId: saved.id, tenantId },
        order: { paidAt: 'ASC' },
      });
      return this.toSalesCreditNoteDto(saved, paymentRows);
    });
  }

  private assertSalesOrderBillable(order: SalesOrderEntity): void {
    if (
      order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
      order.status !== SalesOrderStatus.SHIPPED
    ) {
      throw new BadRequestException({ message: 'sales.invoice.orderMustBeShipped', args: { status: order.status } });
    }
  }

  private sumSalesShippedAmount(lines: SalesOrderLineEntity[]): number {
    return round4(
      lines.reduce(
        (sum, line) =>
          round4(
            sum +
              moneyProduct(
                Number(line.shippedQuantity),
                Number(line.unitPrice),
              ),
          ),
        0,
      ),
    );
  }

  /**
   * Sum of already-issued invoice totals for an order. Drafts are excluded
   * because only issue consumes shipped quantity.
   */
  private async sumIssuedSalesInvoiceAmount(
    manager: EntityManager,
    tenantId: string,
    salesOrderId: string,
    excludeInvoiceId?: string,
  ): Promise<number> {
    const rows = await manager.getRepository(SalesInvoiceEntity).find({
      where: {
        tenantId,
        salesOrderId,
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

  /**
   * Releases the per-order unique key held by older non-cancelled invoices so
   * a new draft (or a newly issued invoice) can take it. This keeps the DB
   * unique index as a one-draft-at-a-time guard while allowing multiple
   * issued invoices for partial shipments.
   */
  private async releaseOrderInvoiceSourceKey(
    manager: EntityManager,
    tenantId: string,
    salesOrderId: string,
  ): Promise<void> {
    await manager.getRepository(SalesInvoiceEntity).update(
      {
        tenantId,
        salesOrderId,
        status: Not(SalesInvoiceStatus.CANCELLED),
        activeSourceKey: Not(IsNull()),
      },
      { activeSourceKey: null },
    );
  }

  private async resolveCreditNoteLimit(
    manager: EntityManager,
    tenantId: string,
    doc: SalesReturnEntity,
    amount: number,
    excludeNoteId?: string,
  ): Promise<{ salesInvoiceId: string | null }> {
    if (!doc.salesOrderId) {
      return { salesInvoiceId: null };
    }

    const invoices = await manager.getRepository(SalesInvoiceEntity).find({
      where: {
        tenantId,
        salesOrderId: doc.salesOrderId,
        status: In(this.issuedInvoiceStatuses),
      },
      order: { issuedAt: 'DESC', createdAt: 'DESC' },
      select: ['id', 'totalAmount', 'exchangeRate'],
    });
    if (invoices.length === 0) {
      throw new BadRequestException('sales.creditNote.noIssuedInvoice');
    }

    const issuedTotal = round4(
      invoices.reduce(
        (sum, invoice) =>
          round4(
            sum +
              moneyProduct(
                Number(invoice.totalAmount),
                Number(invoice.exchangeRate ?? 1),
              ),
          ),
        0,
      ),
    );
    const existingNotes = await manager.getRepository(SalesCreditNoteEntity).find({
      where: {
        tenantId,
        salesOrderId: doc.salesOrderId,
        status: Not(SalesCreditNoteStatus.CANCELLED),
        ...(excludeNoteId ? { id: Not(excludeNoteId) } : {}),
      },
      select: ['totalAmount', 'exchangeRate'],
    });
    const creditedTotal = round4(
      existingNotes.reduce(
        (sum, note) =>
          round4(
            sum +
              moneyProduct(
                Number(note.totalAmount),
                Number(note.exchangeRate ?? 1),
              ),
          ),
        0,
      ),
    );
    const available = Math.max(0, round4(issuedTotal - creditedTotal));
    if (amount > available + 1e-9) {
      throw new BadRequestException({
        message: 'sales.creditNote.exceedsInvoicedAmount',
        args: { amount, available },
      });
    }

    return { salesInvoiceId: invoices[0].id };
  }

  private assertSalesReturnCreditable(doc: SalesReturnEntity): void {
    if (
      doc.status !== SalesReturnStatus.PARTIALLY_RECEIVED &&
      doc.status !== SalesReturnStatus.RECEIVED
    ) {
      throw new BadRequestException({ message: 'sales.creditNote.returnMustBeReceived', args: { status: doc.status } });
    }
  }

  private sumSalesReturnReceivedAmount(lines: SalesReturnLineEntity[]): number {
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

  private applySalesInvoicePaidStatus(row: SalesInvoiceEntity): void {
    const total = round4(Number(row.totalAmount));
    const paid = round4(Number(row.paidAmount));
    if (paid + 1e-9 >= total) {
      row.status = SalesInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = SalesInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = SalesInvoiceStatus.ISSUED;
    }
  }

  private applySalesCreditNotePaidStatus(row: SalesCreditNoteEntity): void {
    const total = round4(Number(row.totalAmount));
    const paid = round4(Number(row.paidAmount));
    if (paid + 1e-9 >= total) {
      row.status = SalesCreditNoteStatus.PAID;
    } else if (paid > 0) {
      row.status = SalesCreditNoteStatus.PARTIALLY_PAID;
    } else {
      row.status = SalesCreditNoteStatus.ISSUED;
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

  private async toSalesInvoiceDto(
    row: SalesInvoiceEntity,
    payments?: SalesPaymentEntity[],
  ): Promise<SalesInvoiceDto> {
    const resolved =
      payments ??
      (await this.salesPayments.find({
        where: { salesInvoiceId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      salesOrderId: row.salesOrderId,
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
      payments: resolved.map((payment) => this.toSalesPaymentDto(payment)),
    };
  }

  private toSalesPaymentDto(row: SalesPaymentEntity): SalesPaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      salesInvoiceId: row.salesInvoiceId,
      amount: round4(Number(row.amount)),
      currency: row.currency ?? 'CNY',
      exchangeRate: round4(Number(row.exchangeRate ?? 1)),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
      bankAccountId: row.bankAccountId ?? null,
    };
  }

  private async toSalesCreditNoteDto(
    row: SalesCreditNoteEntity,
    payments?: SalesCreditNotePaymentEntity[],
  ): Promise<SalesCreditNoteDto> {
    const resolved =
      payments ??
      (await this.salesCreditNotePayments.find({
        where: { salesCreditNoteId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      salesReturnId: row.salesReturnId,
      salesOrderId: row.salesOrderId ?? null,
      salesInvoiceId: row.salesInvoiceId ?? null,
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
      payments: resolved.map((payment) => this.toSalesCreditNotePaymentDto(payment)),
    };
  }

  private toSalesCreditNotePaymentDto(
    row: SalesCreditNotePaymentEntity,
  ): SalesCreditNotePaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      salesCreditNoteId: row.salesCreditNoteId,
      amount: round4(Number(row.amount)),
      currency: row.currency ?? 'CNY',
      exchangeRate: round4(Number(row.exchangeRate ?? 1)),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
      bankAccountId: row.bankAccountId ?? null,
    };
  }

  /**
   * Resolve optional bank for AR receipts/refunds. Omit/blank → null (GL defaults to 1001).
   * Currency must match tenant base (same rule as AP / payroll payout).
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
        'sales.invoice.payBankBaseCurrencyOnly',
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
