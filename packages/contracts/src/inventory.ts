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

export interface WarehouseDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
}

export interface CreateWarehouseRequest {
  code: string;
  name: string;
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
