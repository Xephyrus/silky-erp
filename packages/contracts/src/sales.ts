import type {
  SalesOrderStatus,
  SalesQuoteStatus,
  SalesReturnStatus,
} from '@silky/common';
import type { TenantScoped } from './common.js';

export interface CustomerDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
}

export interface CreateCustomerRequest {
  code: string;
  name: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  address?: string;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateCustomerRequest {
  code?: string;
  name?: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  address?: string | null;
}

export interface SalesOrderLineDto {
  id: string;
  itemId: string;
  quantity: number;
  shippedQuantity: number;
  unitPrice: number;
}

export interface SalesOrderDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  /** Set on confirm; ship/unship must use the same warehouse. */
  warehouseId: string | null;
  status: SalesOrderStatus;
  lines: SalesOrderLineDto[];
  orderedAt: string | null;
  /** Non-cancelled purchase orders created from this SO shortage flow. */
  linkedPurchaseOrderIds: string[];
}

export interface SalesOrderPurchaseShortageLineDto {
  itemId: string;
  salesOrderLineId: string | null;
  openQuantity: number;
  availableQuantity: number;
  coveredByPoQuantity: number;
  shortageQuantity: number;
}

export interface SalesOrderPurchaseShortageDto {
  salesOrderId: string;
  warehouseId: string;
  lines: SalesOrderPurchaseShortageLineDto[];
}

/** Create a DRAFT PO covering ATP shortage on a DRAFT sales order. */
export interface CreateSalesOrderPurchaseRequest {
  vendorId: string;
  warehouseId: string;
  /** Omit to purchase full remaining shortage for every short item. */
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice?: number;
  }>;
}

export interface ListSalesOrdersQuery {
  page?: number;
  pageSize?: number;
  status?: SalesOrderStatus;
  number?: string;
  customerId?: string;
  /** ISO datetime; filter createdAt >= from */
  from?: string;
  /** ISO datetime; filter createdAt <= to */
  to?: string;
}

export interface CreateSalesOrderRequest {
  customerId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateSalesOrderRequest {
  customerId?: string;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** Confirm DRAFT → CONFIRMED and reserve open qty at warehouse. */
export interface ConfirmSalesOrderRequest {
  warehouseId: string;
}

/** Created orders start as DRAFT; call confirm before ship. */
export interface ShipSalesOrderRequest {
  warehouseId: string;
  /**
   * Omit to ship remaining quantity on every line.
   * Omit binId/lotCode on a line to FIFO-deplete across slices in the warehouse.
   */
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
  }>;
}

/** Reverse a prior ship; omit lines to unship all shipped qty. */
export interface UnshipSalesOrderRequest {
  warehouseId: string;
  /** Defaults to DEFAULT bin / '' unless overridden; omit bin/lot → FIFO reverse not supported — use explicit or defaults. */
  binId?: string;
  lotCode?: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
  }>;
}

export interface SalesReturnLineDto {
  id: string;
  itemId: string;
  quantity: number;
  receivedQuantity: number;
  unitPrice: number;
  salesOrderLineId: string | null;
}

export interface SalesReturnDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  salesOrderId: string | null;
  warehouseId: string | null;
  status: SalesReturnStatus;
  reason: string | null;
  lines: SalesReturnLineDto[];
  receivedAt: string | null;
}

export interface ListSalesReturnsQuery {
  page?: number;
  pageSize?: number;
  status?: SalesReturnStatus;
  number?: string;
  customerId?: string;
  salesOrderId?: string;
  from?: string;
  to?: string;
}

export interface CreateSalesReturnRequest {
  customerId: string;
  salesOrderId?: string;
  reason?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
    salesOrderLineId?: string;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateSalesReturnRequest {
  customerId?: string;
  salesOrderId?: string | null;
  reason?: string | null;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
    salesOrderLineId?: string;
  }>;
}

/** Confirm DRAFT → CONFIRMED and lock warehouse. */
export interface ConfirmSalesReturnRequest {
  warehouseId: string;
}

/** Receive remaining or selected return qty (INBOUND). Warehouse must match confirm. */
export interface ReceiveSalesReturnRequest {
  warehouseId: string;
  binId?: string;
  lotCode?: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
  }>;
}

export interface SalesQuoteLineDto {
  id: string;
  itemId: string;
  quantity: number;
  unitPrice: number;
}

export interface SalesQuoteDto extends TenantScoped {
  id: string;
  number: string;
  customerId: string;
  status: SalesQuoteStatus;
  notes: string | null;
  validUntil: string | null;
  salesOrderId: string | null;
  lines: SalesQuoteLineDto[];
  sentAt: string | null;
  acceptedAt: string | null;
}

export interface ListSalesQuotesQuery {
  page?: number;
  pageSize?: number;
  status?: SalesQuoteStatus;
  number?: string;
  customerId?: string;
  from?: string;
  to?: string;
}

export interface CreateSalesQuoteRequest {
  customerId: string;
  notes?: string;
  validUntil?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateSalesQuoteRequest {
  customerId?: string;
  notes?: string | null;
  validUntil?: string | null;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** Convert ACCEPTED quote → DRAFT sales order; returns updated quote with salesOrderId. */
export interface ConvertSalesQuoteResult {
  quote: SalesQuoteDto;
  salesOrder: SalesOrderDto;
}
