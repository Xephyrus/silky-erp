import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import {
  businessIsoDate,
  businessTimeZone,
  zonedWallClockToUtc,
} from '../../../common/business-date.js';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
} from '@silky/common';
import type {
  FinanceAgingBucket,
  FinanceAgingDocType,
  FinanceAgingLineDto,
  FinanceAgingQuery,
  FinanceAgingSummaryDto,
} from '@silky/contracts';
import {
  CustomerAdvanceApplicationEntity,
  PurchaseDebitNoteApplicationEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchasePaymentEntity,
  SalesCreditNoteApplicationEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesPaymentEntity,
  VendorAdvanceApplicationEntity,
} from '@silky/database';
import { openAmountInBase, round4 } from '../gl/gl-math.util.js';
import { daysPastDueIsoDate, endOfBusinessDay } from './aging.util.js';

@Injectable()
export class AgingService {
  constructor(
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
    @InjectRepository(SalesPaymentEntity)
    private readonly salesPayments: Repository<SalesPaymentEntity>,
    @InjectRepository(SalesCreditNotePaymentEntity)
    private readonly salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,
    @InjectRepository(SalesCreditNoteApplicationEntity)
    private readonly salesCreditNoteApplications: Repository<SalesCreditNoteApplicationEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
    @InjectRepository(PurchaseDebitNoteApplicationEntity)
    private readonly purchaseDebitNoteApplications: Repository<PurchaseDebitNoteApplicationEntity>,
    @InjectRepository(CustomerAdvanceApplicationEntity)
    private readonly customerAdvanceApplications: Repository<CustomerAdvanceApplicationEntity>,
    @InjectRepository(VendorAdvanceApplicationEntity)
    private readonly vendorAdvanceApplications: Repository<VendorAdvanceApplicationEntity>,
  ) {}

  async getCustomerOpenArNet(tenantId: string, customerId: string): Promise<number> {
    const openStatuses = [SalesInvoiceStatus.ISSUED, SalesInvoiceStatus.PARTIALLY_PAID];
    const [invoices, creditNotes] = await Promise.all([
      this.salesInvoices.find({
        where: { tenantId, customerId, status: In(openStatuses) },
      }),
      this.salesCreditNotes.find({
        where: {
          tenantId,
          customerId,
          status: In([SalesCreditNoteStatus.ISSUED, SalesCreditNoteStatus.PARTIALLY_PAID]),
        },
      }),
    ]);

    let net = 0;
    for (const row of invoices) {
      const open = openAmountInBase(
        Number(row.totalAmount),
        Number(row.paidAmount),
        Number(row.exchangeRate ?? 1),
      );
      if (open > 1e-9) {
        net = round4(net + open);
      }
    }
    for (const row of creditNotes) {
      const open = openAmountInBase(
        Number(row.totalAmount),
        Number(row.paidAmount),
        Number(row.exchangeRate ?? 1),
      );
      if (open > 1e-9) {
        net = round4(net - open);
      }
    }
    return net;
  }

  async getArAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<FinanceAgingSummaryDto> {
    const { asOf, lines } = await this.loadArOpenLines(tenantId, query);
    return this.paginateAgingLines(this.buildAgingSummary(asOf, lines), query);
  }

