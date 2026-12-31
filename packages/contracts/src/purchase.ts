import type { PurchaseOrderStatus, PurchaseReturnStatus, PurchaseRfqStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface VendorDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
  /** Net N days; null/0 = due on invoice issue date. */
  paymentTermsDays: number | null;
}

export interface CreateVendorRequest {
  code: string;
  name: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  address?: string;
  paymentTermsDays?: number | null;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateVendorRequest {
  code?: string;
  name?: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  address?: string | null;
  paymentTermsDays?: number | null;
}

export interface PurchaseOrderLineDto {
  id: string;
  itemId: string;
  quantity: number;
  receivedQuantity: number;
  unitPrice: number;
  salesOrderLineId: string | null;
}

export interface PurchaseOrderDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  /** Set when created from a sales-order shortage flow. */
  salesOrderId: string | null;
  /** Set when PO tracks subcontract processing fee (no stock receive). */
  subcontractOrderId: string | null;
  /** Locked on first receive; subsequent receive/unreceive must match. */
  warehouseId: string | null;
  status: PurchaseOrderStatus;
  lines: PurchaseOrderLineDto[];
  orderedAt: string | null;
}

export interface ListPurchaseOrdersQuery {
  page?: number;
  pageSize?: number;
  status?: PurchaseOrderStatus;
  number?: string;
  vendorId?: string;
  salesOrderId?: string;
  /** ISO datetime; filter createdAt >= from */
  from?: string;
  /** ISO datetime; filter createdAt <= to */
  to?: string;
}

export interface CreatePurchaseOrderRequest {
  vendorId: string;
  /** Optional planning/fulfillment warehouse (e.g. MRP). Locked on first receive if unset. */
  warehouseId?: string | null;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdatePurchaseOrderRequest {
  vendorId?: string;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export interface PurchaseRfqLineDto {
  id: string;
  itemId: string;
  quantity: number;
  unitPrice: number;
}

export interface PurchaseRfqDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  status: PurchaseRfqStatus;
  notes: string | null;
  validUntil: string | null;
  purchaseOrderId: string | null;
  lines: PurchaseRfqLineDto[];
  sentAt: string | null;
  acceptedAt: string | null;
}

export interface ListPurchaseRfqsQuery {
  page?: number;
  pageSize?: number;
  status?: PurchaseRfqStatus;
  number?: string;
  vendorId?: string;
  from?: string;
  to?: string;
}

export interface CreatePurchaseRfqRequest {
  vendorId: string;
  notes?: string;
  validUntil?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdatePurchaseRfqRequest {
  vendorId?: string;
  notes?: string | null;
  validUntil?: string | null;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** Convert ACCEPTED RFQ → DRAFT purchase order; returns updated RFQ with purchaseOrderId. */
export interface ConvertPurchaseRfqResult {
  rfq: PurchaseRfqDto;
  purchaseOrder: PurchaseOrderDto;
}

/** Created orders start as DRAFT; call submit before receive. */
export type LandedCostAllocationBasis = 'VALUE' | 'QUANTITY';

export interface ReceivePurchaseOrderRequest {
  warehouseId: string;
  /** Defaults to warehouse DEFAULT bin for all lines unless overridden. */
  binId?: string;
  /** Defaults to '' (unlotted) unless overridden per line. */
  lotCode?: string;
  /** Omit to receive remaining quantity on every line. */
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
    /** Required when line item is serialTracked; length must equal quantity. */
    serialNumbers?: string[];
  }>;
  /**
   * Optional freight cost in base currency allocated across the lines received
   * in this call. It is blended into the item's moving-average unit cost only;
   * PO prices and AP amounts are unchanged.
   */
  freightAmount?: number;
  /** Optional miscellaneous cost in base currency allocated like freightAmount. */
  otherCostAmount?: number;
  /** Allocation weight; defaults to VALUE (receipt quantity × PO unitPrice). */
  landedCostAllocation?: LandedCostAllocationBasis;
}

/** Reverse a prior receive; omit lines to unreceive all received qty. */
export interface UnreceivePurchaseOrderRequest {
  warehouseId: string;
  /** Defaults to warehouse DEFAULT bin / '' lot unless overridden. */
  binId?: string;
  lotCode?: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
    /** Required when line item is serialTracked; voids matching AVAILABLE SNs. */
    serialNumbers?: string[];
  }>;
}

export interface PurchaseReturnLineDto {
  id: string;
  itemId: string;
  quantity: number;
  returnedQuantity: number;
  unitPrice: number;
  purchaseOrderLineId: string | null;
}

export interface PurchaseReturnDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  purchaseOrderId: string | null;
  warehouseId: string | null;
  status: PurchaseReturnStatus;
  reason: string | null;
  lines: PurchaseReturnLineDto[];
  returnedAt: string | null;
}

export interface ListPurchaseReturnsQuery {
  page?: number;
  pageSize?: number;
  status?: PurchaseReturnStatus;
  number?: string;
  vendorId?: string;
  purchaseOrderId?: string;
  from?: string;
  to?: string;
}

export interface CreatePurchaseReturnRequest {
  vendorId: string;
  purchaseOrderId?: string;
  reason?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
    purchaseOrderLineId?: string;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdatePurchaseReturnRequest {
  vendorId?: string;
  purchaseOrderId?: string | null;
  reason?: string | null;
  lines?: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
    purchaseOrderLineId?: string;
  }>;
}

/** Post remaining or selected return qty against warehouse (OUTBOUND). */
export interface PostPurchaseReturnRequest {
  warehouseId: string;
  /** Omit binId/lotCode → FIFO deplete across slices. */
  binId?: string;
  lotCode?: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
    binId?: string;
    lotCode?: string;
    /**
     * Required when item.serialTracked: length must equal quantity.
     * Voids AVAILABLE codes (hard delete) so the same code can re-enter later.
     */
    serialNumbers?: string[];
  }>;
}

/** Reverse a prior return post; omit lines to unreturn all returned qty. */
export type UnreturnPurchaseReturnRequest = PostPurchaseReturnRequest;
