import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import {
  CustomerAdvanceStatus,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseInvoiceStatus,
  SalesInvoiceStatus,
  VendorAdvanceStatus,
} from '@silky/common';
import type {
  ApplyCustomerAdvanceRequest,
  ApplyVendorAdvanceRequest,
  CreateCustomerAdvanceRequest,
  CreateVendorAdvanceRequest,
  CustomerAdvanceApplicationDto,
  CustomerAdvanceDto,
  ListCustomerAdvancesQuery,
  ListVendorAdvancesQuery,
  PageMeta,
  VendorAdvanceApplicationDto,
  VendorAdvanceDto,
} from '@silky/contracts';
import {
  CustomerAdvanceApplicationEntity,
  CustomerAdvanceEntity,
  CustomerEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  VendorAdvanceApplicationEntity,
  VendorAdvanceEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { toIsoDateOnly } from '../periods/accounting-period.service.js';
import { normalizeNotes } from './finance-notes.util.js';
import {
  applyIssuedDocPaidStatus,
  resolveDocFxForTenant,
  resolvePaymentBankAccount,
} from './finance-payment.util.js';
import { openAmountInBase, round4 } from '../gl/gl-math.util.js';
import { GlService } from '../gl/gl.service.js';

@Injectable()
export class AdvanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    @InjectRepository(CustomerAdvanceEntity)
    private readonly customerAdvances: Repository<CustomerAdvanceEntity>,
    @InjectRepository(CustomerAdvanceApplicationEntity)
    private readonly customerAdvanceApplications: Repository<CustomerAdvanceApplicationEntity>,
    @InjectRepository(VendorAdvanceEntity)
    private readonly vendorAdvances: Repository<VendorAdvanceEntity>,
    @InjectRepository(VendorAdvanceApplicationEntity)
    private readonly vendorAdvanceApplications: Repository<VendorAdvanceApplicationEntity>,
  ) {}

  async listCustomerAdvances(
    tenantId: string,
    query: ListCustomerAdvancesQuery = {},
  ): Promise<{ items: CustomerAdvanceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.customerAdvances
      .createQueryBuilder('adv')
      .where('adv.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (!Object.values(CustomerAdvanceStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('adv.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(adv.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.customerId) {
      qb.andWhere('adv.customerId = :customerId', {
        customerId: query.customerId,
      });
    }
    if (query.salesOrderId) {
      qb.andWhere('adv.salesOrderId = :salesOrderId', {
        salesOrderId: query.salesOrderId,
      });
    }
    qb.orderBy('adv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const apps =
      rows.length === 0
        ? []
        : await this.customerAdvanceApplications.find({
            where: {
              tenantId,
              advanceId: In(rows.map((row) => row.id)),
            },
            order: { appliedAt: 'ASC' },
          });
    const byAdvance = new Map<string, CustomerAdvanceApplicationEntity[]>();
    for (const app of apps) {
      const bucket = byAdvance.get(app.advanceId);
      if (bucket) bucket.push(app);
      else byAdvance.set(app.advanceId, [app]);
    }
    return {
      items: rows.map((row) => this.toCustomerAdvanceDto(row, byAdvance.get(row.id) ?? [])),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getCustomerAdvance(tenantId: string, id: string): Promise<CustomerAdvanceDto> {
    const row = await this.customerAdvances.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('finance.advance.customerNotFound');
    const apps = await this.customerAdvanceApplications.find({
      where: { tenantId, advanceId: row.id },
      order: { appliedAt: 'ASC' },
    });
    return this.toCustomerAdvanceDto(row, apps);
  }

  async createCustomerAdvance(
    tenantId: string,
    input: CreateCustomerAdvanceRequest,
  ): Promise<CustomerAdvanceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('finance.advance.amountMustBePositive');
    }
    const customerId = String(input.customerId ?? '').trim();
    if (!customerId) {
      throw new BadRequestException('finance.advance.customerRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const customer = await manager.getRepository(CustomerEntity).findOne({
        where: { id: customerId, tenantId },
      });
      if (!customer) {
        throw new NotFoundException('sales.customer.notFound');
      }

      const salesOrderId = await this.resolveOptionalSalesOrder(
        manager,
        tenantId,
        customerId,
        input.salesOrderId,
      );
      const fx = await resolveDocFxForTenant(manager, tenantId, input.currency, input.exchangeRate);
      const bank = await resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
        'sales.invoice.payBankBaseCurrencyOnly',
      );
      const postedAt = new Date();
      const advances = manager.getRepository(CustomerAdvanceEntity);
      const saved = await advances.save(
        advances.create({
          tenantId,
          number: nextDocumentNumber('CAD'),
          customerId,
          salesOrderId,
          status: CustomerAdvanceStatus.POSTED,
          amount: String(amount),
          appliedAmount: '0',
          currency: fx.currency,
          exchangeRate: String(fx.exchangeRate),
          bankAccountId: bank?.id ?? null,
          notes: normalizeNotes(input.notes),
          postedAt,
        }),
      );
      await this.glService.postCustomerAdvance(
        tenantId,
        {
          id: saved.id,
          number: saved.number,
          amount,
          exchangeRate: fx.exchangeRate,
          entryDate: toIsoDateOnly(postedAt),
          debitAccountId: bank?.glAccountId,
        },
        manager,
      );
      return this.toCustomerAdvanceDto(saved, []);
    });
  }

  async applyCustomerAdvance(
    tenantId: string,
    id: string,
    input: ApplyCustomerAdvanceRequest,
  ): Promise<CustomerAdvanceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('finance.advance.amountMustBePositive');
    }
    const salesInvoiceId = String(input.salesInvoiceId ?? '').trim();
    if (!salesInvoiceId) {
      throw new BadRequestException('finance.advance.invoiceRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(CustomerAdvanceEntity);
      const apps = manager.getRepository(CustomerAdvanceApplicationEntity);
      const invoices = manager.getRepository(SalesInvoiceEntity);

      const advance = await findOneForUpdate(manager, advances, {
        id,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.customerNotFound');
      }
      if (
        advance.status !== CustomerAdvanceStatus.POSTED &&
        advance.status !== CustomerAdvanceStatus.PARTIALLY_APPLIED
      ) {
        throw new BadRequestException({
          message: 'finance.advance.cannotApplyStatus',
          args: { status: advance.status },
        });
      }

      const invoice = await findOneForUpdate(manager, invoices, {
        id: salesInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('sales.invoice.notFound');
      }
      if (invoice.customerId !== advance.customerId) {
        throw new BadRequestException('finance.advance.invoiceCustomerMismatch');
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
      if ((invoice.currency ?? 'CNY') !== (advance.currency ?? 'CNY')) {
        throw new BadRequestException('finance.advance.currencyMismatch');
      }

      const advanceOpen = round4(Number(advance.amount) - Number(advance.appliedAmount));
      if (amount > advanceOpen + 1e-9) {
        throw new BadRequestException({
          message: 'finance.advance.applyExceedsOpen',
          args: { amount, openBalance: advanceOpen },
        });
      }
      const invTotal = round4(Number(invoice.totalAmount));
      const invPaid = round4(Number(invoice.paidAmount));
      const invOpen = round4(invTotal - invPaid);
      if (amount > invOpen + 1e-9) {
        throw new BadRequestException({
          message: 'finance.advance.applyExceedsInvoiceOpen',
          args: { amount, openBalance: invOpen },
        });
      }

      const appliedAt = new Date();
      const application = await apps.save(
        apps.create({
          tenantId,
          advanceId: advance.id,
          salesInvoiceId: invoice.id,
          amount: String(amount),
          appliedAt,
        }),
      );

      const nextApplied = round4(Number(advance.appliedAmount) + amount);
      advance.appliedAmount = String(nextApplied);
      this.applyCustomerAdvanceStatus(advance);
      await advances.save(advance);

      invoice.paidAmount = String(round4(invPaid + amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: SalesInvoiceStatus.PAID,
        partiallyPaid: SalesInvoiceStatus.PARTIALLY_PAID,
        issued: SalesInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      await this.glService.postCustomerAdvanceApply(
        tenantId,
        {
          id: application.id,
          advanceNumber: advance.number,
          invoiceNumber: invoice.number,
          amount,
          exchangeRate: Number(advance.exchangeRate ?? 1),
          invoiceExchangeRate: Number(invoice.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(appliedAt),
        },
        manager,
      );

      const allApps = await apps.find({
        where: { tenantId, advanceId: advance.id },
        order: { appliedAt: 'ASC' },
      });
      return this.toCustomerAdvanceDto(advance, allApps);
    });
  }

  async cancelCustomerAdvance(tenantId: string, id: string): Promise<CustomerAdvanceDto> {
    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(CustomerAdvanceEntity);
      const advance = await findOneForUpdate(manager, advances, {
        id,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.customerNotFound');
      }
      if (advance.status === CustomerAdvanceStatus.CANCELLED) {
        throw new BadRequestException('finance.advance.alreadyCancelled');
      }
      if (round4(Number(advance.appliedAmount)) > 1e-9) {
        throw new BadRequestException('finance.advance.cannotCancelApplied');
      }
      if (advance.status !== CustomerAdvanceStatus.POSTED) {
        throw new BadRequestException({
          message: 'finance.advance.cannotCancelStatus',
          args: { status: advance.status },
        });
      }
      advance.status = CustomerAdvanceStatus.CANCELLED;
      await advances.save(advance);
      await this.glService.reverseJournalForDocument(
        tenantId,
        'customer_advance',
        advance.id,
        manager,
      );
      return this.toCustomerAdvanceDto(advance, []);
    });
  }

  async reverseCustomerAdvanceApplication(
    tenantId: string,
    advanceId: string,
    applicationId: string,
  ): Promise<CustomerAdvanceDto> {
    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(CustomerAdvanceEntity);
      const apps = manager.getRepository(CustomerAdvanceApplicationEntity);
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const advance = await findOneForUpdate(manager, advances, {
        id: advanceId,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.customerNotFound');
      }
      const application = await findOneForUpdate(manager, apps, {
        id: applicationId,
        advanceId: advance.id,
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
      const applied = round4(Number(advance.appliedAmount));
      const invoicePaid = round4(Number(invoice.paidAmount));
      if (amount > applied + 1e-9 || amount > invoicePaid + 1e-9) {
        throw new BadRequestException('finance.application.inconsistent');
      }
      advance.appliedAmount = String(round4(applied - amount));
      this.applyCustomerAdvanceStatus(advance);
      await advances.save(advance);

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
        'customer_advance_application',
        application.id,
        manager,
      );

      const allApps = await apps.find({
        where: { tenantId, advanceId: advance.id },
        order: { appliedAt: 'ASC' },
      });
      return this.toCustomerAdvanceDto(advance, allApps);
    });
  }

  async listVendorAdvances(
    tenantId: string,
    query: ListVendorAdvancesQuery = {},
  ): Promise<{ items: VendorAdvanceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.vendorAdvances
      .createQueryBuilder('adv')
      .where('adv.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (!Object.values(VendorAdvanceStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('adv.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(adv.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.vendorId) {
      qb.andWhere('adv.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.purchaseOrderId) {
      qb.andWhere('adv.purchaseOrderId = :purchaseOrderId', {
        purchaseOrderId: query.purchaseOrderId,
      });
    }
    qb.orderBy('adv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const apps =
      rows.length === 0
        ? []
        : await this.vendorAdvanceApplications.find({
            where: {
              tenantId,
              advanceId: In(rows.map((row) => row.id)),
            },
            order: { appliedAt: 'ASC' },
          });
    const byAdvance = new Map<string, VendorAdvanceApplicationEntity[]>();
    for (const app of apps) {
      const bucket = byAdvance.get(app.advanceId);
      if (bucket) bucket.push(app);
      else byAdvance.set(app.advanceId, [app]);
    }
    return {
      items: rows.map((row) => this.toVendorAdvanceDto(row, byAdvance.get(row.id) ?? [])),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getVendorAdvance(tenantId: string, id: string): Promise<VendorAdvanceDto> {
    const row = await this.vendorAdvances.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('finance.advance.vendorNotFound');
    const apps = await this.vendorAdvanceApplications.find({
      where: { tenantId, advanceId: row.id },
      order: { appliedAt: 'ASC' },
    });
    return this.toVendorAdvanceDto(row, apps);
  }

  async createVendorAdvance(
    tenantId: string,
    input: CreateVendorAdvanceRequest,
  ): Promise<VendorAdvanceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('finance.advance.amountMustBePositive');
    }
    const vendorId = String(input.vendorId ?? '').trim();
    if (!vendorId) {
      throw new BadRequestException('finance.advance.vendorRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const vendor = await manager.getRepository(VendorEntity).findOne({
        where: { id: vendorId, tenantId },
      });
      if (!vendor) {
        throw new NotFoundException('purchase.vendor.notFound');
      }

      const purchaseOrderId = await this.resolveOptionalPurchaseOrder(
        manager,
        tenantId,
        vendorId,
        input.purchaseOrderId,
      );
      const fx = await resolveDocFxForTenant(manager, tenantId, input.currency, input.exchangeRate);
      const bank = await resolvePaymentBankAccount(
        manager,
        tenantId,
        input.bankAccountId,
        'purchase.invoice.payBankBaseCurrencyOnly',
      );
      const postedAt = new Date();
      const advances = manager.getRepository(VendorAdvanceEntity);
      const saved = await advances.save(
        advances.create({
          tenantId,
          number: nextDocumentNumber('VAD'),
          vendorId,
          purchaseOrderId,
          status: VendorAdvanceStatus.POSTED,
          amount: String(amount),
          appliedAmount: '0',
          currency: fx.currency,
          exchangeRate: String(fx.exchangeRate),
          bankAccountId: bank?.id ?? null,
          notes: normalizeNotes(input.notes),
          postedAt,
        }),
      );
      await this.glService.postVendorAdvance(
        tenantId,
        {
          id: saved.id,
          number: saved.number,
          amount,
          exchangeRate: fx.exchangeRate,
          entryDate: toIsoDateOnly(postedAt),
          creditAccountId: bank?.glAccountId,
        },
        manager,
      );
      return this.toVendorAdvanceDto(saved, []);
    });
  }

  async applyVendorAdvance(
    tenantId: string,
    id: string,
    input: ApplyVendorAdvanceRequest,
  ): Promise<VendorAdvanceDto> {
    const amount = round4(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('finance.advance.amountMustBePositive');
    }
    const purchaseInvoiceId = String(input.purchaseInvoiceId ?? '').trim();
    if (!purchaseInvoiceId) {
      throw new BadRequestException('finance.advance.invoiceRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(VendorAdvanceEntity);
      const apps = manager.getRepository(VendorAdvanceApplicationEntity);
      const invoices = manager.getRepository(PurchaseInvoiceEntity);

      const advance = await findOneForUpdate(manager, advances, {
        id,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.vendorNotFound');
      }
      if (
        advance.status !== VendorAdvanceStatus.POSTED &&
        advance.status !== VendorAdvanceStatus.PARTIALLY_APPLIED
      ) {
        throw new BadRequestException({
          message: 'finance.advance.cannotApplyStatus',
          args: { status: advance.status },
        });
      }

      const invoice = await findOneForUpdate(manager, invoices, {
        id: purchaseInvoiceId,
        tenantId,
      });
      if (!invoice) {
        throw new NotFoundException('purchase.invoice.notFound');
      }
      if (invoice.vendorId !== advance.vendorId) {
        throw new BadRequestException('finance.advance.invoiceVendorMismatch');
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
      if ((invoice.currency ?? 'CNY') !== (advance.currency ?? 'CNY')) {
        throw new BadRequestException('finance.advance.currencyMismatch');
      }

      const advanceOpen = round4(Number(advance.amount) - Number(advance.appliedAmount));
      if (amount > advanceOpen + 1e-9) {
        throw new BadRequestException({
          message: 'finance.advance.applyExceedsOpen',
          args: { amount, openBalance: advanceOpen },
        });
      }
      const invTotal = round4(Number(invoice.totalAmount));
      const invPaid = round4(Number(invoice.paidAmount));
      const invOpen = round4(invTotal - invPaid);
      if (amount > invOpen + 1e-9) {
        throw new BadRequestException({
          message: 'finance.advance.applyExceedsInvoiceOpen',
          args: { amount, openBalance: invOpen },
        });
      }

      const appliedAt = new Date();
      const application = await apps.save(
        apps.create({
          tenantId,
          advanceId: advance.id,
          purchaseInvoiceId: invoice.id,
          amount: String(amount),
          appliedAt,
        }),
      );

      const nextApplied = round4(Number(advance.appliedAmount) + amount);
      advance.appliedAmount = String(nextApplied);
      this.applyVendorAdvanceStatus(advance);
      await advances.save(advance);

      invoice.paidAmount = String(round4(invPaid + amount));
      applyIssuedDocPaidStatus(invoice, {
        paid: PurchaseInvoiceStatus.PAID,
        partiallyPaid: PurchaseInvoiceStatus.PARTIALLY_PAID,
        issued: PurchaseInvoiceStatus.ISSUED,
      });
      await invoices.save(invoice);

      await this.glService.postVendorAdvanceApply(
        tenantId,
        {
          id: application.id,
          advanceNumber: advance.number,
          invoiceNumber: invoice.number,
          amount,
          exchangeRate: Number(advance.exchangeRate ?? 1),
          invoiceExchangeRate: Number(invoice.exchangeRate ?? 1),
          entryDate: toIsoDateOnly(appliedAt),
        },
        manager,
      );

      const allApps = await apps.find({
        where: { tenantId, advanceId: advance.id },
        order: { appliedAt: 'ASC' },
      });
      return this.toVendorAdvanceDto(advance, allApps);
    });
  }

  async cancelVendorAdvance(tenantId: string, id: string): Promise<VendorAdvanceDto> {
    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(VendorAdvanceEntity);
      const advance = await findOneForUpdate(manager, advances, {
        id,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.vendorNotFound');
      }
      if (advance.status === VendorAdvanceStatus.CANCELLED) {
        throw new BadRequestException('finance.advance.alreadyCancelled');
      }
      if (round4(Number(advance.appliedAmount)) > 1e-9) {
        throw new BadRequestException('finance.advance.cannotCancelApplied');
      }
      if (advance.status !== VendorAdvanceStatus.POSTED) {
        throw new BadRequestException({
          message: 'finance.advance.cannotCancelStatus',
          args: { status: advance.status },
        });
      }
      advance.status = VendorAdvanceStatus.CANCELLED;
      await advances.save(advance);
      await this.glService.reverseJournalForDocument(
        tenantId,
        'vendor_advance',
        advance.id,
        manager,
      );
      return this.toVendorAdvanceDto(advance, []);
    });
  }

  async reverseVendorAdvanceApplication(
    tenantId: string,
    advanceId: string,
    applicationId: string,
  ): Promise<VendorAdvanceDto> {
    return this.dataSource.transaction(async (manager) => {
      const advances = manager.getRepository(VendorAdvanceEntity);
      const apps = manager.getRepository(VendorAdvanceApplicationEntity);
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const advance = await findOneForUpdate(manager, advances, {
        id: advanceId,
        tenantId,
      });
      if (!advance) {
        throw new NotFoundException('finance.advance.vendorNotFound');
      }
      const application = await findOneForUpdate(manager, apps, {
        id: applicationId,
        advanceId: advance.id,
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
      const applied = round4(Number(advance.appliedAmount));
      const invoicePaid = round4(Number(invoice.paidAmount));
      if (amount > applied + 1e-9 || amount > invoicePaid + 1e-9) {
        throw new BadRequestException('finance.application.inconsistent');
      }
      advance.appliedAmount = String(round4(applied - amount));
      this.applyVendorAdvanceStatus(advance);
      await advances.save(advance);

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
        'vendor_advance_application',
        application.id,
        manager,
      );

      const allApps = await apps.find({
        where: { tenantId, advanceId: advance.id },
        order: { appliedAt: 'ASC' },
      });
      return this.toVendorAdvanceDto(advance, allApps);
    });
  }

  /** Unapplied customer advances in base currency (credit net reduction). */
  async getCustomerUnappliedAdvanceNet(tenantId: string, customerId: string): Promise<number> {
    const rows = await this.customerAdvances.find({
      where: {
        tenantId,
        customerId,
        status: In([CustomerAdvanceStatus.POSTED, CustomerAdvanceStatus.PARTIALLY_APPLIED]),
      },
    });
    let net = 0;
    for (const row of rows) {
      const open = openAmountInBase(
        Number(row.amount),
        Number(row.appliedAmount),
        Number(row.exchangeRate ?? 1),
      );
      if (open > 1e-9) {
        net = round4(net + open);
      }
    }
    return net;
  }

  private applyCustomerAdvanceStatus(row: CustomerAdvanceEntity): void {
    const total = round4(Number(row.amount));
    const applied = round4(Number(row.appliedAmount));
    if (applied + 1e-9 >= total) {
      row.status = CustomerAdvanceStatus.APPLIED;
    } else if (applied > 0) {
      row.status = CustomerAdvanceStatus.PARTIALLY_APPLIED;
    } else {
      row.status = CustomerAdvanceStatus.POSTED;
    }
  }

  private applyVendorAdvanceStatus(row: VendorAdvanceEntity): void {
    const total = round4(Number(row.amount));
    const applied = round4(Number(row.appliedAmount));
    if (applied + 1e-9 >= total) {
      row.status = VendorAdvanceStatus.APPLIED;
    } else if (applied > 0) {
      row.status = VendorAdvanceStatus.PARTIALLY_APPLIED;
    } else {
      row.status = VendorAdvanceStatus.POSTED;
    }
  }

  private async resolveOptionalSalesOrder(
    manager: EntityManager,
    tenantId: string,
    customerId: string,
    salesOrderId: string | null | undefined,
  ): Promise<string | null> {
    const id =
      salesOrderId != null && String(salesOrderId).trim() ? String(salesOrderId).trim() : '';
    if (!id) return null;
    const order = await manager.getRepository(SalesOrderEntity).findOne({
      where: { id, tenantId },
    });
    if (!order) {
      throw new NotFoundException('sales.order.notFound');
    }
    if (order.customerId !== customerId) {
      throw new BadRequestException('finance.advance.salesOrderCustomerMismatch');
    }
    return order.id;
  }

  private async resolveOptionalPurchaseOrder(
    manager: EntityManager,
    tenantId: string,
    vendorId: string,
    purchaseOrderId: string | null | undefined,
  ): Promise<string | null> {
    const id =
      purchaseOrderId != null && String(purchaseOrderId).trim()
        ? String(purchaseOrderId).trim()
        : '';
    if (!id) return null;
    const order = await manager.getRepository(PurchaseOrderEntity).findOne({
      where: { id, tenantId },
    });
    if (!order) {
      throw new NotFoundException('purchase.order.notFound');
    }
    if (order.vendorId !== vendorId) {
      throw new BadRequestException('finance.advance.purchaseOrderVendorMismatch');
    }
    return order.id;
  }

  private toCustomerAdvanceDto(
    row: CustomerAdvanceEntity,
    applications: CustomerAdvanceApplicationEntity[],
  ): CustomerAdvanceDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      salesOrderId: row.salesOrderId,
      status: row.status,
      amount: Number(row.amount),
      appliedAmount: Number(row.appliedAmount),
      currency: row.currency,
      exchangeRate: Number(row.exchangeRate ?? 1),
      bankAccountId: row.bankAccountId ?? null,
      notes: row.notes,
      postedAt: row.postedAt.toISOString(),
      applications: applications.map((app) => this.toCustomerAdvanceApplicationDto(app)),
    };
  }

  private toCustomerAdvanceApplicationDto(
    row: CustomerAdvanceApplicationEntity,
  ): CustomerAdvanceApplicationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      advanceId: row.advanceId,
      salesInvoiceId: row.salesInvoiceId,
      amount: Number(row.amount),
      appliedAt: row.appliedAt.toISOString(),
      reversedAt: row.reversedAt?.toISOString() ?? null,
    };
  }

  private toVendorAdvanceDto(
    row: VendorAdvanceEntity,
    applications: VendorAdvanceApplicationEntity[],
  ): VendorAdvanceDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      purchaseOrderId: row.purchaseOrderId,
      status: row.status,
      amount: Number(row.amount),
      appliedAmount: Number(row.appliedAmount),
      currency: row.currency,
      exchangeRate: Number(row.exchangeRate ?? 1),
      bankAccountId: row.bankAccountId ?? null,
      notes: row.notes,
      postedAt: row.postedAt.toISOString(),
      applications: applications.map((app) => this.toVendorAdvanceApplicationDto(app)),
    };
  }

  private toVendorAdvanceApplicationDto(
    row: VendorAdvanceApplicationEntity,
  ): VendorAdvanceApplicationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      advanceId: row.advanceId,
      purchaseInvoiceId: row.purchaseInvoiceId,
      amount: Number(row.amount),
      appliedAt: row.appliedAt.toISOString(),
      reversedAt: row.reversedAt?.toISOString() ?? null,
    };
  }
}
