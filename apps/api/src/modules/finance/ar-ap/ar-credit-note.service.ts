import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  SalesReturnStatus,
} from '@silky/common';
import type {
  ApplySalesCreditNoteRequest,
  CreateSalesCreditNoteRequest,
  ListSalesCreditNotesQuery,
  PageMeta,
  RecordSalesCreditNotePaymentRequest,
  SalesCreditNoteApplicationDto,
  SalesCreditNoteDto,
  SalesCreditNotePaymentDto,
  UpdateSalesCreditNoteRequest,
} from '@silky/contracts';
import {
  SalesCreditNoteApplicationEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
  TenantEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { computeUninvoicedAmount } from '../../../common/invoice-amount.util.js';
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

@Injectable()
export class ArCreditNoteService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(SalesCreditNotePaymentEntity)
    private readonly salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,
    @InjectRepository(SalesCreditNoteApplicationEntity)
    private readonly salesCreditNoteApplications: Repository<SalesCreditNoteApplicationEntity>,
  ) {}

  private readonly issuedInvoiceStatuses = [
    SalesInvoiceStatus.ISSUED,
    SalesInvoiceStatus.PARTIALLY_PAID,
    SalesInvoiceStatus.PAID,
  ];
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
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('cn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('cn.createdAt <= :to', { to });
    }

    qb.orderBy('cn.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const noteIds = rows.map((row) => row.id);
    const [allPayments, allApplications] =
      noteIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.salesCreditNotePayments.find({
              where: { tenantId, salesCreditNoteId: In(noteIds) },
              order: { paidAt: 'ASC' },
            }),
            this.salesCreditNoteApplications.find({
              where: { tenantId, salesCreditNoteId: In(noteIds) },
              order: { appliedAt: 'ASC' },
            }),
          ]);
    const paymentsByNoteId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByNoteId.get(payment.salesCreditNoteId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByNoteId.set(payment.salesCreditNoteId, [payment]);
      }
    }
    const appsByNoteId = new Map<string, typeof allApplications>();
    for (const app of allApplications) {
      const bucket = appsByNoteId.get(app.salesCreditNoteId);
      if (bucket) {
        bucket.push(app);
      } else {
        appsByNoteId.set(app.salesCreditNoteId, [app]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toSalesCreditNoteDto(
          row,
          paymentsByNoteId.get(row.id) ?? [],
          appsByNoteId.get(row.id) ?? [],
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
        throw new BadRequestException('sales.creditNote.activeAlreadyExists');
      }

      const lines = await returnLines.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      const totalBase = this.sumSalesReturnReceivedAmount(lines);
      if (totalBase <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const fx = await resolveDocFxForTenant(manager, tenantId, input.currency, input.exchangeRate);
      const totalAmount =
        fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
      if (totalAmount <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const creditLimit = await this.resolveCreditNoteLimit(manager, tenantId, doc, totalBase);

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
      throw new BadRequestException({
        message: 'sales.creditNote.cannotUpdateStatus',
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
      );
      row.taxRateId = tax.taxRateId;
      row.taxAmount = String(tax.taxAmount);
      row.netAmount = String(tax.netAmount);
    }
    if (input.currency !== undefined || input.exchangeRate !== undefined) {
      const fx = await resolveDocFxForTenant(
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
        throw new BadRequestException({
          message: 'sales.creditNote.cannotDeleteStatus',
          args: { status: row.status },
        });
      }
      await payments.delete({ salesCreditNoteId: row.id, tenantId });
      await notes.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issueSalesCreditNote(_tenantId: string, _id: string): Promise<SalesCreditNoteDto> {
    throw new BadRequestException('sales.creditNote.mustSubmitForApproval');
  }

  async submitSalesCreditNote(tenantId: string, id: string): Promise<SalesCreditNoteDto> {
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

      const fx = await resolveDocFxForTenant(manager, tenantId, row.currency, row.exchangeRate);
      const totalAmount =
        fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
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

    const fx = await resolveDocFxForTenant(manager, tenantId, row.currency, row.exchangeRate);
    const totalAmount =
      fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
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
    const tax = await this.glService.resolveTaxSplit(tenantId, totalAmount, row.taxRateId, manager);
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
        throw new BadRequestException({
          message: 'sales.creditNote.cannotCancelStatus',
          args: { status: row.status },
        });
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
        await this.glService.assertCancelAllowed(tenantId, 'sales_credit_note', row.id, manager);
      }
      row.status = SalesCreditNoteStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toSalesCreditNoteDto(await notes.save(row));
    });
  }

  /**
   * Apply open CN balance onto an issued SI (subledger only; issue already posted AR).
   */
  async applySalesCreditNote(
    tenantId: string,
    id: string,
    input: ApplySalesCreditNoteRequest,
  ): Promise<SalesCreditNoteDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('sales.creditNote.applyAmountMustBePositive');
    }
    const salesInvoiceId = String(input.salesInvoiceId ?? '').trim();
    if (!salesInvoiceId) {
      throw new BadRequestException('sales.creditNote.invoiceRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const apps = manager.getRepository(SalesCreditNoteApplicationEntity);
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);

      const note = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!note) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (
        note.status !== SalesCreditNoteStatus.ISSUED &&
        note.status !== SalesCreditNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'sales.creditNote.cannotApplyStatus',
          args: { status: note.status },
        });
      }

      const invoice = await findOneForUpdate(manager, invoices, {
        id: salesInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (invoice.customerId !== note.customerId) {
        throw new BadRequestException('sales.creditNote.invoiceCustomerMismatch');
      }
      if (
        invoice.status !== SalesInvoiceStatus.ISSUED &&
        invoice.status !== SalesInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'sales.invoice.cannotRecordPaymentStatus',
          args: { status: invoice.status },
        });
      }
      if ((invoice.currency ?? 'CNY') !== (note.currency ?? 'CNY')) {
        throw new BadRequestException('sales.creditNote.currencyMismatch');
      }

      const tenant = await manager.getRepository(TenantEntity).findOne({
        where: { id: tenantId },
      });
      const noteOrderId = note.salesOrderId?.trim() || null;
      const invoiceOrderId = invoice.salesOrderId?.trim() || null;
      if (tenant?.cnDnRequireSameSource) {
        if (!noteOrderId || !invoiceOrderId) {
          throw new BadRequestException('sales.creditNote.sourceOrderRequired');
        }
        if (noteOrderId !== invoiceOrderId) {
          throw new BadRequestException('sales.creditNote.sourceOrderMismatch');
        }
      }

      const noteTotal = round4(Number(note.totalAmount));
      const notePaid = round4(Number(note.paidAmount));
      const noteOpen = round4(noteTotal - notePaid);
      if (amount > noteOpen + 1e-9) {
        throw new BadRequestException({
          message: 'sales.creditNote.applyExceedsOpen',
          args: { amount, openBalance: noteOpen },
        });
      }
      const invTotal = round4(Number(invoice.totalAmount));
      const invPaid = round4(Number(invoice.paidAmount));
      const invOpen = round4(invTotal - invPaid);
      if (amount > invOpen + 1e-9) {
        throw new BadRequestException({
          message: 'sales.creditNote.applyExceedsInvoiceOpen',
          args: { amount, openBalance: invOpen },
        });
      }

      const appliedAt = new Date();
      const application = await apps.save(
        apps.create({
          tenantId,
          salesCreditNoteId: note.id,
          salesInvoiceId: invoice.id,
          amount: String(amount),
          appliedAt,
        }),
      );

      note.paidAmount = String(round4(notePaid + amount));
      applyIssuedDocPaidStatus(note, {
        paid: SalesCreditNoteStatus.PAID,
        partiallyPaid: SalesCreditNoteStatus.PARTIALLY_PAID,
        issued: SalesCreditNoteStatus.ISSUED,
      });
      const savedNote = await notes.save(note);

      invoice.paidAmount = String(round4(invPaid + amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: SalesInvoiceStatus.PAID,
        partiallyPaid: SalesInvoiceStatus.PARTIALLY_PAID,
        issued: SalesInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      await this.glService.postSalesCreditNoteApply(
        tenantId,
        {
          id: application.id,
          noteNumber: note.number,
          invoiceNumber: invoice.number,
          amount,
          noteExchangeRate: Number(note.exchangeRate ?? 1),
          invoiceExchangeRate: Number(invoice.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(appliedAt),
        },
        manager,
      );

      const [paymentRows, appRows] = await Promise.all([
        payments.find({
          where: { salesCreditNoteId: savedNote.id, tenantId },
          order: { paidAt: 'ASC' },
        }),
        apps.find({
          where: { salesCreditNoteId: savedNote.id, tenantId },
          order: { appliedAt: 'ASC' },
        }),
      ]);
      return this.toSalesCreditNoteDto(savedNote, paymentRows, appRows);
    });
  }

  async reverseSalesCreditNoteApplication(
    tenantId: string,
    noteId: string,
    applicationId: string,
  ): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const apps = manager.getRepository(SalesCreditNoteApplicationEntity);
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);

      const note = await findOneForUpdate(manager, notes, { id: noteId, tenantId });
      if (!note) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      const application = await findOneForUpdate(manager, apps, {
        id: applicationId,
        salesCreditNoteId: note.id,
        tenantId,
        reversedAt: IsNull(),
      });
      if (!application) {
        throw new NotFoundException('finance.application.notFound');
      }
      const invoice = await findOneForUpdate(manager, invoices, {
        id: application.salesInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (
        invoice.status !== SalesInvoiceStatus.ISSUED &&
        invoice.status !== SalesInvoiceStatus.PARTIALLY_PAID &&
        invoice.status !== SalesInvoiceStatus.PAID
      ) {
        throw new BadRequestException({
          message: 'sales.invoice.cannotRecordPaymentStatus',
          args: { status: invoice.status },
        });
      }
      const amount = round4(Number(application.amount));
      const notePaid = round4(Number(note.paidAmount));
      const invoicePaid = round4(Number(invoice.paidAmount));
      if (amount > notePaid + 1e-9 || amount > invoicePaid + 1e-9) {
        throw new BadRequestException('finance.application.inconsistent');
      }
      note.paidAmount = String(round4(notePaid - amount));
      applyIssuedDocPaidStatus(note, {
        paid: SalesCreditNoteStatus.PAID,
        partiallyPaid: SalesCreditNoteStatus.PARTIALLY_PAID,
        issued: SalesCreditNoteStatus.ISSUED,
      });
      const savedNote = await notes.save(note);

      invoice.paidAmount = String(round4(invoicePaid - amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: SalesInvoiceStatus.PAID,
        partiallyPaid: SalesInvoiceStatus.PARTIALLY_PAID,
        issued: SalesInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      application.reversedAt = new Date();
      await apps.save(application);
      await this.glService.reverseJournalForDocument(
        tenantId,
        'sales_credit_note_application',
        application.id,
        manager,
      );

      const [paymentRows, appRows] = await Promise.all([
        payments.find({
          where: { salesCreditNoteId: savedNote.id, tenantId },
          order: { paidAt: 'ASC' },
        }),
        apps.find({
          where: { salesCreditNoteId: savedNote.id, tenantId },
          order: { appliedAt: 'ASC' },
        }),
      ]);
      return this.toSalesCreditNoteDto(savedNote, paymentRows, appRows);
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
        throw new BadRequestException({
          message: 'sales.creditNote.paymentExceedsOpenBalance',
          args: { amount, openBalance: round4(total - paid) },
        });
      }

      const bank = await resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
        'sales.invoice.payBankBaseCurrencyOnly',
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
      applyIssuedDocPaidStatus(row, {
        paid: SalesCreditNoteStatus.PAID,
        partiallyPaid: SalesCreditNoteStatus.PARTIALLY_PAID,
        issued: SalesCreditNoteStatus.ISSUED,
      });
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
            sum + moneyProduct(Number(invoice.totalAmount), Number(invoice.exchangeRate ?? 1)),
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
          round4(sum + moneyProduct(Number(note.totalAmount), Number(note.exchangeRate ?? 1))),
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
      throw new BadRequestException({
        message: 'sales.creditNote.returnMustBeReceived',
        args: { status: doc.status },
      });
    }
  }

  private sumSalesReturnReceivedAmount(lines: SalesReturnLineEntity[]): number {
    return round4(
      lines.reduce(
        (sum, line) =>
          round4(sum + moneyProduct(Number(line.receivedQuantity), Number(line.unitPrice))),
        0,
      ),
    );
  }
  private async toSalesCreditNoteDto(
    row: SalesCreditNoteEntity,
    payments?: SalesCreditNotePaymentEntity[],
    applications?: SalesCreditNoteApplicationEntity[],
  ): Promise<SalesCreditNoteDto> {
    const resolvedPayments =
      payments ??
      (await this.salesCreditNotePayments.find({
        where: { salesCreditNoteId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    const resolvedApps =
      applications ??
      (await this.salesCreditNoteApplications.find({
        where: { salesCreditNoteId: row.id, tenantId: row.tenantId },
        order: { appliedAt: 'ASC' },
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
      payments: resolvedPayments.map((payment) => this.toSalesCreditNotePaymentDto(payment)),
      applications: resolvedApps.map((app) => this.toSalesCreditNoteApplicationDto(app)),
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

  private toSalesCreditNoteApplicationDto(
    row: SalesCreditNoteApplicationEntity,
  ): SalesCreditNoteApplicationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      salesCreditNoteId: row.salesCreditNoteId,
      salesInvoiceId: row.salesInvoiceId,
      amount: round4(Number(row.amount)),
      appliedAt: row.appliedAt.toISOString(),
      reversedAt: row.reversedAt?.toISOString() ?? null,
    };
  }
}
