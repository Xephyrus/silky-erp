import type {
  CustomerAdvanceStatus,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  VendorAdvanceStatus,
} from '@silky/common';
import type { PageMeta, TenantScoped } from './common.js';

export interface SalesPaymentDto extends TenantScoped {
  id: string;
  salesInvoiceId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  paidAt: string;
  notes: string | null;
  /** Bank account used for GL debit; null means default cash 1001. */
  bankAccountId: string | null;
  /** ISO timestamp when soft-reversed; null if still applied. */
  reversedAt: string | null;
}

export interface SalesInvoiceDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  salesOrderId: string;
  status: SalesInvoiceStatus;
  totalAmount: number;
  paidAmount: number;
  taxRateId: string | null;
  taxAmount: number;
  netAmount: number;
  currency: string;
  exchangeRate: number;
  notes: string | null;
  issuedAt: string | null;
  /** ISO date YYYY-MM-DD; set on issue from terms unless overridden. */
  dueDate: string | null;
  payments: SalesPaymentDto[];
}

export interface ListSalesInvoicesQuery {
  page?: number;
  pageSize?: number;
  status?: SalesInvoiceStatus;
  number?: string;
  customerId?: string;
  salesOrderId?: string;
  from?: string;
  to?: string;
}

export interface CreateSalesInvoiceRequest {
  salesOrderId: string;
  taxRateId?: string | null;
  notes?: string;
  /** ISO 4217; defaults to tenant baseCurrency. */
  currency?: string;
  /** Doc → base rate; required when currency ≠ base. */
  exchangeRate?: number;
  /** Optional ISO date override; otherwise stamped from customer terms on issue. */
  dueDate?: string | null;
}

export interface UpdateSalesInvoiceRequest {
  taxRateId?: string | null;
  notes?: string | null;
  currency?: string;
  exchangeRate?: number;
  dueDate?: string | null;
}

export interface RecordSalesPaymentRequest {
  amount: number;
  notes?: string;
  /** Optional bank account; omit/null debits GL 1001. */
  bankAccountId?: string;
}

export interface PurchasePaymentDto extends TenantScoped {
  id: string;
  purchaseInvoiceId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  paidAt: string;
  notes: string | null;
  /** Bank account used for GL credit; null means default cash 1001. */
  bankAccountId: string | null;
  /** ISO timestamp when soft-reversed; null if still applied. */
  reversedAt: string | null;
}

export interface PurchaseInvoiceLineDto extends TenantScoped {
  id: string;
  purchaseInvoiceId: string;
  purchaseOrderLineId: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface PurchaseInvoiceLineInput {
  purchaseOrderLineId: string;
  quantity: number;
  unitPrice: number;
}

export interface PurchaseInvoiceDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  purchaseOrderId: string;
  status: PurchaseInvoiceStatus;
  totalAmount: number;
  paidAmount: number;
  taxRateId: string | null;
  taxAmount: number;
  netAmount: number;
  currency: string;
  exchangeRate: number;
  notes: string | null;
  issuedAt: string | null;
  /** ISO date YYYY-MM-DD; set on issue from terms unless overridden. */
  dueDate: string | null;
  lines: PurchaseInvoiceLineDto[];
  payments: PurchasePaymentDto[];
}

export interface ListPurchaseInvoicesQuery {
  page?: number;
  pageSize?: number;
  status?: PurchaseInvoiceStatus;
  number?: string;
  vendorId?: string;
  purchaseOrderId?: string;
  from?: string;
  to?: string;
}

export interface CreatePurchaseInvoiceRequest {
  purchaseOrderId: string;
  taxRateId?: string | null;
  notes?: string;
  currency?: string;
  exchangeRate?: number;
  /** Optional ISO date override; otherwise stamped from vendor terms on issue. */
  dueDate?: string | null;
  /**
   * Optional billed lines. When omitted, seeds remaining receivable qty at PO
   * unit price (converted into document currency).
   */
  lines?: PurchaseInvoiceLineInput[];
}

export interface UpdatePurchaseInvoiceRequest {
  taxRateId?: string | null;
  notes?: string | null;
  currency?: string;
  exchangeRate?: number;
  dueDate?: string | null;
  /** When set, replaces all DRAFT invoice lines. */
  lines?: PurchaseInvoiceLineInput[];
}

