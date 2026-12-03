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

export interface CreateSalesOrderRequest {
  customerId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export interface ShipSalesOrderRequest {
  warehouseId: string;
  /** Omit to ship remaining quantity on every line. */
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}