  /** Dashboard-only: open amount + count without bucket/lines payload. */
  async getArAgingTotals(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<{ totalOpenAmount: number; openCount: number }> {
    let totalOpenAmount = 0;
    let openCount = 0;
    await this.forEachArOpenLine(tenantId, query, (line) => {
      totalOpenAmount = round4(totalOpenAmount + line.openAmount);
      openCount += 1;
    });
    return { totalOpenAmount, openCount };
  }

  async getApAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<FinanceAgingSummaryDto> {
    const { asOf, lines } = await this.loadApOpenLines(tenantId, query);
    return this.paginateAgingLines(this.buildAgingSummary(asOf, lines), query);
  }

  /** Dashboard-only: open amount + count without bucket/lines payload. */
  async getApAgingTotals(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<{ totalOpenAmount: number; openCount: number }> {
    let totalOpenAmount = 0;
    let openCount = 0;
    await this.forEachApOpenLine(tenantId, query, (line) => {
      totalOpenAmount = round4(totalOpenAmount + line.openAmount);
      openCount += 1;
    });
    return { totalOpenAmount, openCount };
  }

  private async loadArOpenLines(
    tenantId: string,
    query: FinanceAgingQuery,
  ): Promise<{ asOf: Date; lines: FinanceAgingLineDto[] }> {
    const lines: FinanceAgingLineDto[] = [];
    const asOf = await this.forEachArOpenLine(tenantId, query, (line) => {
      lines.push(line);
    });
    return { asOf, lines };
  }

  private async loadApOpenLines(
    tenantId: string,
    query: FinanceAgingQuery,
  ): Promise<{ asOf: Date; lines: FinanceAgingLineDto[] }> {
    const lines: FinanceAgingLineDto[] = [];
    const asOf = await this.forEachApOpenLine(tenantId, query, (line) => {
      lines.push(line);
    });
    return { asOf, lines };
  }

  private async forEachArOpenLine(
    tenantId: string,
    query: FinanceAgingQuery,
    visit: (line: FinanceAgingLineDto) => void,
  ): Promise<Date> {
    const asOf = this.parseAsOf(query.asOf);
    const asOfEnd = endOfBusinessDay(asOf);
    const openStatuses = [
      SalesInvoiceStatus.ISSUED,
      SalesInvoiceStatus.PARTIALLY_PAID,
      SalesInvoiceStatus.PAID,
    ];
    const [invoices, creditNotes] = await Promise.all([
      this.salesInvoices.find({
        where: {
          tenantId,
          status: In(openStatuses),
          issuedAt: LessThanOrEqual(asOfEnd),
        },
        order: { issuedAt: 'ASC' },
      }),
      this.salesCreditNotes.find({
        where: {
          tenantId,
          status: In([
            SalesCreditNoteStatus.ISSUED,
            SalesCreditNoteStatus.PARTIALLY_PAID,
            SalesCreditNoteStatus.PAID,
          ]),
          issuedAt: LessThanOrEqual(asOfEnd),
        },
        order: { issuedAt: 'ASC' },
      }),
    ]);

    const invoiceIds = invoices.map((row) => row.id);
    const creditNoteIds = creditNotes.map((row) => row.id);
    const [invoicePayments, creditNotePayments, invoiceAdvanceApps, creditNoteApps] =
      await Promise.all([
        invoices.length === 0
          ? Promise.resolve([])
          : this.salesPayments.find({
              where: {
                tenantId,
                salesInvoiceId: In(invoiceIds),
                paidAt: LessThanOrEqual(asOfEnd),
              },
              select: ['salesInvoiceId', 'amount', 'reversedAt'],
            }),
        creditNotes.length === 0
          ? Promise.resolve([])
          : this.salesCreditNotePayments.find({
              where: {
                tenantId,
                salesCreditNoteId: In(creditNoteIds),
                paidAt: LessThanOrEqual(asOfEnd),
              },
              select: ['salesCreditNoteId', 'amount'],
            }),
        invoices.length === 0
          ? Promise.resolve([])
          : this.customerAdvanceApplications.find({
              where: {
                tenantId,
                salesInvoiceId: In(invoiceIds),
                appliedAt: LessThanOrEqual(asOfEnd),
              },
              select: ['salesInvoiceId', 'amount', 'reversedAt'],
            }),
        invoiceIds.length === 0 && creditNoteIds.length === 0
          ? Promise.resolve([])
          : this.salesCreditNoteApplications.find({
              where: [
                ...(invoiceIds.length > 0
                  ? [
                      {
                        tenantId,
                        salesInvoiceId: In(invoiceIds),
                        appliedAt: LessThanOrEqual(asOfEnd),
                      } as const,
                    ]
                  : []),
                ...(creditNoteIds.length > 0
                  ? [
                      {
                        tenantId,
                        salesCreditNoteId: In(creditNoteIds),
                        appliedAt: LessThanOrEqual(asOfEnd),
                      } as const,
                    ]
                  : []),
              ],
              select: ['salesCreditNoteId', 'salesInvoiceId', 'amount', 'reversedAt'],
            }),
      ]);
    const activeInvoicePayments = invoicePayments.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const activeInvoiceAdvanceApps = invoiceAdvanceApps.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const activeCreditNoteApps = creditNoteApps.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const paidInvoiceByInvoice = this.sumPayments(
      [...activeInvoicePayments, ...activeInvoiceAdvanceApps, ...activeCreditNoteApps],
      (row) => row.salesInvoiceId,
    );
    const paidCreditNoteById = this.sumPayments(
      [...creditNotePayments, ...activeCreditNoteApps],
      (row) => row.salesCreditNoteId,
    );

    for (const row of invoices) {
      const line = this.toAgingLine({
        docType: 'sales_invoice',
        id: row.id,
        number: row.number,
        partnerId: row.customerId,
        status: row.status,
        issuedAt: row.issuedAt,
        dueDate: row.dueDate ?? null,
        totalAmount: Number(row.totalAmount),
        paidAmount: paidInvoiceByInvoice.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
        asOf,
      });
      if (line) visit(line);
    }
    for (const row of creditNotes) {
      const line = this.toAgingLine({
        docType: 'sales_credit_note',
        id: row.id,
        number: row.number,
        partnerId: row.customerId,
        status: row.status,
        issuedAt: row.issuedAt,
        dueDate: null,
        totalAmount: Number(row.totalAmount),
        paidAmount: paidCreditNoteById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
        asOf,
      });
      if (line) visit(line);
    }
    return asOf;
  }

  private async forEachApOpenLine(
    tenantId: string,
    query: FinanceAgingQuery,
    visit: (line: FinanceAgingLineDto) => void,
  ): Promise<Date> {
    const asOf = this.parseAsOf(query.asOf);
    const asOfEnd = endOfBusinessDay(asOf);
    const openStatuses = [
      PurchaseInvoiceStatus.ISSUED,
      PurchaseInvoiceStatus.PARTIALLY_PAID,
      PurchaseInvoiceStatus.PAID,
    ];
    const [invoices, debitNotes] = await Promise.all([
      this.purchaseInvoices.find({
        where: {
          tenantId,
          status: In(openStatuses),
          issuedAt: LessThanOrEqual(asOfEnd),
        },
        order: { issuedAt: 'ASC' },
      }),
      this.purchaseDebitNotes.find({
        where: {
          tenantId,
          status: In([
            PurchaseDebitNoteStatus.ISSUED,
            PurchaseDebitNoteStatus.PARTIALLY_PAID,
            PurchaseDebitNoteStatus.PAID,
          ]),
          issuedAt: LessThanOrEqual(asOfEnd),
        },
        order: { issuedAt: 'ASC' },
      }),
    ]);

    const invoiceIds = invoices.map((row) => row.id);
    const debitNoteIds = debitNotes.map((row) => row.id);
    const [invoicePayments, debitNotePayments, invoiceAdvanceApps, debitNoteApps] =
      await Promise.all([
        invoices.length === 0
          ? Promise.resolve([])
          : this.purchasePayments.find({
              where: {
                tenantId,
                purchaseInvoiceId: In(invoiceIds),
                paidAt: LessThanOrEqual(asOfEnd),
              },
              select: ['purchaseInvoiceId', 'amount', 'reversedAt'],
            }),
        debitNotes.length === 0
          ? Promise.resolve([])
          : this.purchaseDebitNotePayments.find({
              where: {
                tenantId,
                purchaseDebitNoteId: In(debitNoteIds),
                paidAt: LessThanOrEqual(asOfEnd),
              },
              select: ['purchaseDebitNoteId', 'amount'],
            }),
        invoices.length === 0
          ? Promise.resolve([])
          : this.vendorAdvanceApplications.find({
              where: {
                tenantId,
                purchaseInvoiceId: In(invoiceIds),
                appliedAt: LessThanOrEqual(asOfEnd),
              },
              select: ['purchaseInvoiceId', 'amount', 'reversedAt'],
            }),
        invoiceIds.length === 0 && debitNoteIds.length === 0
          ? Promise.resolve([])
          : this.purchaseDebitNoteApplications.find({
              where: [
                ...(invoiceIds.length > 0
                  ? [
                      {
                        tenantId,
                        purchaseInvoiceId: In(invoiceIds),
                        appliedAt: LessThanOrEqual(asOfEnd),
                      } as const,
                    ]
                  : []),
                ...(debitNoteIds.length > 0
                  ? [
                      {
                        tenantId,
                        purchaseDebitNoteId: In(debitNoteIds),
                        appliedAt: LessThanOrEqual(asOfEnd),
                      } as const,
                    ]
                  : []),
              ],
              select: ['purchaseDebitNoteId', 'purchaseInvoiceId', 'amount', 'reversedAt'],
            }),
      ]);
    const activePurchasePayments = invoicePayments.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const activeInvoiceAdvanceApps = invoiceAdvanceApps.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const activeDebitNoteApps = debitNoteApps.filter(
      (row) => !row.reversedAt || row.reversedAt > asOfEnd,
    );
    const paidInvoiceById = this.sumPayments(
      [...activePurchasePayments, ...activeInvoiceAdvanceApps, ...activeDebitNoteApps],
      (row) => row.purchaseInvoiceId,
    );
    const paidDebitNoteById = this.sumPayments(
      [...debitNotePayments, ...activeDebitNoteApps],
      (row) => row.purchaseDebitNoteId,
    );

    for (const row of invoices) {
      const line = this.toAgingLine({
        docType: 'purchase_invoice',
        id: row.id,
        number: row.number,
        partnerId: row.vendorId,
        status: row.status,
        issuedAt: row.issuedAt,
        dueDate: row.dueDate ?? null,
        totalAmount: Number(row.totalAmount),
        paidAmount: paidInvoiceById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
        asOf,
      });
      if (line) visit(line);
    }
    for (const row of debitNotes) {
      const line = this.toAgingLine({
        docType: 'purchase_debit_note',
        id: row.id,
        number: row.number,
        partnerId: row.vendorId,
        status: row.status,
        issuedAt: row.issuedAt,
        dueDate: null,
        totalAmount: Number(row.totalAmount),
        paidAmount: paidDebitNoteById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
        asOf,
      });
      if (line) visit(line);
    }
    return asOf;
  }

  private parseAsOf(value?: string): Date {
    if (!value) return new Date();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
      const businessNoon = zonedWallClockToUtc(value.trim(), '12:00', businessTimeZone());
      if (!businessNoon) {
        throw new BadRequestException({
          message: 'finance.aging.invalidAsOf',
          args: { asOf: value },
        });
      }
      return businessNoon;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException({
        message: 'finance.aging.invalidAsOf',
        args: { asOf: value },
      });
    }
    return date;
  }

  private sumPayments<T>(rows: T[], keyOf: (row: T) => string): Map<string, number> {
    const totals = new Map<string, number>();
    for (const row of rows) {
      const key = keyOf(row);
      const amount = Number((row as { amount: string | number }).amount);
      totals.set(key, round4((totals.get(key) ?? 0) + amount));
    }
    return totals;
  }

  private toAgingLine(input: {
    docType: FinanceAgingDocType;
    id: string;
    number: string;
    partnerId: string;
    status: string;
    issuedAt: Date | null;
    dueDate?: string | null;
    totalAmount: number;
    paidAmount: number;
    exchangeRate?: number;
    asOf: Date;
  }): FinanceAgingLineDto | null {
    if (!input.issuedAt) return null;
    const rawOpen = openAmountInBase(input.totalAmount, input.paidAmount, input.exchangeRate ?? 1);
    if (rawOpen <= 1e-9) return null;
    const isNote = input.docType === 'sales_credit_note' || input.docType === 'purchase_debit_note';
    const openAmount = isNote ? round4(-rawOpen) : rawOpen;
    const dueDate = input.dueDate?.trim() || null;
    const daysOutstanding =
      dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)
        ? daysPastDueIsoDate(input.asOf, dueDate)
        : daysPastDueIsoDate(input.asOf, businessIsoDate(input.issuedAt));
    return {
      docType: input.docType,
      id: input.id,
      number: input.number,
      partnerId: input.partnerId,
      status: input.status,
      issuedAt: input.issuedAt.toISOString(),
      dueDate,
      totalAmount: round4(Number(input.totalAmount)),
      paidAmount: round4(Number(input.paidAmount)),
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

  private paginateAgingLines(
    summary: Omit<FinanceAgingSummaryDto, 'linesMeta'> & {
      linesMeta?: FinanceAgingSummaryDto['linesMeta'];
    },
    query: FinanceAgingQuery,
  ): FinanceAgingSummaryDto {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const total = summary.lines.length;
    const start = (page - 1) * pageSize;
    return {
      ...summary,
      lines: summary.lines.slice(start, start + pageSize),
      linesMeta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  private buildAgingSummary(
    asOf: Date,
    lines: FinanceAgingLineDto[],
  ): Omit<FinanceAgingSummaryDto, 'linesMeta'> {
    const bucketOrder: FinanceAgingBucket[] = ['0_30', '31_60', '61_90', '90_plus'];
    const totals = new Map<FinanceAgingBucket, { openAmount: number; count: number }>();
    for (const bucket of bucketOrder) {
      totals.set(bucket, { openAmount: 0, count: 0 });
    }
    let totalOpenAmount = 0;
    let invoiceOpenAmount = 0;
    let noteOpenAmount = 0;
    for (const line of lines) {
      totalOpenAmount = round4(totalOpenAmount + line.openAmount);
      const slot = totals.get(line.bucket)!;
      slot.openAmount = round4(slot.openAmount + line.openAmount);
      slot.count += 1;
      if (line.docType === 'sales_credit_note' || line.docType === 'purchase_debit_note') {
        noteOpenAmount = round4(noteOpenAmount + Math.abs(line.openAmount));
      } else {
        invoiceOpenAmount = round4(invoiceOpenAmount + line.openAmount);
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
