import type {
  BomExplosionMode,
  SubcontractOrderStatus,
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

export type ListBomsQuery = PageQuery;

export interface WorkOrderLineDto {
  id: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
  /** Material WIP capitalized for issued qty (snapshotted on issue). */
  issuedWipAmount: number;
  /** Soft kit-lock reservation against warehouse ATP. */
  reservedQuantity: number;
}

/** One calendar-day slice of a capacity-scheduled operation. */
export interface CapacityScheduleSegmentDto {
  date: string;
  minutes: number;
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
  /** Capacity-schedule first segment date; null if unscheduled. */
  scheduledDate: string | null;
  /** Last segment date when split across days; null if unscheduled. */
  scheduledEndDate: string | null;
  /** Day slices when scheduled (null if unscheduled). */
  scheduledSegments: CapacityScheduleSegmentDto[] | null;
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
  /** Scraped FG qty written off from WIP (no FG inbound). */
  scrapedQuantity: number;
  /** Capitalized material cost currently in WIP (1403). */
  wipAmount: number;
  /** Cumulative WIP released into FG on complete (uncomplete snapshot). */
  completedCostAmount: number;
  /** Quantity covered by reversible complete cost layers (legacy events excluded). */
  completedCostQuantity: number;
  /** Cumulative WIP written off on scrap (unscrap snapshot). */
  scrapedCostAmount: number;
  /** Quantity covered by reversible scrap cost layers (legacy events excluded). */
  scrapedCostQuantity: number;
  notes: string | null;
  /** Optional promised finish date (YYYY-MM-DD); BACKWARD APS anchor. */
  dueDate: string | null;
  /**
   * Soft kit-lock intent. True after kit-lock until unlock/cancel/complete;
   * unissue re-reserves returned qty while this flag stays set.
   */
  kitLocked: boolean;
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
  /** Extra minutes between consecutive different-WO ops when scheduling. */
  changeoverMinutes: number;
}

export type ListWorkCentersQuery = PageQuery;

export interface CreateWorkCenterRequest {
  code: string;
  name: string;
  isActive?: boolean;
  laborRatePerHour?: number;
  capacityMinutesPerDay?: number;
  changeoverMinutes?: number;
}

/** At least one field required. */
export interface UpdateWorkCenterRequest {
  code?: string;
  name?: string;
  isActive?: boolean;
  laborRatePerHour?: number;
  capacityMinutesPerDay?: number;
  changeoverMinutes?: number;
}

/** Literal `*` means any finished good (changeover matrix wildcard). */
export type ChangeoverItemKey = string;

export interface WorkCenterChangeoverRuleDto extends TenantScoped {
  id: string;
  workCenterId: string;
  /** Previous WO FG item id, or `*`. */
  fromItemId: ChangeoverItemKey;
  /** Next WO FG item id, or `*`. */
  toItemId: ChangeoverItemKey;
  minutes: number;
}

export interface CreateWorkCenterChangeoverRuleRequest {
  fromItemId: ChangeoverItemKey;
  toItemId: ChangeoverItemKey;
  minutes: number;
}

/** At least one field required. */
export interface UpdateWorkCenterChangeoverRuleRequest {
  fromItemId?: ChangeoverItemKey;
  toItemId?: ChangeoverItemKey;
  minutes?: number;
}

export interface WorkOrderKitLineDto {
  workOrderLineId: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
  remainingQuantity: number;
  /** Soft kit-lock reservation on this line. */
  reservedQuantity: number;
  /**
   * Covering qty for readiness: warehouse free ATP + this line's reserved.
   */
  availableQuantity: number;
  shortfallQuantity: number;
  ready: boolean;
}

export interface WorkOrderKitStatusDto {
  workOrderId: string;
  warehouseId: string;
  ready: boolean;
  /**
   * True when WO `kitLocked` is set or any line still has reservedQuantity > 0.
   */
  locked: boolean;
  lines: WorkOrderKitLineDto[];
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
  scheduledEndDate: string | null;
  scheduledSegments: CapacityScheduleSegmentDto[] | null;
}

export interface CapacityScheduleRequest {
  /** First calendar day to pack (YYYY-MM-DD); default business today. */
  startDate?: string;
  /** Planning horizon in days; default 7. */
  horizonDays?: number;
  /** When set, only firm WOs in this warehouse are scheduled. */
  warehouseId?: string;
  /** FORWARD (default) or BACKWARD from WO dueDate / horizon end. */
  mode?: 'FORWARD' | 'BACKWARD';
  /** Split ops across days (default true). false = whole-op / overload day. */
  allowSplit?: boolean;
  /**
   * WO packing order heuristic (default SEQUENCE).
   * Ignored when optimizeBest is true (all three are tried).
   */
  objective?: 'SEQUENCE' | 'DUE_DATE' | 'MIN_CHANGEOVER';
  /**
   * Try SEQUENCE/DUE_DATE/MIN_CHANGEOVER and keep the lowest score
   * (unscheduled×1e6 + tardinessDays×1e3 + changeoverMinutes).
   */
  optimizeBest?: boolean;
}

export interface CapacityScheduleMetricsDto {
  unscheduledCount: number;
  tardinessDays: number;
  changeoverMinutes: number;
  score: number;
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
  scheduledEndDate: string | null;
  scheduledSegments: CapacityScheduleSegmentDto[] | null;
  /** Minutes added when packing after a different WO on the same WC. */
  changeoverMinutesApplied: number;
}

export interface CapacityScheduleDto {
  startDate: string;
  horizonDays: number;
  warehouseId: string | null;
  mode: 'FORWARD' | 'BACKWARD';
  allowSplit: boolean;
  /** Winning / requested WO-order objective. */
  objective: 'SEQUENCE' | 'DUE_DATE' | 'MIN_CHANGEOVER';
  optimizeBest: boolean;
  scheduledCount: number;
  /** PENDING firm ops that did not fit in the horizon. */
  unscheduledCount: number;
  metrics: CapacityScheduleMetricsDto;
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
  /** Full planned minutes for the operation. */
  plannedMinutes: number;
  /** Minutes of this op assigned to the calendar day (segment). */
  minutesOnDay: number;
  scheduledDate: string | null;
  scheduledEndDate: string | null;
  scheduledSegments: CapacityScheduleSegmentDto[] | null;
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

export type ListRoutingsQuery = PageQuery;

export interface CreateWorkOrderRequest {
  bomId: string;
  warehouseId: string;
  plannedQuantity: number;
  /** Peg to a firm SO line (requires salesOrderId). */
  salesOrderId?: string | null;
  salesOrderLineId?: string | null;
  notes?: string;
  /** Optional promised finish date (YYYY-MM-DD). */
  dueDate?: string | null;
}

/** At least one field required. Only DRAFT. */
export interface UpdateWorkOrderRequest {
  bomId?: string;
  warehouseId?: string;
  plannedQuantity?: number;
  salesOrderId?: string | null;
  salesOrderLineId?: string | null;
  notes?: string | null;
  dueDate?: string | null;
}

export interface IssueWorkOrderLineRequest {
  workOrderLineId: string;
  quantity: number;
  /** Required when component item.serialTracked: length must equal quantity (integer). */
  serialNumbers?: string[];
}

export interface IssueWorkOrderRequest {
  lines: IssueWorkOrderLineRequest[];
  /**
   * When true, reject if warehouse ATP cannot cover remaining-to-issue
   * for all component lines (kit gate).
   */
  requireKit?: boolean;
}

/** Return previously issued components (before any FG complete/scrap). */
export interface UnissueWorkOrderLineRequest {
  workOrderLineId: string;
  quantity: number;
  /** Required when component item.serialTracked: length must equal quantity (integer). */
  serialNumbers?: string[];
}

export interface UnissueWorkOrderRequest {
  lines: UnissueWorkOrderLineRequest[];
}

export interface CompleteWorkOrderRequest {
  quantity: number;
  /**
   * When true, auto-issue component shortfall to cover
   * required * accountedAfter / planned before FG receipt (backflush).
   */
  backflush?: boolean;
  /** Required when FG item.serialTracked: length must equal quantity. */
  serialNumbers?: string[];
}

/** Reverse prior FG complete (stock + WIP release); does not unissue components. */
export interface UncompleteWorkOrderRequest {
  quantity: number;
  /** Required when FG item.serialTracked: length must equal quantity. */
  serialNumbers?: string[];
}

export interface ScrapWorkOrderRequest {
  quantity: number;
  /**
   * When true, auto-issue component shortfall to cover
   * required * accountedAfter / planned before scrap WIP release.
   */
  backflush?: boolean;
  notes?: string;
}

/** Reverse prior scrap WIP write-off; does not unissue components or touch FG stock. */
export interface UnscrapWorkOrderRequest {
  quantity: number;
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
  /** Open work-order FG remaining (DRAFT / PENDING / RELEASED / IN_PROGRESS). */
  openWorkOrderQuantity: number;
  netQuantity: number;
  /** True when item has an active BOM (make-part; prefer DRAFT WO over PO). */
  hasActiveBom: boolean;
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

export type MrpDemandNetRequirementLineDto = MrpNetRequirementLineDto;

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

/** Create DRAFT work orders for make-parts (active BOM); buy lines are skipped. */
export interface CreateMrpWorkOrderRequest {
  /** Planning warehouse from the MRP run; stamped on each DRAFT WO. */
  warehouseId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    dueDate?: string | null;
  }>;
  notes?: string | null;
}

export interface CreateMrpWorkOrderResultDto {
  workOrders: WorkOrderDto[];
  skippedBuyPartItemIds: string[];
}

export interface SubcontractOrderLineDto {
  id: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
  /** Material WIP capitalized for issued qty (snapshotted on issue). */
  issuedWipAmount: number;
}

export interface SubcontractOrderDto extends TenantScoped {
  id: string;
  number: string;
  vendorId: string;
  warehouseId: string;
  itemId: string;
  bomId: string;
  status: SubcontractOrderStatus;
  plannedQuantity: number;
  completedQuantity: number;
  processingUnitPrice: number;
  /** Capitalized material + fee currently in WIP (1403). */
  wipAmount: number;
  /** Cumulative WIP released into FG on receive (unreceive snapshot). */
  completedCostAmount: number;
  /** Quantity covered by reversible receive cost layers (legacy events excluded). */
  completedCostQuantity: number;
  purchaseOrderId: string | null;
  notes: string | null;
  dueDate: string | null;
  lines: SubcontractOrderLineDto[];
}

export type ListSubcontractOrdersQuery = PageQuery & {
  status?: SubcontractOrderStatus;
  vendorId?: string;
  itemId?: string;
  warehouseId?: string;
  search?: string;
};

export interface CreateSubcontractOrderRequest {
  bomId: string;
  vendorId: string;
  warehouseId: string;
  plannedQuantity: number;
  /** Processing fee per FG unit (≥0). */
  processingUnitPrice: number;
  notes?: string | null;
  dueDate?: string | null;
}

/** At least one field required; DRAFT only. */
export interface UpdateSubcontractOrderRequest {
  bomId?: string;
  vendorId?: string;
  warehouseId?: string;
  plannedQuantity?: number;
  processingUnitPrice?: number;
  notes?: string | null;
  dueDate?: string | null;
}

export interface IssueSubcontractOrderRequest {
  lines: Array<{
    subcontractOrderLineId: string;
    quantity: number;
    /** Required when component item.serialTracked: length must equal quantity (integer). */
    serialNumbers?: string[];
  }>;
}

/** Return previously issued components (before any FG receive). */
export interface UnissueSubcontractOrderRequest {
  lines: Array<{
    subcontractOrderLineId: string;
    quantity: number;
    /** Required when component item.serialTracked: length must equal quantity (integer). */
    serialNumbers?: string[];
  }>;
}

export interface ReceiveSubcontractOrderRequest {
  quantity: number;
  /**
   * When true, auto-issue component shortfall to cover
   * required * completedAfter / planned before FG receipt (backflush).
   */
  backflush?: boolean;
  /** Required when FG item.serialTracked: length must equal quantity (integer). */
  serialNumbers?: string[];
}

/** Reverse prior FG receive (stock + fee/WIP + linked PO qty); does not unissue. */
export interface UnreceiveSubcontractOrderRequest {
  quantity: number;
  /** Required when FG item.serialTracked: length must equal quantity (integer). */
  serialNumbers?: string[];
}
