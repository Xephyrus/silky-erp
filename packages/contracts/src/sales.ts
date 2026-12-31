import type { SalesOrderStatus, SalesQuoteStatus, SalesReturnStatus } from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

export interface CustomerDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
  priceListId: string | null;
  /** Null = unlimited. */
  creditLimit: number | null;
  /** Net N days; null/0 = due on invoice issue date. */
  paymentTermsDays: number | null;
}

export interface CreateCustomerRequest {
  code: string;
  name: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  address?: string;
  priceListId?: string | null;
  creditLimit?: number | null;
  paymentTermsDays?: number | null;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateCustomerRequest {
  code?: string;
  name?: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  address?: string | null;
  priceListId?: string | null;
  creditLimit?: number | null;
  paymentTermsDays?: number | null;
}

export interface PriceListLineDto {
  id: string;
  itemId: string;
  unitPrice: number;
}

export interface PriceListDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  lines: PriceListLineDto[];
}

export type ListPriceListsQuery = PageQuery;

export interface CreatePriceListRequest {
  code: string;
  name: string;
  isDefault?: boolean;
  isActive?: boolean;
  lines?: Array<{
    itemId: string;
    unitPrice: number;
  }>;
}

/** At least one field required. */
export interface UpdatePriceListRequest {
  code?: string;
  name?: string;
  isDefault?: boolean;
  isActive?: boolean;
  /** Full replace when provided (may be empty to clear lines). */
  lines?: Array<{
    itemId: string;
    unitPrice: number;
  }>;
}

export type ResolveSalesPriceSource = 'customer' | 'default' | null;

export interface ResolveSalesPriceRequest {
  customerId: string;
  itemId: string;
}

export interface ResolveSalesPriceDto {
  customerId: string;
  itemId: string;
  unitPrice: number | null;
  source: ResolveSalesPriceSource;
  priceListId: string | null;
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
    /** Omit to resolve from customer/default price list. */
    unitPrice?: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateSalesOrderRequest {
  customerId?: string;
  lines?: Array<{
    itemId: string;
    quantity: number;
    /** Omit to resolve from customer/default price list. */
    unitPrice?: number;
  }>;
}

/** Submit DRAFT → PENDING_APPROVAL (stores warehouse; reserve on approve). */
export interface SubmitSalesOrderRequest {
  warehouseId: string;
}

/** @deprecated Prefer submit + approval; kept for type compatibility. */
export type ConfirmSalesOrderRequest = SubmitSalesOrderRequest;

/** Created orders start as DRAFT; submit→approve before ship. */
export interface ShipSalesOrderRequest {
  warehouseId: string;
  /**
   * Omit to ship remaining quantity on every line.
   * Confirm/approve reserves warehouse-FIFO; ship always releases that soft
   * reserve FIFO. Optional binId/lotCode only selects the physical outbound
   * slice (omit both to FIFO-deplete on-hand across slices).
   */
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
    /** Required when line item is serialTracked; length must equal quantity. */
    serialNumbers?: string[];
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
    /** Required when line item is serialTracked; restores CONSUMED → AVAILABLE. */
    serialNumbers?: string[];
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

/** Submit DRAFT → PENDING_APPROVAL (stores warehouse; confirm on approve). */
export interface SubmitSalesReturnRequest {
  warehouseId: string;
}

/** @deprecated Prefer submit + approval. */
export type ConfirmSalesReturnRequest = SubmitSalesReturnRequest;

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
    /**
     * Required when item.serialTracked: CONSUMED codes to restore (length === qty).
     */
    serialNumbers?: string[];
  }>;
}

/** Reverse a prior sales-return receive; omit lines to unreceive all received qty. */
export type UnreceiveSalesReturnRequest = ReceiveSalesReturnRequest;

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
    /** Omit to resolve from customer/default price list. */
    unitPrice?: number;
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
    /** Omit to resolve from customer/default price list. */
    unitPrice?: number;
  }>;
}

/** Convert ACCEPTED quote → DRAFT sales order; returns updated quote with salesOrderId. */
export interface ConvertSalesQuoteResult {
  quote: SalesQuoteDto;
  salesOrder: SalesOrderDto;
}
