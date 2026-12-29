import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  PurchaseReturnStatus,
} from '@silky/common';
import type {
  ApplyPurchaseDebitNoteRequest,
  CreatePurchaseDebitNoteRequest,
  ListPurchaseDebitNotesQuery,
  PageMeta,
  PurchaseDebitNoteApplicationDto,
  PurchaseDebitNoteDto,
  PurchaseDebitNotePaymentDto,
  RecordPurchaseDebitNotePaymentRequest,
  UpdatePurchaseDebitNoteRequest,
} from '@silky/contracts';
import {
  PurchaseDebitNoteApplicationEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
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
export class ApDebitNoteService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
    @InjectRepository(PurchaseDebitNoteApplicationEntity)
    private readonly purchaseDebitNoteApplications: Repository<PurchaseDebitNoteApplicationEntity>,
  ) {}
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
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('dn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('dn.createdAt <= :to', { to });
    }

    qb.orderBy('dn.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const noteIds = rows.map((row) => row.id);
    const [allPayments, allApplications] =
      noteIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.purchaseDebitNotePayments.find({
              where: { tenantId, purchaseDebitNoteId: In(noteIds) },
              order: { paidAt: 'ASC' },
            }),
            this.purchaseDebitNoteApplications.find({
              where: { tenantId, purchaseDebitNoteId: In(noteIds) },
              order: { appliedAt: 'ASC' },
            }),
          ]);
    const paymentsByNoteId = new Map<string, typeof allPayments>();
    for (const payment of allPayments) {
      const bucket = paymentsByNoteId.get(payment.purchaseDebitNoteId);
      if (bucket) {
        bucket.push(payment);
      } else {
        paymentsByNoteId.set(payment.purchaseDebitNoteId, [payment]);
      }
    }
    const appsByNoteId = new Map<string, typeof allApplications>();
    for (const app of allApplications) {
      const bucket = appsByNoteId.get(app.purchaseDebitNoteId);
      if (bucket) {
        bucket.push(app);
      } else {
        appsByNoteId.set(app.purchaseDebitNoteId, [app]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toPurchaseDebitNoteDto(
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

  async getPurchaseDebitNote(tenantId: string, id: string): Promise<PurchaseDebitNoteDto> {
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
        throw new BadRequestException('purchase.debitNote.activeAlreadyExists');
      }

      const lines = await returnLines.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      const totalBase = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalBase <= 0) {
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

      const fx = await resolveDocFxForTenant(manager, tenantId, input.currency, input.exchangeRate);
      const totalAmount =
        fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
      if (totalAmount <= 0) {
        throw new BadRequestException('purchase.debitNote.noReturnedAmount');
      }
      const tax = await this.glService.resolveTaxSplit(
        tenantId,
        totalAmount,
        input.taxRateId,
        manager,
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
        const fx = await resolveDocFxForTenant(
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
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotDeleteStatus',
          args: { status: row.status },
        });
      }
      await payments.delete({ purchaseDebitNoteId: row.id, tenantId });
      await notes.remove(row);
    });
  }

  /** Kept for API clarity — issue runs on final approval. */
  async issuePurchaseDebitNote(_tenantId: string, _id: string): Promise<PurchaseDebitNoteDto> {
    throw new BadRequestException('purchase.debitNote.mustSubmitForApproval');
  }

  async submitPurchaseDebitNote(tenantId: string, id: string): Promise<PurchaseDebitNoteDto> {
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
      const totalBase = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalBase <= 0) {
        throw new BadRequestException('purchase.debitNote.noReturnedAmount');
      }
      const fx = await resolveDocFxForTenant(
        manager,
        tenantId,
        row.currency,
        Number(row.exchangeRate),
      );
      const totalAmount =
        fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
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
    const totalBase = this.sumPurchaseReturnReturnedAmount(lines);
    if (totalBase <= 0) {
      throw new BadRequestException('purchase.debitNote.noReturnedAmount');
    }
    const fx = await resolveDocFxForTenant(
      manager,
      tenantId,
      row.currency,
      Number(row.exchangeRate),
    );
    const totalAmount =
      fx.currency === fx.baseCurrency ? totalBase : round4(totalBase / fx.exchangeRate);
    if (totalAmount <= 0) {
      throw new BadRequestException('purchase.debitNote.noReturnedAmount');
    }

    row.totalAmount = String(totalAmount);
    const tax = await this.glService.resolveTaxSplit(tenantId, totalAmount, row.taxRateId, manager);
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

  async cancelPurchaseDebitNote(tenantId: string, id: string): Promise<PurchaseDebitNoteDto> {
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
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotCancelStatus',
          args: { status: row.status },
        });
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
        await this.glService.assertCancelAllowed(tenantId, 'purchase_debit_note', row.id, manager);
      }
      row.status = PurchaseDebitNoteStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toPurchaseDebitNoteDto(await notes.save(row));
    });
  }

  /**
   * Apply open DN balance onto an issued PI (subledger only; issue already posted AP).
   */
  async applyPurchaseDebitNote(
    tenantId: string,
    id: string,
    input: ApplyPurchaseDebitNoteRequest,
  ): Promise<PurchaseDebitNoteDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('purchase.debitNote.applyAmountMustBePositive');
    }
    const purchaseInvoiceId = String(input.purchaseInvoiceId ?? '').trim();
    if (!purchaseInvoiceId) {
      throw new BadRequestException('purchase.debitNote.invoiceRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const apps = manager.getRepository(PurchaseDebitNoteApplicationEntity);
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);

      const note = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!note) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      if (
        note.status !== PurchaseDebitNoteStatus.ISSUED &&
        note.status !== PurchaseDebitNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotApplyStatus',
          args: { status: note.status },
        });
      }

      const invoice = await findOneForUpdate(manager, invoices, {
        id: purchaseInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (invoice.vendorId !== note.vendorId) {
        throw new BadRequestException('purchase.debitNote.invoiceVendorMismatch');
      }
      if (
        invoice.status !== PurchaseInvoiceStatus.ISSUED &&
        invoice.status !== PurchaseInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotRecordPaymentStatus',
          args: { status: invoice.status },
        });
      }
      if ((invoice.currency ?? 'CNY') !== (note.currency ?? 'CNY')) {
        throw new BadRequestException('purchase.debitNote.currencyMismatch');
      }

      const tenant = await manager.getRepository(TenantEntity).findOne({
        where: { id: tenantId },
      });
      const noteOrderId = note.purchaseOrderId?.trim() || null;
      const invoiceOrderId = invoice.purchaseOrderId?.trim() || null;
      if (tenant?.cnDnRequireSameSource) {
        if (!noteOrderId || !invoiceOrderId) {
          throw new BadRequestException('purchase.debitNote.sourceOrderRequired');
        }
        if (noteOrderId !== invoiceOrderId) {
          throw new BadRequestException('purchase.debitNote.sourceOrderMismatch');
        }
      }

      const noteTotal = round4(Number(note.totalAmount));
      const notePaid = round4(Number(note.paidAmount));
      const noteOpen = round4(noteTotal - notePaid);
      if (amount > noteOpen + 1e-9) {
        throw new BadRequestException({
          message: 'purchase.debitNote.applyExceedsOpen',
          args: { amount, openBalance: noteOpen },
        });
      }
      const invTotal = round4(Number(invoice.totalAmount));
      const invPaid = round4(Number(invoice.paidAmount));
      const invOpen = round4(invTotal - invPaid);
      if (amount > invOpen + 1e-9) {
        throw new BadRequestException({
          message: 'purchase.debitNote.applyExceedsInvoiceOpen',
          args: { amount, openBalance: invOpen },
        });
      }

      const appliedAt = new Date();
      const application = await apps.save(
        apps.create({
          tenantId,
          purchaseDebitNoteId: note.id,
          purchaseInvoiceId: invoice.id,
          amount: String(amount),
          appliedAt,
        }),
      );

      note.paidAmount = String(round4(notePaid + amount));
      applyIssuedDocPaidStatus(note, {
        paid: PurchaseDebitNoteStatus.PAID,
        partiallyPaid: PurchaseDebitNoteStatus.PARTIALLY_PAID,
        issued: PurchaseDebitNoteStatus.ISSUED,
      });
      const savedNote = await notes.save(note);

      invoice.paidAmount = String(round4(invPaid + amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: PurchaseInvoiceStatus.PAID,
        partiallyPaid: PurchaseInvoiceStatus.PARTIALLY_PAID,
        issued: PurchaseInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      await this.glService.postPurchaseDebitNoteApply(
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
          where: { purchaseDebitNoteId: savedNote.id, tenantId },
          order: { paidAt: 'ASC' },
        }),
        apps.find({
          where: { purchaseDebitNoteId: savedNote.id, tenantId },
          order: { appliedAt: 'ASC' },
        }),
      ]);
      return this.toPurchaseDebitNoteDto(savedNote, paymentRows, appRows);
    });
  }

  async reversePurchaseDebitNoteApplication(
    tenantId: string,
    noteId: string,
    applicationId: string,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const apps = manager.getRepository(PurchaseDebitNoteApplicationEntity);
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);

      const note = await findOneForUpdate(manager, notes, { id: noteId, tenantId });
      if (!note) {
        throw new NotFoundException('purchase.debitNote.notFound');
      }
      const application = await findOneForUpdate(manager, apps, {
        id: applicationId,
        purchaseDebitNoteId: note.id,
        tenantId,
        reversedAt: IsNull(),
      });
      if (!application) {
        throw new NotFoundException('finance.application.notFound');
      }
      const invoice = await findOneForUpdate(manager, invoices, {
        id: application.purchaseInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (
        invoice.status !== PurchaseInvoiceStatus.ISSUED &&
        invoice.status !== PurchaseInvoiceStatus.PARTIALLY_PAID &&
        invoice.status !== PurchaseInvoiceStatus.PAID
      ) {
        throw new BadRequestException({
          message: 'purchase.invoice.cannotRecordPaymentStatus',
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
        paid: PurchaseDebitNoteStatus.PAID,
        partiallyPaid: PurchaseDebitNoteStatus.PARTIALLY_PAID,
        issued: PurchaseDebitNoteStatus.ISSUED,
      });
      const savedNote = await notes.save(note);

      invoice.paidAmount = String(round4(invoicePaid - amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: PurchaseInvoiceStatus.PAID,
        partiallyPaid: PurchaseInvoiceStatus.PARTIALLY_PAID,
        issued: PurchaseInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      application.reversedAt = new Date();
      await apps.save(application);
      await this.glService.reverseJournalForDocument(
        tenantId,
        'purchase_debit_note_application',
        application.id,
        manager,
      );

      const [paymentRows, appRows] = await Promise.all([
        payments.find({
          where: { purchaseDebitNoteId: savedNote.id, tenantId },
          order: { paidAt: 'ASC' },
        }),
        apps.find({
          where: { purchaseDebitNoteId: savedNote.id, tenantId },
          order: { appliedAt: 'ASC' },
        }),
      ]);
      return this.toPurchaseDebitNoteDto(savedNote, paymentRows, appRows);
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
        throw new BadRequestException({
          message: 'purchase.debitNote.cannotRecordPaymentStatus',
          args: { status: row.status },
        });
      }

      const total = round4(Number(row.totalAmount));
      const paid = round4(Number(row.paidAmount));
      const nextPaid = round4(paid + amount);
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({
          message: 'purchase.debitNote.paymentExceedsOpenBalance',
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
      applyIssuedDocPaidStatus(row, {
        paid: PurchaseDebitNoteStatus.PAID,
        partiallyPaid: PurchaseDebitNoteStatus.PARTIALLY_PAID,
        issued: PurchaseDebitNoteStatus.ISSUED,
      });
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
  private assertPurchaseReturnDebitable(doc: PurchaseReturnEntity): void {
    if (
      doc.status !== PurchaseReturnStatus.PARTIALLY_RETURNED &&
      doc.status !== PurchaseReturnStatus.RETURNED
    ) {
      throw new BadRequestException({
        message: 'purchase.debitNote.returnMustBeReturned',
        args: { status: doc.status },
      });
    }
  }

  private sumPurchaseReturnReturnedAmount(lines: PurchaseReturnLineEntity[]): number {
    return round4(
      lines.reduce(
        (sum, line) =>
          round4(sum + moneyProduct(Number(line.returnedQuantity), Number(line.unitPrice))),
        0,
      ),
    );
  }
  private async toPurchaseDebitNoteDto(
    row: PurchaseDebitNoteEntity,
    payments?: PurchaseDebitNotePaymentEntity[],
    applications?: PurchaseDebitNoteApplicationEntity[],
  ): Promise<PurchaseDebitNoteDto> {
    const resolvedPayments =
      payments ??
      (await this.purchaseDebitNotePayments.find({
        where: { purchaseDebitNoteId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    const resolvedApps =
      applications ??
      (await this.purchaseDebitNoteApplications.find({
        where: { purchaseDebitNoteId: row.id, tenantId: row.tenantId },
        order: { appliedAt: 'ASC' },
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
      payments: resolvedPayments.map((payment) => this.toPurchaseDebitNotePaymentDto(payment)),
      applications: resolvedApps.map((app) => this.toPurchaseDebitNoteApplicationDto(app)),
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

  private toPurchaseDebitNoteApplicationDto(
    row: PurchaseDebitNoteApplicationEntity,
  ): PurchaseDebitNoteApplicationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      purchaseDebitNoteId: row.purchaseDebitNoteId,
      purchaseInvoiceId: row.purchaseInvoiceId,
      amount: round4(Number(row.amount)),
      appliedAt: row.appliedAt.toISOString(),
      reversedAt: row.reversedAt?.toISOString() ?? null,
    };
  }
}
