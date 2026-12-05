import type { PurchaseOrderStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface VendorDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
}

export interface CreateVendorRequest {
  code: string;
  name: string;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateVendorRequest {
  code?: string;
  name?: string;
}

export interface PurchaseOrderLineDto {
  id: string;
  itemId: string;
  quantity: number;
  receivedQuantity: number;
  unitPrice: number;
}

export interface PurchaseOrderDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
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
  /** ISO datetime; filter createdAt >= from */
  from?: string;
  /** ISO datetime; filter createdAt <= to */
  to?: string;
}

export interface CreatePurchaseOrderRequest {
  vendorId: string;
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

/** Created orders start as DRAFT; call submit before receive. */
export interface ReceivePurchaseOrderRequest {
  warehouseId: string;
  /** Omit to receive remaining quantity on every line. */
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}

/** Reverse a prior receive; omit lines to unreceive all received qty. */
export interface UnreceivePurchaseOrderRequest {
  warehouseId: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}