export interface RecordPurchasePaymentRequest {
  amount: number;
  notes?: string;
  /** Optional bank account; omit/null credits GL 1001. */
  bankAccountId?: string;
}

export interface SalesCreditNotePaymentDto extends TenantScoped {
  id: string;
  salesCreditNoteId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  paidAt: string;
  notes: string | null;
  /** Bank account used for GL credit; null means default cash 1001. */
  bankAccountId: string | null;
}

export interface SalesCreditNoteApplicationDto extends TenantScoped {
  id: string;
  salesCreditNoteId: string;
  salesInvoiceId: string;
  amount: number;
  appliedAt: string;
  reversedAt: string | null;
}

export interface SalesCreditNoteDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  salesReturnId: string;
  salesOrderId: string | null;
  salesInvoiceId: string | null;
  status: SalesCreditNoteStatus;
  totalAmount: number;
  paidAmount: number;
  taxRateId: string | null;
  taxAmount: number;
  netAmount: number;
  currency: string;
  exchangeRate: number;
  notes: string | null;
  issuedAt: string | null;
  payments: SalesCreditNotePaymentDto[];
  applications: SalesCreditNoteApplicationDto[];
}

export interface ListSalesCreditNotesQuery {
  page?: number;
  pageSize?: number;
  status?: SalesCreditNoteStatus;
  number?: string;
  customerId?: string;
  salesReturnId?: string;
  from?: string;
  to?: string;
}

export interface CreateSalesCreditNoteRequest {
  salesReturnId: string;
  taxRateId?: string | null;
  notes?: string;
  currency?: string;
  exchangeRate?: number;
}

export interface UpdateSalesCreditNoteRequest {
  taxRateId?: string | null;
  notes?: string | null;
  currency?: string;
  exchangeRate?: number;
}

export interface RecordSalesCreditNotePaymentRequest {
  amount: number;
  notes?: string;
  /** Optional bank account; omit/null credits GL 1001. */
  bankAccountId?: string;
}

/** Apply open credit-note balance onto an issued sales invoice (no GL). */
export interface ApplySalesCreditNoteRequest {
  salesInvoiceId: string;
  amount: number;
}

export interface PurchaseDebitNotePaymentDto extends TenantScoped {
  id: string;
  purchaseDebitNoteId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  paidAt: string;
  notes: string | null;
  /** Bank account used for GL debit; null means default cash 1001. */
  bankAccountId: string | null;
}

export interface PurchaseDebitNoteApplicationDto extends TenantScoped {
  id: string;
  purchaseDebitNoteId: string;
  purchaseInvoiceId: string;
  amount: number;
  appliedAt: string;
  reversedAt: string | null;
}

export interface PurchaseDebitNoteDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  purchaseReturnId: string;
  purchaseOrderId: string | null;
  purchaseInvoiceId: string | null;
  status: PurchaseDebitNoteStatus;
  totalAmount: number;
  paidAmount: number;
  taxRateId: string | null;
  taxAmount: number;
  netAmount: number;
  currency: string;
  exchangeRate: number;
  notes: string | null;
  issuedAt: string | null;
  payments: PurchaseDebitNotePaymentDto[];
  applications: PurchaseDebitNoteApplicationDto[];
}

export interface ListPurchaseDebitNotesQuery {
  page?: number;
  pageSize?: number;
  status?: PurchaseDebitNoteStatus;
  number?: string;
  vendorId?: string;
  purchaseReturnId?: string;
  from?: string;
  to?: string;
}

export interface CreatePurchaseDebitNoteRequest {
  purchaseReturnId: string;
  taxRateId?: string | null;
  notes?: string;
  currency?: string;
  exchangeRate?: number;
}

export interface UpdatePurchaseDebitNoteRequest {
  taxRateId?: string | null;
  notes?: string | null;
  currency?: string;
  exchangeRate?: number;
}

export interface RecordPurchaseDebitNotePaymentRequest {
  amount: number;
  notes?: string;
  /** Optional bank account; omit/null uses GL 1001. */
  bankAccountId?: string;
}

/** Apply open debit-note balance onto an issued purchase invoice (no GL). */
export interface ApplyPurchaseDebitNoteRequest {
  purchaseInvoiceId: string;
  amount: number;
}

