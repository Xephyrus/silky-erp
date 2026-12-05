import type { SalesOrderStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface CustomerDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
}

export interface CreateCustomerRequest {
  code: string;
  name: string;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateCustomerRequest {
  code?: string;
  name?: string;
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
  status: SalesOrderStatus;
  lines: SalesOrderLineDto[];
  orderedAt: string | null;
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

/** Created orders start as DRAFT; call confirm before ship. */
export interface ShipSalesOrderRequest {
  warehouseId: string;
  /** Omit to ship remaining quantity on every line. */
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}

/** Reverse a prior ship; omit lines to unship all shipped qty. */
export interface UnshipSalesOrderRequest {
  warehouseId: string;
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}
