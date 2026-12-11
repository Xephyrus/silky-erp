import { PurchaseOrderStatus } from '@silky/common';

/** PO statuses that count as inbound open supply for MRP / reorder. */
export const OPEN_PURCHASE_SUPPLY_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.DRAFT,
  PurchaseOrderStatus.PENDING_APPROVAL,
  PurchaseOrderStatus.SUBMITTED,
  PurchaseOrderStatus.PARTIALLY_RECEIVED,
];

/**
 * Whether a PO's warehouse stamp counts toward a planning warehouse.
 * Unassigned (null/empty) POs are excluded from warehouse-scoped planning
 * (avoids double-counting across warehouses); they still count when planning
 * warehouse is omitted (tenant-wide reorder).
 */
export function purchaseOrderCountsForWarehouse(
  orderWarehouseId: string | null | undefined,
  planningWarehouseId: string | undefined,
): boolean {
  if (!planningWarehouseId) {
    return true;
  }
  if (orderWarehouseId == null || orderWarehouseId === '') {
    return false;
  }
  return orderWarehouseId === planningWarehouseId;
}

export function openPurchaseRemaining(
  quantity: number | string,
  receivedQuantity: number | string,
): number {
  const open = Number(quantity) - Number(receivedQuantity);
  if (!Number.isFinite(open) || open <= 1e-9) {
    return 0;
  }
  return open;
}
