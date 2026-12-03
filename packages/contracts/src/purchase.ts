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

export interface CreatePurchaseOrderRequest {
  vendorId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export interface ReceivePurchaseOrderRequest {
  warehouseId: string;
  /** Omit to receive remaining quantity on every line. */
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}
