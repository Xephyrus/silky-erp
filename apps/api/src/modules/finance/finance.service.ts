import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  PurchaseReturnStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesReturnStatus,
} from '@silky/common';
import type {
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  FinanceAgingBucket,
  FinanceAgingDocType,
  FinanceAgingLineDto,
  FinanceAgingQuery,
  FinanceAgingSummaryDto,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseDebitNotePaymentDto,
  PurchaseInvoiceDto,
  PurchasePaymentDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  SalesCreditNoteDto,
  SalesCreditNotePaymentDto,
  SalesInvoiceDto,
  SalesPaymentDto,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import {
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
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

@Injectable()
export class FinanceService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesPaymentEntity)
    private readonly salesPayments: Repository<SalesPaymentEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(SalesReturnEntity)
    private readonly salesReturns: Repository<SalesReturnEntity>,
    @InjectRepository(SalesReturnLineEntity)
    private readonly salesReturnLines: Repository<SalesReturnLineEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(SalesCreditNotePaymentEntity)
    private readonly salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
    @InjectRepository(PurchaseReturnEntity)
    private readonly purchaseReturns: Repository<PurchaseReturnEntity>,
    @InjectRepository(PurchaseReturnLineEntity)
    private readonly purchaseReturnLines: Repository<PurchaseReturnLineEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
  ) {}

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
        throw new BadRequestException(`Invalid status: ${query.status}`);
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
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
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
      throw new NotFoundException('Sales invoice not found');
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
        throw new NotFoundException('Sales order not found');
      }
      this.assertSalesOrderBillable(order);

      const existing = await findOneForUpdate(manager, invoices, {
          tenantId,
          salesOrderId: order.id,
          status: Not(SalesInvoiceStatus.CANCELLED),
        });
      if (existing) {
        throw new BadRequestException(
          'Sales order already has an active sales invoice',
        );
      }

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumSalesShippedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales order has no shipped amount to invoice');
      }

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
          notes: this.normalizeNotes(input.notes),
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
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.salesInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Sales invoice not found');
    }
    if (row.status !== SalesInvoiceStatus.DRAFT) {
      throw new BadRequestException(`Cannot update invoice in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toSalesInvoiceDto(await this.salesInvoices.save(row));
  }

  async deleteSalesInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete invoice in status ${row.status}`);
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
        throw new NotFoundException('Sales invoice not found');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue invoice in status ${row.status}`);
      }

      const order = await findOneForUpdate(manager, orders, { id: row.salesOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      this.assertSalesOrderBillable(order);

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumSalesShippedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales order has no shipped amount to invoice');
      }

      row.totalAmount = String(totalAmount);
      row.status = SalesInvoiceStatus.ISSUED;
      row.activeSourceKey = order.id;
      row.issuedAt = new Date();
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async cancelSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (
        row.status !== SalesInvoiceStatus.DRAFT &&
        row.status !== SalesInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel invoice in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel invoice with payments');
      }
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
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (
        row.status !== SalesInvoiceStatus.ISSUED &&
        row.status !== SalesInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          salesInvoiceId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applySalesInvoicePaidStatus(row);
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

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
        throw new BadRequestException(`Invalid status: ${query.status}`);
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
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('inv.createdAt <= :to', { to });
    }

    qb.orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toPurchaseInvoiceDto(row)));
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
      throw new NotFoundException('Purchase invoice not found');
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
        throw new NotFoundException('Purchase order not found');
      }
      this.assertPurchaseOrderBillable(order);

      const existing = await findOneForUpdate(manager, invoices, {
          tenantId,
          purchaseOrderId: order.id,
          status: Not(PurchaseInvoiceStatus.CANCELLED),
        });
      if (existing) {
        throw new BadRequestException(
          'Purchase order already has an active purchase invoice',
        );
      }

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase order has no received amount to invoice');
      }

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
          notes: this.normalizeNotes(input.notes),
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
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.purchaseInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Purchase invoice not found');
    }
    if (row.status !== PurchaseInvoiceStatus.DRAFT) {
      throw new BadRequestException(`Cannot update invoice in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toPurchaseInvoiceDto(await this.purchaseInvoices.save(row));
  }

  async deletePurchaseInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete invoice in status ${row.status}`);
      }
      await payments.delete({ purchaseInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  async issuePurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue invoice in status ${row.status}`);
      }

      const order = await findOneForUpdate(manager, orders, { id: row.purchaseOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      this.assertPurchaseOrderBillable(order);

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase order has no received amount to invoice');
      }

      row.totalAmount = String(totalAmount);
      row.status = PurchaseInvoiceStatus.ISSUED;
      row.activeSourceKey = order.id;
      row.issuedAt = new Date();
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
        throw new NotFoundException('Purchase invoice not found');
      }
      if (
        row.status !== PurchaseInvoiceStatus.DRAFT &&
        row.status !== PurchaseInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel invoice in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel invoice with payments');
      }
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
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (
        row.status !== PurchaseInvoiceStatus.ISSUED &&
        row.status !== PurchaseInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          purchaseInvoiceId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applyPurchaseInvoicePaidStatus(row);
      return this.toPurchaseInvoiceDto(await invoices.save(row));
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
        throw new BadRequestException(`Invalid status: ${query.status}`);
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
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('cn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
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
      throw new NotFoundException('Sales credit note not found');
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
      const invoices = manager.getRepository(SalesInvoiceEntity);

      const doc = await findOneForUpdate(manager, returns, {
        id: input.salesReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('Sales return not found');
      }
      this.assertSalesReturnCreditable(doc);

      const existing = await findOneForUpdate(manager, notes, {
        tenantId,
        salesReturnId: doc.id,
        status: Not(SalesCreditNoteStatus.CANCELLED),
      });
      if (existing) {
        throw new BadRequestException(
          'Sales return already has an active sales credit note',
        );
      }

      const lines = await returnLines.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumSalesReturnReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales return has no received amount to credit');
      }

      let salesInvoiceId: string | null = null;
      if (doc.salesOrderId) {
        const invoice = await invoices.findOne({
          where: {
            tenantId,
            salesOrderId: doc.salesOrderId,
            status: Not(SalesInvoiceStatus.CANCELLED),
          },
        });
        salesInvoiceId = invoice?.id ?? null;
      }

      const saved = await notes.save(
        notes.create({
          tenantId,
          number: nextDocumentNumber('CN'),
          customerId: doc.customerId,
          salesReturnId: doc.id,
          salesOrderId: doc.salesOrderId,
          salesInvoiceId,
          activeSourceKey: doc.id,
          status: SalesCreditNoteStatus.DRAFT,
          totalAmount: String(totalAmount),
          paidAmount: '0',
          notes: this.normalizeNotes(input.notes),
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
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.salesCreditNotes.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Sales credit note not found');
    }
    if (row.status !== SalesCreditNoteStatus.DRAFT) {
      throw new BadRequestException(`Cannot update credit note in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toSalesCreditNoteDto(await this.salesCreditNotes.save(row));
  }

  async deleteSalesCreditNote(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales credit note not found');
      }
      if (row.status !== SalesCreditNoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete credit note in status ${row.status}`);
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
        throw new NotFoundException('Sales credit note not found');
      }
      if (row.status !== SalesCreditNoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue credit note in status ${row.status}`);
      }

      const doc = await findOneForUpdate(manager, returns, {
        id: row.salesReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('Sales return not found');
      }
      this.assertSalesReturnCreditable(doc);

      const lines = await returnLines.find({
        where: { salesReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumSalesReturnReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales return has no received amount to credit');
      }

      row.totalAmount = String(totalAmount);
      row.status = SalesCreditNoteStatus.ISSUED;
      row.activeSourceKey = doc.id;
      row.issuedAt = new Date();
      return this.toSalesCreditNoteDto(await notes.save(row));
    });
  }

  async cancelSalesCreditNote(tenantId: string, id: string): Promise<SalesCreditNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales credit note not found');
      }
      if (
        row.status !== SalesCreditNoteStatus.DRAFT &&
        row.status !== SalesCreditNoteStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel credit note in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel credit note with payments');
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
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(SalesCreditNoteEntity);
      const payments = manager.getRepository(SalesCreditNotePaymentEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales credit note not found');
      }
      if (
        row.status !== SalesCreditNoteStatus.ISSUED &&
        row.status !== SalesCreditNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          salesCreditNoteId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applySalesCreditNotePaidStatus(row);
      return this.toSalesCreditNoteDto(await notes.save(row));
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
        throw new BadRequestException(`Invalid status: ${query.status}`);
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
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('dn.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('dn.createdAt <= :to', { to });
    }

    qb.orderBy('dn.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toPurchaseDebitNoteDto(row)));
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
      throw new NotFoundException('Purchase debit note not found');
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
        throw new NotFoundException('Purchase return not found');
      }
      this.assertPurchaseReturnDebitable(doc);

      const existing = await findOneForUpdate(manager, notes, {
        tenantId,
        purchaseReturnId: doc.id,
        status: Not(PurchaseDebitNoteStatus.CANCELLED),
      });
      if (existing) {
        throw new BadRequestException(
          'Purchase return already has an active purchase debit note',
        );
      }

      const lines = await returnLines.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase return has no returned amount to debit');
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
          notes: this.normalizeNotes(input.notes),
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
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.purchaseDebitNotes.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Purchase debit note not found');
    }
    if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
      throw new BadRequestException(`Cannot update debit note in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toPurchaseDebitNoteDto(await this.purchaseDebitNotes.save(row));
  }

  async deletePurchaseDebitNote(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase debit note not found');
      }
      if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete debit note in status ${row.status}`);
      }
      await payments.delete({ purchaseDebitNoteId: row.id, tenantId });
      await notes.remove(row);
    });
  }

  async issuePurchaseDebitNote(
    tenantId: string,
    id: string,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const returns = manager.getRepository(PurchaseReturnEntity);
      const returnLines = manager.getRepository(PurchaseReturnLineEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase debit note not found');
      }
      if (row.status !== PurchaseDebitNoteStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue debit note in status ${row.status}`);
      }

      const doc = await findOneForUpdate(manager, returns, {
        id: row.purchaseReturnId,
        tenantId,
      });
      if (!doc) {
        throw new NotFoundException('Purchase return not found');
      }
      this.assertPurchaseReturnDebitable(doc);

      const lines = await returnLines.find({
        where: { purchaseReturnId: doc.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReturnReturnedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase return has no returned amount to debit');
      }

      row.totalAmount = String(totalAmount);
      row.status = PurchaseDebitNoteStatus.ISSUED;
      row.activeSourceKey = doc.id;
      row.issuedAt = new Date();
      return this.toPurchaseDebitNoteDto(await notes.save(row));
    });
  }

  async cancelPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): Promise<PurchaseDebitNoteDto> {
    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase debit note not found');
      }
      if (
        row.status !== PurchaseDebitNoteStatus.DRAFT &&
        row.status !== PurchaseDebitNoteStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel debit note in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel debit note with payments');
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
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const notes = manager.getRepository(PurchaseDebitNoteEntity);
      const payments = manager.getRepository(PurchaseDebitNotePaymentEntity);

      const row = await findOneForUpdate(manager, notes, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase debit note not found');
      }
      if (
        row.status !== PurchaseDebitNoteStatus.ISSUED &&
        row.status !== PurchaseDebitNoteStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          purchaseDebitNoteId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applyPurchaseDebitNotePaidStatus(row);
      return this.toPurchaseDebitNoteDto(await notes.save(row));
    });
  }

  private assertSalesOrderBillable(order: SalesOrderEntity): void {
    if (
      order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
      order.status !== SalesOrderStatus.SHIPPED
    ) {
      throw new BadRequestException(
        `Sales order must be partially shipped or shipped (status ${order.status})`,
      );
    }
  }

  private assertPurchaseOrderBillable(order: PurchaseOrderEntity): void {
    if (
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
      order.status !== PurchaseOrderStatus.RECEIVED
    ) {
      throw new BadRequestException(
        `Purchase order must be partially received or received (status ${order.status})`,
      );
    }
  }

  private async assertNoOpenSalesInvoice(
    tenantId: string,
    salesOrderId: string,
  ): Promise<void> {
    const existing = await this.salesInvoices.findOne({
      where: {
        tenantId,
        salesOrderId,
        status: Not(SalesInvoiceStatus.CANCELLED),
      },
    });
    if (existing) {
      throw new BadRequestException(
        'Sales order already has an active sales invoice',
      );
    }
  }

  private async assertNoOpenPurchaseInvoice(
    tenantId: string,
    purchaseOrderId: string,
  ): Promise<void> {
    const existing = await this.purchaseInvoices.findOne({
      where: {
        tenantId,
        purchaseOrderId,
        status: Not(PurchaseInvoiceStatus.CANCELLED),
      },
    });
    if (existing) {
      throw new BadRequestException(
        'Purchase order already has an active purchase invoice',
      );
    }
  }

  private sumSalesShippedAmount(lines: SalesOrderLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.shippedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private sumPurchaseReceivedAmount(lines: PurchaseOrderLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private assertSalesReturnCreditable(doc: SalesReturnEntity): void {
    if (
      doc.status !== SalesReturnStatus.PARTIALLY_RECEIVED &&
      doc.status !== SalesReturnStatus.RECEIVED
    ) {
      throw new BadRequestException(
        `Sales return must be partially received or received (status ${doc.status})`,
      );
    }
  }

  private assertPurchaseReturnDebitable(doc: PurchaseReturnEntity): void {
    if (
      doc.status !== PurchaseReturnStatus.PARTIALLY_RETURNED &&
      doc.status !== PurchaseReturnStatus.RETURNED
    ) {
      throw new BadRequestException(
        `Purchase return must be partially returned or returned (status ${doc.status})`,
      );
    }
  }

  private sumSalesReturnReceivedAmount(lines: SalesReturnLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private sumPurchaseReturnReturnedAmount(lines: PurchaseReturnLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.returnedQuantity) * Number(line.unitPrice),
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

  private applyPurchaseInvoicePaidStatus(row: PurchaseInvoiceEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
    if (paid + 1e-9 >= total) {
      row.status = PurchaseInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = PurchaseInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = PurchaseInvoiceStatus.ISSUED;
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

  private applyPurchaseDebitNotePaidStatus(row: PurchaseDebitNoteEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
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
      throw new BadRequestException('Notes must be at most 500 characters');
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
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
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
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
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
      amount: Number(row.amount),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
    };
  }

  async getArAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<FinanceAgingSummaryDto> {
    const asOf = this.parseAsOf(query.asOf);
    const openStatuses = [SalesInvoiceStatus.ISSUED, SalesInvoiceStatus.PARTIALLY_PAID];
    const [invoices, creditNotes] = await Promise.all([
      this.salesInvoices.find({
        where: { tenantId, status: In(openStatuses) },
        order: { issuedAt: 'ASC' },
      }),
      this.salesCreditNotes.find({
        where: {
          tenantId,
          status: In([
            SalesCreditNoteStatus.ISSUED,
            SalesCreditNoteStatus.PARTIALLY_PAID,
          ]),
        },
        order: { issuedAt: 'ASC' },
      }),
    ]);

    const lines: FinanceAgingLineDto[] = [];
    for (const row of invoices) {
      const line = this.toAgingLine({
        docType: 'sales_invoice',
        id: row.id,
        number: row.number,
        partnerId: row.customerId,
        status: row.status,
        issuedAt: row.issuedAt,
        totalAmount: Number(row.totalAmount),
        paidAmount: Number(row.paidAmount),
        asOf,
      });
      if (line) lines.push(line);
    }
    for (const row of creditNotes) {
      const line = this.toAgingLine({
        docType: 'sales_credit_note',
        id: row.id,
        number: row.number,
        partnerId: row.customerId,
        status: row.status,
        issuedAt: row.issuedAt,
        totalAmount: Number(row.totalAmount),
        paidAmount: Number(row.paidAmount),
        asOf,
      });
      if (line) lines.push(line);
    }

    return this.buildAgingSummary(asOf, lines);
  }

  async getApAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<FinanceAgingSummaryDto> {
    const asOf = this.parseAsOf(query.asOf);
    const openStatuses = [
      PurchaseInvoiceStatus.ISSUED,
      PurchaseInvoiceStatus.PARTIALLY_PAID,
    ];
    const [invoices, debitNotes] = await Promise.all([
      this.purchaseInvoices.find({
        where: { tenantId, status: In(openStatuses) },
        order: { issuedAt: 'ASC' },
      }),
      this.purchaseDebitNotes.find({
        where: {
          tenantId,
          status: In([
            PurchaseDebitNoteStatus.ISSUED,
            PurchaseDebitNoteStatus.PARTIALLY_PAID,
          ]),
        },
        order: { issuedAt: 'ASC' },
      }),
    ]);

    const lines: FinanceAgingLineDto[] = [];
    for (const row of invoices) {
      const line = this.toAgingLine({
        docType: 'purchase_invoice',
        id: row.id,
        number: row.number,
        partnerId: row.vendorId,
        status: row.status,
        issuedAt: row.issuedAt,
        totalAmount: Number(row.totalAmount),
        paidAmount: Number(row.paidAmount),
        asOf,
      });
      if (line) lines.push(line);
    }
    for (const row of debitNotes) {
      const line = this.toAgingLine({
        docType: 'purchase_debit_note',
        id: row.id,
        number: row.number,
        partnerId: row.vendorId,
        status: row.status,
        issuedAt: row.issuedAt,
        totalAmount: Number(row.totalAmount),
        paidAmount: Number(row.paidAmount),
        asOf,
      });
      if (line) lines.push(line);
    }

    return this.buildAgingSummary(asOf, lines);
  }

  private parseAsOf(value?: string): Date {
    if (!value) return new Date();
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid asOf datetime: ${value}`);
    }
    return date;
  }

  private toAgingLine(input: {
    docType: FinanceAgingDocType;
    id: string;
    number: string;
    partnerId: string;
    status: string;
    issuedAt: Date | null;
    totalAmount: number;
    paidAmount: number;
    asOf: Date;
  }): FinanceAgingLineDto | null {
    if (!input.issuedAt) return null;
    const rawOpen = input.totalAmount - input.paidAmount;
    if (rawOpen <= 1e-9) return null;
    // Credit/debit notes offset invoices → signed negative in aging net.
    const isNote =
      input.docType === 'sales_credit_note' ||
      input.docType === 'purchase_debit_note';
    const openAmount = isNote ? -rawOpen : rawOpen;
    const ms = input.asOf.getTime() - input.issuedAt.getTime();
    const daysOutstanding = Math.max(0, Math.floor(ms / 86_400_000));
    return {
      docType: input.docType,
      id: input.id,
      number: input.number,
      partnerId: input.partnerId,
      status: input.status,
      issuedAt: input.issuedAt.toISOString(),
      totalAmount: input.totalAmount,
      paidAmount: input.paidAmount,
      openAmount,
      daysOutstanding,
      bucket: this.agingBucket(daysOutstanding),
    };
  }

  private agingBucket(days: number): FinanceAgingBucket {
    if (days <= 30) return '0_30';
    if (days <= 60) return '31_60';
    if (days <= 90) return '61_90';
    return '90_plus';
  }

  private buildAgingSummary(
    asOf: Date,
    lines: FinanceAgingLineDto[],
  ): FinanceAgingSummaryDto {
    const bucketOrder: FinanceAgingBucket[] = ['0_30', '31_60', '61_90', '90_plus'];
    const totals = new Map<FinanceAgingBucket, { openAmount: number; count: number }>();
    for (const bucket of bucketOrder) {
      totals.set(bucket, { openAmount: 0, count: 0 });
    }
    let totalOpenAmount = 0;
    let invoiceOpenAmount = 0;
    let noteOpenAmount = 0;
    for (const line of lines) {
      totalOpenAmount += line.openAmount;
      const slot = totals.get(line.bucket)!;
      slot.openAmount += line.openAmount;
      slot.count += 1;
      if (
        line.docType === 'sales_credit_note' ||
        line.docType === 'purchase_debit_note'
      ) {
        noteOpenAmount += Math.abs(line.openAmount);
      } else {
        invoiceOpenAmount += line.openAmount;
      }
    }
    lines.sort((a, b) => {
      if (b.daysOutstanding !== a.daysOutstanding) {
        return b.daysOutstanding - a.daysOutstanding;
      }
      return a.number.localeCompare(b.number);
    });
    return {
      asOf: asOf.toISOString(),
      buckets: bucketOrder.map((bucket) => ({
        bucket,
        openAmount: totals.get(bucket)!.openAmount,
        count: totals.get(bucket)!.count,
      })),
      lines,
      totalOpenAmount,
      invoiceOpenAmount,
      noteOpenAmount,
    };
  }
}
