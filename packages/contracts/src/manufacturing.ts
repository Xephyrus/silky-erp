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
  /** Reported actual minutes when DONE; null while PENDING. */
  actualMinutes: number | null;
  /** Employee who reported the step; null if anonymous. */
  employeeId: string | null;
  /** Business date when reported DONE. */
  completedAt: string | null;
  /** Capacity-schedule planned date; null if unscheduled. */
  scheduledDate: string | null;
  /**
   * Labor amount capitalized on report:
   * ((actualMinutes ?? plannedMinutes)/60) × laborRatePerHour.
   */
  laborAmount: number;
  status: WorkOrderOperationStatus;
}

/** Optional body when marking a WO operation DONE. */
export interface CompleteWorkOrderOperationRequest {
  /** Defaults to planned minutes when omitted. */
  actualMinutes?: number;
  /** When set, hours feed payroll production pay for that employee. */
  employeeId?: string;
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
  /** Available capacity minutes per calendar day (default 480). */
  capacityMinutesPerDay: number;
}

export interface CreateWorkCenterRequest {
  code: string;
  name: string;
  isActive?: boolean;
  laborRatePerHour?: number;
  capacityMinutesPerDay?: number;
}

/** At least one field required. */
export interface UpdateWorkCenterRequest {
  code?: string;
  name?: string;
  isActive?: boolean;
  laborRatePerHour?: number;
  capacityMinutesPerDay?: number;
}

export interface CapacityLoadQuery {
  /** Planning horizon in days; default 7. */
  horizonDays?: number;
  /** When set, only firm WOs in this warehouse contribute load. */
  warehouseId?: string;
}

export interface CapacityLoadOperationDto {
  workOrderId: string;
  workOrderNumber: string;
  operationId: string;
  sequence: number;
  name: string;
  plannedMinutes: number;
  scheduledDate: string | null;
}

export interface CapacityScheduleRequest {
  /** First calendar day to pack (YYYY-MM-DD); default business today. */
  startDate?: string;
  /** Planning horizon in days; default 7. */
  horizonDays?: number;
  /** When set, only firm WOs in this warehouse are scheduled. */
  warehouseId?: string;
}

export interface CapacityScheduleOperationDto {
  workOrderId: string;
  workOrderNumber: string;
  operationId: string;
  workCenterId: string;
  workCenterCode: string;
  sequence: number;
  name: string;
  plannedMinutes: number;
  scheduledDate: string | null;
}

export interface CapacityScheduleDto {
  startDate: string;
  horizonDays: number;
  warehouseId: string | null;
  scheduledCount: number;
  /** PENDING firm ops that did not fit in the horizon. */
  unscheduledCount: number;
  operations: CapacityScheduleOperationDto[];
}

export interface CapacityCalendarQuery {
  /** First day of the calendar window (YYYY-MM-DD); default business today. */
  startDate?: string;
  horizonDays?: number;
  warehouseId?: string;
}

export interface CapacityCalendarOperationDto {
  workOrderId: string;
  workOrderNumber: string;
  operationId: string;
  sequence: number;
  name: string;
  plannedMinutes: number;
  scheduledDate: string | null;
}

export interface CapacityCalendarCenterDto {
  workCenterId: string;
  workCenterCode: string;
  workCenterName: string;
  capacityMinutesPerDay: number;
  loadMinutes: number;
  utilization: number;
  operations: CapacityCalendarOperationDto[];
}

export interface CapacityCalendarDayDto {
  date: string;
  centers: CapacityCalendarCenterDto[];
}

export interface CapacityCalendarDto {
  startDate: string;
  horizonDays: number;
  warehouseId: string | null;
  days: CapacityCalendarDayDto[];
  /** Firm PENDING ops with null scheduledDate or date outside the window. */
  unscheduled: (CapacityCalendarOperationDto & {
    workCenterId: string;
    workCenterCode: string;
  })[];
}

export interface CapacityLoadRowDto {
  workCenterId: string;
  workCenterCode: string;
  workCenterName: string;
  capacityMinutesPerDay: number;
  horizonDays: number;
  /** capacityMinutesPerDay × horizonDays */
  capacityMinutes: number;
  /** Sum of PENDING op planned minutes on firm WOs. */
  loadMinutes: number;
  /** loadMinutes / capacityMinutes; 0 when capacity is 0. */
  utilization: number;
  operations: CapacityLoadOperationDto[];
}

export interface CapacityLoadDto {
  horizonDays: number;
  warehouseId: string | null;
  rows: CapacityLoadRowDto[];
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
