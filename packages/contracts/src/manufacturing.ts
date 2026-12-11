import type {
  BomExplosionMode,
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';
import type { PurchaseOrderDto } from './purchase.js';

export interface BomLineDto {
  id: string;
  componentItemId: string;
  quantity: number;
}

export interface BomDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  itemId: string;
  outputQuantity: number;
  isActive: boolean;
  /** Default LEAF; STOP_AT_MAKE stops explode on make-parts with an active BOM. */
  explosionMode: BomExplosionMode;
  lines: BomLineDto[];
}

export interface BomLineInput {
  componentItemId: string;
  quantity: number;
}

export interface CreateBomRequest {
  code: string;
  name: string;
  itemId: string;
  outputQuantity?: number;
  isActive?: boolean;
  explosionMode?: BomExplosionMode;
  lines: BomLineInput[];
}

/** At least one field required. */
export interface UpdateBomRequest {
  code?: string;
  name?: string;
  itemId?: string;
  outputQuantity?: number;
  isActive?: boolean;
  explosionMode?: BomExplosionMode;
  lines?: BomLineInput[];
}

export interface WorkOrderLineDto {
  id: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
}

export interface WorkOrderOperationDto {
  id: string;
  sequence: number;
  workCenterId: string;
  workCenterCode: string;
  name: string;
  setupMinutes: number;
  runMinutesPerUnit: number;
  /** Snapshot of work-center labor rate at WO create/update. */
  laborRatePerHour: number;
  /** Planned minutes for this WO qty: setup + run × plannedQuantity. */
  plannedMinutes: number;
  /** Standard labor amount: (plannedMinutes/60) × laborRatePerHour. */
  laborAmount: number;
  status: WorkOrderOperationStatus;
}

export interface WorkOrderDto extends TenantScoped {
  id: string;
  number: string;
  itemId: string;
  bomId: string;
  warehouseId: string;
  salesOrderId: string | null;
  salesOrderLineId: string | null;
  status: WorkOrderStatus;
  plannedQuantity: number;
  completedQuantity: number;
  /** Capitalized material cost currently in WIP (1403). */
  wipAmount: number;
  notes: string | null;
  lines: WorkOrderLineDto[];
  /** Snapshot from active routing for the FG (may be empty). */
  operations: WorkOrderOperationDto[];
}

export interface WorkCenterDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  /** Standard labor rate (currency / hour); 0 skips labor GL on op report. */
  laborRatePerHour: number;
}

export interface CreateWorkCenterRequest {
  code: string;
  name: string;
  isActive?: boolean;
  laborRatePerHour?: number;
}

/** At least one field required. */
export interface UpdateWorkCenterRequest {
  code?: string;
  name?: string;
  isActive?: boolean;
  laborRatePerHour?: number;
}

export interface RoutingOperationDto {
  id: string;
  sequence: number;
  workCenterId: string;
  name: string;
  setupMinutes: number;
  runMinutesPerUnit: number;
}

export interface RoutingOperationInput {
  sequence: number;
  workCenterId: string;
  name: string;
  setupMinutes?: number;
  runMinutesPerUnit?: number;
}

export interface RoutingDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  itemId: string;
  isActive: boolean;
  operations: RoutingOperationDto[];
}

export interface CreateRoutingRequest {
  code: string;
  name: string;
  itemId: string;
  isActive?: boolean;
  operations: RoutingOperationInput[];
}

/** At least one field required. */
export interface UpdateRoutingRequest {
  code?: string;
  name?: string;
  itemId?: string;
  isActive?: boolean;
  operations?: RoutingOperationInput[];
}

export interface CreateWorkOrderRequest {
  bomId: string;
  warehouseId: string;
  plannedQuantity: number;
  /** Peg to a firm SO line (requires salesOrderId). */
  salesOrderId?: string | null;
  salesOrderLineId?: string | null;
  notes?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateWorkOrderRequest {
  bomId?: string;
  warehouseId?: string;
  plannedQuantity?: number;
  salesOrderId?: string | null;
  salesOrderLineId?: string | null;
  notes?: string | null;
}

export interface IssueWorkOrderLineRequest {
  workOrderLineId: string;
  quantity: number;
}

export interface IssueWorkOrderRequest {
  lines: IssueWorkOrderLineRequest[];
}

export interface CompleteWorkOrderRequest {
  quantity: number;
  /**
   * When true, auto-issue component shortfall to cover
   * required * completedAfter / planned before FG receipt (backflush).
   */
  backflush?: boolean;
}

export interface ListWorkOrdersQuery extends PageQuery {
  status?: WorkOrderStatus;
  itemId?: string;
  warehouseId?: string;
}

/** Prefer bomId; otherwise itemId must have an active BOM. */
export interface MrpNetRequirementsRequest {
  bomId?: string;
  itemId?: string;
  quantity: number;
  warehouseId: string;
}

export interface MrpNetRequirementLineDto {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  grossQuantity: number;
  availableQuantity: number;
  openPurchaseQuantity: number;
  netQuantity: number;
}

export interface MrpNetRequirementsDto {
  bomId: string;
  itemId: string;
  warehouseId: string;
  quantity: number;
  lines: MrpNetRequirementLineDto[];
}

/** Warehouse demand from open WO remaining issue + open SO unshipped explode. */
export interface MrpDemandNetRequirementsRequest {
  warehouseId: string;
  /** Default true. RELEASED/IN_PROGRESS WO remaining required−issued. */
  includeWorkOrders?: boolean;
  /** Default true. CONFIRMED/PARTIALLY_SHIPPED SO unshipped (BOM explode when active). */
  includeSalesOrders?: boolean;
}

export interface MrpDemandNetRequirementLineDto extends MrpNetRequirementLineDto {
  /** True when item has an active BOM (make-part; skip when creating DRAFT PO). */
  hasActiveBom: boolean;
}

export interface MrpDemandNetRequirementsDto {
  warehouseId: string;
  includeWorkOrders: boolean;
  includeSalesOrders: boolean;
  workOrderCount: number;
  salesOrderCount: number;
  lines: MrpDemandNetRequirementLineDto[];
}

export interface CreateMrpPurchaseOrderRequest {
  vendorId: string;
  /** Planning warehouse from the MRP run; stamped on the DRAFT PO as open supply. */
  warehouseId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/** Create DRAFT PO; lines with an active BOM are skipped (make in-house). */
export interface CreateMrpPurchaseOrderResultDto {
  purchaseOrder: PurchaseOrderDto;
  skippedMakePartItemIds: string[];
}
