import type { WorkOrderStatus } from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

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
  lines: BomLineInput[];
}

/** At least one field required. */
export interface UpdateBomRequest {
  code?: string;
  name?: string;
  itemId?: string;
  outputQuantity?: number;
  isActive?: boolean;
  lines?: BomLineInput[];
}

export interface WorkOrderLineDto {
  id: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
}

export interface WorkOrderDto extends TenantScoped {
  id: string;
  number: string;
  itemId: string;
  bomId: string;
  warehouseId: string;
  status: WorkOrderStatus;
  plannedQuantity: number;
  completedQuantity: number;
  notes: string | null;
  lines: WorkOrderLineDto[];
}

export interface CreateWorkOrderRequest {
  bomId: string;
  warehouseId: string;
  plannedQuantity: number;
  notes?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateWorkOrderRequest {
  bomId?: string;
  warehouseId?: string;
  plannedQuantity?: number;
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

export interface CreateMrpPurchaseOrderRequest {
  vendorId: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    unitPrice: number;
  }>;
}
