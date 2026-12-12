import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import {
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
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchasePaymentEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesPaymentEntity,
} from '@silky/database';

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
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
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
          status: In([
            SalesCreditNoteStatus.ISSUED,
            SalesCreditNoteStatus.PARTIALLY_PAID,
          ]),
        },
      }),
    ]);

    let net = 0;
    for (const row of invoices) {
      const rate = Number(row.exchangeRate ?? 1);
      const open = (Number(row.totalAmount) - Number(row.paidAmount)) * rate;
      if (open > 1e-9) {
        net += open;
      }
    }
    for (const row of creditNotes) {
      const rate = Number(row.exchangeRate ?? 1);
      const open = (Number(row.totalAmount) - Number(row.paidAmount)) * rate;
      if (open > 1e-9) {
        net -= open;
      }
    }
    return net;
  }

  async getArAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): Promise<FinanceAgingSummaryDto> {
    const asOf = this.parseAsOf(query.asOf);
    const asOfEnd = this.endOfDay(asOf);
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

    const [invoicePayments, creditNotePayments] = await Promise.all([
      invoices.length === 0
        ? Promise.resolve([])
        : this.salesPayments.find({
            where: {
              tenantId,
              salesInvoiceId: In(invoices.map((row) => row.id)),
              paidAt: LessThanOrEqual(asOfEnd),
            },
            select: ['salesInvoiceId', 'amount'],
          }),
      creditNotes.length === 0
        ? Promise.resolve([])
        : this.salesCreditNotePayments.find({
            where: {
              tenantId,
              salesCreditNoteId: In(creditNotes.map((row) => row.id)),
              paidAt: LessThanOrEqual(asOfEnd),
            },
            select: ['salesCreditNoteId', 'amount'],
          }),
    ]);
    const paidInvoiceByInvoice = this.sumPayments(
      invoicePayments,
      (row) => row.salesInvoiceId,
    );
    const paidCreditNoteById = this.sumPayments(
      creditNotePayments,
      (row) => row.salesCreditNoteId,
    );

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
        paidAmount:
          paidInvoiceByInvoice.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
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
        paidAmount:
          paidCreditNoteById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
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
    const asOfEnd = this.endOfDay(asOf);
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

    const [invoicePayments, debitNotePayments] = await Promise.all([
      invoices.length === 0
        ? Promise.resolve([])
        : this.purchasePayments.find({
            where: {
              tenantId,
              purchaseInvoiceId: In(invoices.map((row) => row.id)),
              paidAt: LessThanOrEqual(asOfEnd),
            },
            select: ['purchaseInvoiceId', 'amount'],
          }),
      debitNotes.length === 0
        ? Promise.resolve([])
        : this.purchaseDebitNotePayments.find({
            where: {
              tenantId,
              purchaseDebitNoteId: In(debitNotes.map((row) => row.id)),
              paidAt: LessThanOrEqual(asOfEnd),
            },
            select: ['purchaseDebitNoteId', 'amount'],
          }),
    ]);
    const paidInvoiceById = this.sumPayments(
      invoicePayments,
      (row) => row.purchaseInvoiceId,
    );
    const paidDebitNoteById = this.sumPayments(
      debitNotePayments,
      (row) => row.purchaseDebitNoteId,
    );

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
        paidAmount:
          paidInvoiceById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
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
        paidAmount:
          paidDebitNoteById.get(row.id) ?? 0,
        exchangeRate: Number(row.exchangeRate ?? 1),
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
      throw new BadRequestException({ message: 'finance.aging.invalidAsOf', args: { asOf: value } });
    }
    return date;
  }

  private endOfDay(date: Date): Date {
    const end = new Date(date);
    end.setUTCHours(23, 59, 59, 999);
    return end;
  }

  private sumPayments<T extends { amount: string }>(
    rows: T[],
    key: (row: T) => string,
  ): Map<string, number> {
    const totals = new Map<string, number>();
    for (const row of rows) {
      const id = key(row);
      totals.set(id, (totals.get(id) ?? 0) + Number(row.amount));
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
    totalAmount: number;
    paidAmount: number;
    exchangeRate?: number;
    asOf: Date;
  }): FinanceAgingLineDto | null {
    if (!input.issuedAt) return null;
    const rate = Number(input.exchangeRate ?? 1);
    const rawOpen = (input.totalAmount - input.paidAmount) * rate;
    if (rawOpen <= 1e-9) return null;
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
