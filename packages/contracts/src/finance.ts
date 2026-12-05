import type { PurchaseInvoiceStatus, SalesInvoiceStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface SalesPaymentDto extends TenantScoped {
  id: string;
  salesInvoiceId: string;
  amount: number;
  paidAt: string;
  notes: string | null;
}

export interface SalesInvoiceDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  salesOrderId: string;
  status: SalesInvoiceStatus;
  totalAmount: number;
  paidAmount: number;
  notes: string | null;
  issuedAt: string | null;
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
  notes?: string;
}

export interface UpdateSalesInvoiceRequest {
  notes?: string | null;
}

export interface RecordSalesPaymentRequest {
  amount: number;
  notes?: string;
}

export interface PurchasePaymentDto extends TenantScoped {
  id: string;
  purchaseInvoiceId: string;
  amount: number;
  paidAt: string;
  notes: string | null;
}

export interface PurchaseInvoiceDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  purchaseOrderId: string;
  status: PurchaseInvoiceStatus;
  totalAmount: number;
  paidAmount: number;
  notes: string | null;
  issuedAt: string | null;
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
  notes?: string;
}

export interface UpdatePurchaseInvoiceRequest {
  notes?: string | null;
}

export interface RecordPurchasePaymentRequest {
  amount: number;
  notes?: string;
}
