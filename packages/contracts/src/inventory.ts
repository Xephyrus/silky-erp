import type { StockMovementType } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface ItemDto extends TenantScoped {
  id: string;
  sku: string;
  name: string;
  unit: string;
  isActive: boolean;
}

export interface CreateItemRequest {
  sku: string;
  name: string;
  unit: string;
}

/** At least one field required. sku must stay unique within tenant. */
export interface UpdateItemRequest {
  sku?: string;
  name?: string;
  unit?: string;
  isActive?: boolean;
}

export interface WarehouseDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
}

export interface CreateWarehouseRequest {
  code: string;
  name: string;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateWarehouseRequest {
  code?: string;
  name?: string;
}

export interface StockLevelDto extends TenantScoped {
  id: string;
  itemId: string;
  warehouseId: string;
  quantity: number;
}

export interface StockMovementDto extends TenantScoped {
  id: string;
  itemId: string;
  warehouseId: string;
  type: StockMovementType;
  quantity: number;
  referenceType: string | null;
  referenceId: string | null;
  occurredAt: string;
}

/** Signed quantity: >0 increase, <0 decrease; zero is rejected. */
export interface AdjustStockRequest {
  itemId: string;
  warehouseId: string;
  quantity: number;
}

export interface TransferStockRequest {
  itemId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
}

export interface TransferStockResult {
  from: StockLevelDto;
  to: StockLevelDto;
}
