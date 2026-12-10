import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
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
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { computeUninvoicedAmount } from '../../common/invoice-amount.util.js';
import { toIsoDateOnly } from './accounting-period.service.js';
import { normalizeNotes } from './finance-notes.util.js';
import { GlService } from './gl.service.js';

@Injectable()
export class ArDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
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
    const items = await Promise.all(rows.map((row) => this.toSalesInvoiceDto(row)));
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
      const existingDraft = await invoices.findOne({
        where: {
          tenantId,
          salesOrderId: order.id,
          status: SalesInvoiceStatus.DRAFT,
        },
      });
      if (existingDraft) {
        throw new BadRequestException(
          'sales.invoice.draftAlreadyExists',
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
      const totalAmount = computeUninvoicedAmount(shippedAmount, invoicedAmount);
      if (totalAmount <= 0) {
        throw new BadRequestException(
          'sales.invoice.noUninvoicedAmount',
        );
      }

      // Keep the unique active_source_key index as the one-draft-at-a-time
      // guard. Earlier issued invoices for this order release the key first;
      // their amounts stay in open AR.
      await this.releaseOrderInvoiceSourceKey(manager, tenantId, order.id);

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
    if (input.notes === undefined && input.taxRateId === undefined) {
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

  async issueSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException({ message: 'sales.invoice.cannotIssueStatus', args: { status: row.status } });
      }

      const order = await findOneForUpdate(manager, orders, { id: row.salesOrderId, tenantId });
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
      const totalAmount = computeUninvoicedAmount(shippedAmount, invoicedAmount);
      if (totalAmount <= 0) {
        throw new BadRequestException(
          'sales.invoice.noUninvoicedAmountToIssue',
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
          entryDate: toIsoDateOnly(saved.issuedAt ?? new Date()),
        },
        manager,
      );
      return this.toSalesInvoiceDto(saved);
    });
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

  async cancelSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (
        row.status !== SalesInvoiceStatus.DRAFT &&
        row.status !== SalesInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException({ message: 'sales.invoice.cannotCancelStatus', args: { status: row.status } });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('sales.invoice.cannotCancelWithPayments');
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
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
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

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'sales.invoice.paymentExceedsOpenBalance', args: { amount: input.amount, openBalance: total - paid } });
      }

      const payment = await payments.save(
        payments.create({
          tenantId,
          salesInvoiceId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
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
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
        },
        manager,
      );
      return this.toSalesInvoiceDto(saved);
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
    const items = await Promise.all(rows.map((row) => this.toSalesCreditNoteDto(row)));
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
      const totalAmount = this.sumSalesReturnReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const creditLimit = await this.resolveCreditNoteLimit(
        manager,
        tenantId,
        doc,
        totalAmount,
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
    if (input.notes === undefined && input.taxRateId === undefined) {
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

  async issueSalesCreditNote(tenantId: string, id: string): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const returns = manager.getRepository(SalesReturnEntity);
      const returnLines = manager.getRepository(SalesReturnLineEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('sales.creditNote.notFound');
      }
      if (row.status !== SalesCreditNoteStatus.DRAFT) {
        throw new BadRequestException({ message: 'sales.creditNote.cannotIssueStatus', args: { status: row.status } });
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
      const totalAmount = this.sumSalesReturnReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('sales.creditNote.noReceivedAmount');
      }

      const creditLimit = await this.resolveCreditNoteLimit(
        manager,
        tenantId,
        doc,
        totalAmount,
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
          entryDate: toIsoDateOnly(saved.issuedAt ?? new Date()),
        },
        manager,
      );
      return this.toSalesCreditNoteDto(saved);
    });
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
        row.status !== SalesCreditNoteStatus.ISSUED
      ) {
        throw new BadRequestException({ message: 'sales.creditNote.cannotCancelStatus', args: { status: row.status } });
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('sales.creditNote.cannotCancelWithPayments');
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
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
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

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException({ message: 'sales.creditNote.paymentExceedsOpenBalance', args: { amount: input.amount, openBalance: total - paid } });
      }

      const payment = await payments.save(
        payments.create({
          tenantId,
          salesCreditNoteId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: normalizeNotes(input.notes),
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
          entryDate: toIsoDateOnly(payment.paidAt ?? new Date()),
        },
        manager,
      );
      return this.toSalesCreditNoteDto(saved);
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
    return lines.reduce(
      (sum, line) => sum + Number(line.shippedQuantity) * Number(line.unitPrice),
      0,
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
      select: ['totalAmount'],
    });
    return rows.reduce((sum, row) => sum + Number(row.totalAmount), 0);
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
      select: ['id', 'totalAmount'],
    });
    if (invoices.length === 0) {
      throw new BadRequestException('sales.creditNote.noIssuedInvoice');
    }

    const issuedTotal = invoices.reduce(
      (sum, invoice) => sum + Number(invoice.totalAmount),
      0,
    );
    const existingNotes = await manager.getRepository(SalesCreditNoteEntity).find({
      where: {
        tenantId,
        salesOrderId: doc.salesOrderId,
        status: Not(SalesCreditNoteStatus.CANCELLED),
        ...(excludeNoteId ? { id: Not(excludeNoteId) } : {}),
      },
      select: ['totalAmount'],
    });
    const creditedTotal = existingNotes.reduce(
      (sum, note) => sum + Number(note.totalAmount),
      0,
    );
    const available = Math.max(0, issuedTotal - creditedTotal);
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
    return lines.reduce(
      (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private applySalesInvoicePaidStatus(row: SalesInvoiceEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
    if (paid + 1e-9 >= total) {
      row.status = SalesInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = SalesInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = SalesInvoiceStatus.ISSUED;
    }
  }

  private applySalesCreditNotePaidStatus(row: SalesCreditNoteEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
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
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
      taxRateId: row.taxRateId ?? null,
      taxAmount: Number(row.taxAmount ?? 0),
      netAmount: Number(row.netAmount ?? row.totalAmount),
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
      amount: Number(row.amount),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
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
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
      taxRateId: row.taxRateId ?? null,
      taxAmount: Number(row.taxAmount ?? 0),
      netAmount: Number(row.netAmount ?? row.totalAmount),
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
      amount: Number(row.amount),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
    };
  }
}
