import type {
  LotStatus,
  StockMovementType,
  StockTransferStatus,
  StocktakeStatus,
} from '@silky/common';
import type { TenantScoped } from './common.js';

export interface ItemDto extends TenantScoped {
  id: string;
  sku: string;
  name: string;
  unit: string;
  category: string | null;
  safetyStock: number | null;
  reorderPoint: number | null;
  /** Inventory unit cost used for ship-time COGS. */
  unitCost: number;
  isActive: boolean;
}

export interface CreateItemRequest {
  sku: string;
  name: string;
  unit: string;
  category?: string;
  safetyStock?: number | null;
  reorderPoint?: number | null;
}

/** At least one field required. sku must stay unique within tenant. */
export interface UpdateItemRequest {
  sku?: string;
  name?: string;
  unit?: string;
  category?: string | null;
  safetyStock?: number | null;
  reorderPoint?: number | null;
  isActive?: boolean;
}

export interface WarehouseDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  /** System in-transit warehouse; not usable as SO/PO fulfillment. */
  isTransit: boolean;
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

export interface WarehouseBinDto extends TenantScoped {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  isDefault: boolean;
}

export interface CreateWarehouseBinRequest {
  code: string;
  name: string;
  /** Ignored for create — use set-default endpoint if needed. New bins are non-default. */
  isDefault?: boolean;
}

/** At least one field required. code unique within warehouse. */
export interface UpdateWarehouseBinRequest {
  code?: string;
  name?: string;
}

export interface LotDto extends TenantScoped {
  id: string;
  itemId: string;
  code: string;
  /** YYYY-MM-DD or null. */
  expiryDate: string | null;
  status: LotStatus;
  notes: string | null;
}

export interface CreateLotRequest {
  itemId: string;
  code: string;
  expiryDate?: string | null;
  status?: LotStatus;
  notes?: string | null;
}

/** At least one field required. code unique within item. */
export interface UpdateLotRequest {
  code?: string;
  expiryDate?: string | null;
  status?: LotStatus;
  notes?: string | null;
}

export interface ListLotsQuery {
  itemId?: string;
  status?: LotStatus;
  code?: string;
  deletedOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface StockLevelDto extends TenantScoped {
  id: string;
  itemId: string;
  warehouseId: string;
  binId: string;
  /** Empty string = unlotted pool. */
  lotCode: string;
  /** On-hand physical quantity. */
  quantity: number;
  /** Qty reserved by confirmed sales orders. */
  reservedQuantity: number;
  /** Available to promise: quantity - reservedQuantity. */
  availableQuantity: number;
}

export interface StockMovementDto extends TenantScoped {
  id: string;
  itemId: string;
  warehouseId: string;
  binId: string;
  lotCode: string;
  type: StockMovementType;
  quantity: number;
  referenceType: string | null;
  referenceId: string | null;
  reason: string | null;
  occurredAt: string;
}

export interface ListStockLevelsQuery {
  itemId?: string;
  warehouseId?: string;
  binId?: string;
  lotCode?: string;
  page?: number;
  pageSize?: number;
}

/** Optional warehouseId scopes ATP to one warehouse; omit for tenant-wide sum. */
export interface ListReorderSuggestionsQuery {
  warehouseId?: string;
  page?: number;
  pageSize?: number;
}

export interface ReorderSuggestionDto {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  safetyStock: number | null;
  reorderPoint: number;
  onHandQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  /** Unreceived qty on SUBMITTED / PARTIALLY_RECEIVED POs (warehouse-scoped when filtered). */
  openPurchaseQuantity: number;
  /** availableQuantity + openPurchaseQuantity */
  projectedAvailableQuantity: number;
  /** max(0, reorderPoint - projectedAvailableQuantity) */
  suggestedQuantity: number;
  belowSafety: boolean;
  /** Present only when list query filtered by warehouse. */
  warehouseId?: string;
}

export interface ListStockMovementsQuery {
  page?: number;
  pageSize?: number;
  itemId?: string;
  warehouseId?: string;
  binId?: string;
  lotCode?: string;
  type?: StockMovementType;
  /** ISO datetime; filter occurredAt >= from */
  from?: string;
  /** ISO datetime; filter occurredAt <= to */
  to?: string;
}

/** Signed quantity: >0 increase, <0 decrease; zero is rejected. */
export interface AdjustStockRequest {
  itemId: string;
  warehouseId: string;
  /** Defaults to warehouse DEFAULT bin. */
  binId?: string;
  /** Defaults to '' (unlotted). */
  lotCode?: string;
  quantity: number;
  /** Required audit note for manual adjustments (max 200). */
  reason: string;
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

export interface StocktakeLineDto {
  id: string;
  itemId: string;
  binId: string;
  lotCode: string;
  systemQuantity: number;
  countedQuantity: number | null;
  /** countedQuantity - systemQuantity when counted; else 0. */
  variance: number;
}

export interface StocktakeDto extends TenantScoped {
  id: string;
  number: string;
  warehouseId: string;
  status: StocktakeStatus;
  reason: string | null;
  lines: StocktakeLineDto[];
  postedAt: string | null;
}

export interface ListStocktakesQuery {
  page?: number;
  pageSize?: number;
  status?: StocktakeStatus;
  number?: string;
  warehouseId?: string;
  from?: string;
  to?: string;
}

export interface CreateStocktakeRequest {
  warehouseId: string;
  reason?: string;
  /**
   * When omitted or empty, expand all positive on-hand slices in the warehouse.
   * Each line is item+bin+lot; omit binId to use DEFAULT bin, omit lotCode for ''.
   */
  lines?: Array<{
    itemId: string;
    binId?: string;
    lotCode?: string;
    countedQuantity?: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateStocktakeRequest {
  reason?: string | null;
  lines?: Array<{
    itemId: string;
    binId?: string;
    lotCode?: string;
    countedQuantity?: number;
  }>;
}

export interface StockTransferLineDto {
  id: string;
  itemId: string;
  quantity: number;
  shippedQuantity: number;
  receivedQuantity: number;
}

export interface StockTransferDto extends TenantScoped {
  id: string;
  number: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  status: StockTransferStatus;
  reason: string | null;
  lines: StockTransferLineDto[];
  issuedAt: string | null;
  receivedAt: string | null;
}

export interface ListStockTransfersQuery {
  page?: number;
  pageSize?: number;
  status?: StockTransferStatus;
  number?: string;
  fromWarehouseId?: string;
  toWarehouseId?: string;
  from?: string;
  to?: string;
}

export interface CreateStockTransferRequest {
  fromWarehouseId: string;
  toWarehouseId: string;
  reason?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
  }>;
}

/** DRAFT only. At least one field required; if lines provided must be non-empty (full replace). */
export interface UpdateStockTransferRequest {
  fromWarehouseId?: string;
  toWarehouseId?: string;
  reason?: string | null;
  lines?: Array<{
    itemId: string;
    quantity: number;
  }>;
}

export interface ReceiveStockTransferRequest {
  /** Omit to receive all remaining shipped qty. */
  lines?: Array<{
    lineId: string;
    quantity: number;
  }>;
}