/** Days-past-due buckets for open AR/AP (dueDate; notes fall back to issuedAt). */
export type FinanceAgingBucket = '0_30' | '31_60' | '61_90' | '90_plus';

export type FinanceAgingDocType =
  'sales_invoice' | 'sales_credit_note' | 'purchase_invoice' | 'purchase_debit_note';

export interface FinanceAgingLineDto {
  docType: FinanceAgingDocType;
  id: string;
  number: string;
  /** customerId (AR) or vendorId (AP). */
  partnerId: string;
  status: string;
  issuedAt: string;
  /** ISO date used for aging when present (invoices); null for notes. */
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  openAmount: number;
  /** Days past due (0 when not yet due). */
  daysOutstanding: number;
  bucket: FinanceAgingBucket;
}

export interface FinanceAgingBucketTotalDto {
  bucket: FinanceAgingBucket;
  openAmount: number;
  count: number;
}

export interface FinanceAgingSummaryDto {
  asOf: string;
  buckets: FinanceAgingBucketTotalDto[];
  /** Open documents for the current lines page (buckets/totals remain full-set). */
  lines: FinanceAgingLineDto[];
  /** Pagination meta for `lines` only. */
  linesMeta: PageMeta;
  /**
   * Net open: invoices positive, credit/debit notes negative.
   * Equals sum of line.openAmount (and bucket openAmount totals).
   */
  totalOpenAmount: number;
  /** Sum of open amounts on invoice doc types only (always >= 0). */
  invoiceOpenAmount: number;
  /** Absolute sum of open amounts on credit/debit note doc types (always >= 0). */
  noteOpenAmount: number;
}

export interface FinanceAgingQuery {
  /** ISO datetime, or a date-only string treated as that business date; defaults to now. */
  asOf?: string;
  /** 1-based page for `lines` (buckets/totals ignore paging). */
  page?: number;
  pageSize?: number;
}

export interface CustomerAdvanceApplicationDto extends TenantScoped {
  id: string;
  advanceId: string;
  salesInvoiceId: string;
  amount: number;
  appliedAt: string;
  reversedAt: string | null;
}

export interface CustomerAdvanceDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  salesOrderId: string | null;
  status: CustomerAdvanceStatus;
  amount: number;
  appliedAmount: number;
  currency: string;
  exchangeRate: number;
  bankAccountId: string | null;
  notes: string | null;
  postedAt: string;
  applications: CustomerAdvanceApplicationDto[];
}

export interface ListCustomerAdvancesQuery {
  page?: number;
  pageSize?: number;
  status?: CustomerAdvanceStatus;
  number?: string;
  customerId?: string;
  salesOrderId?: string;
}

export interface CreateCustomerAdvanceRequest {
  customerId: string;
  amount: number;
  salesOrderId?: string | null;
  notes?: string;
  currency?: string;
  exchangeRate?: number;
  /** Optional bank; omit/null debits GL 1001. */
  bankAccountId?: string;
}

export interface ApplyCustomerAdvanceRequest {
  salesInvoiceId: string;
  amount: number;
}

export interface VendorAdvanceApplicationDto extends TenantScoped {
  id: string;
  advanceId: string;
  purchaseInvoiceId: string;
  amount: number;
  appliedAt: string;
  reversedAt: string | null;
}

export interface VendorAdvanceDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  purchaseOrderId: string | null;
  status: VendorAdvanceStatus;
  amount: number;
  appliedAmount: number;
  currency: string;
  exchangeRate: number;
  bankAccountId: string | null;
  notes: string | null;
  postedAt: string;
  applications: VendorAdvanceApplicationDto[];
}

export interface ListVendorAdvancesQuery {
  page?: number;
  pageSize?: number;
  status?: VendorAdvanceStatus;
  number?: string;
  vendorId?: string;
  purchaseOrderId?: string;
}

export interface CreateVendorAdvanceRequest {
  vendorId: string;
  amount: number;
  purchaseOrderId?: string | null;
  notes?: string;
  currency?: string;
  exchangeRate?: number;
  /** Optional bank; omit/null credits GL 1001. */
  bankAccountId?: string;
}

export interface ApplyVendorAdvanceRequest {
  purchaseInvoiceId: string;
  amount: number;
}
