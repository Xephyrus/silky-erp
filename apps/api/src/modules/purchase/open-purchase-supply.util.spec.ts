import { describe, expect, it } from 'vitest';
import { PurchaseOrderStatus } from '@silky/common';
import {
  OPEN_PURCHASE_SUPPLY_STATUSES,
  openPurchaseRemaining,
  purchaseOrderCountsForWarehouse,
} from './open-purchase-supply.util.js';

describe('open-purchase-supply', () => {
  it('includes draft and pending-approval as open supply statuses', () => {
    expect(OPEN_PURCHASE_SUPPLY_STATUSES).toEqual([
      PurchaseOrderStatus.DRAFT,
      PurchaseOrderStatus.PENDING_APPROVAL,
      PurchaseOrderStatus.SUBMITTED,
      PurchaseOrderStatus.PARTIALLY_RECEIVED,
    ]);
  });

  it('excludes null/unassigned POs from a planning warehouse', () => {
    expect(purchaseOrderCountsForWarehouse(null, 'wh-a')).toBe(false);
    expect(purchaseOrderCountsForWarehouse('', 'wh-a')).toBe(false);
    expect(purchaseOrderCountsForWarehouse('wh-a', 'wh-a')).toBe(true);
    expect(purchaseOrderCountsForWarehouse('wh-b', 'wh-a')).toBe(false);
  });

  it('counts every PO when planning warehouse is omitted (tenant-wide)', () => {
    expect(purchaseOrderCountsForWarehouse('wh-a', undefined)).toBe(true);
    expect(purchaseOrderCountsForWarehouse(null, undefined)).toBe(true);
  });

  it('computes remaining open qty', () => {
    expect(openPurchaseRemaining(10, 3)).toBe(7);
    expect(openPurchaseRemaining('10', '10')).toBe(0);
    expect(openPurchaseRemaining(1, 2)).toBe(0);
  });
});
