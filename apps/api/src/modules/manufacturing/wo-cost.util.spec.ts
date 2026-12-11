import { describe, expect, it } from 'vitest';
import { PurchaseOrderStatus } from '@silky/common';
import {
  issueLineAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  releaseWipAmount,
  WIP_MATERIAL_PO_STATUSES,
} from './wo-cost.util.js';

describe('wo-cost.util', () => {
  it('issueLineAmount multiplies qty × price', () => {
    expect(issueLineAmount(10, 2.5)).toBe(25);
  });

  it('issueLineAmount returns 0 for missing or non-positive price', () => {
    expect(issueLineAmount(10, 0)).toBe(0);
    expect(issueLineAmount(10, -1)).toBe(0);
    expect(issueLineAmount(0, 5)).toBe(0);
  });

  it('WIP_MATERIAL_PO_STATUSES are firm inbound only', () => {
    expect(WIP_MATERIAL_PO_STATUSES).toEqual([
      PurchaseOrderStatus.SUBMITTED,
      PurchaseOrderStatus.PARTIALLY_RECEIVED,
      PurchaseOrderStatus.RECEIVED,
    ]);
  });

  it('pickLatestPurchaseUnitPrices takes newest PO per item', () => {
    const map = pickLatestPurchaseUnitPrices([
      {
        itemId: 'a',
        unitPrice: 1,
        poCreatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        itemId: 'a',
        unitPrice: 3,
        poCreatedAt: '2026-02-01T00:00:00.000Z',
      },
      {
        itemId: 'b',
        unitPrice: 0,
        poCreatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        itemId: 'b',
        unitPrice: 4,
        poCreatedAt: '2026-01-15T00:00:00.000Z',
      },
    ]);
    expect(map.get('a')).toBe(3);
    expect(map.get('b')).toBe(4);
  });

  it('releaseWipAmount proportions then drains on final complete', () => {
    expect(
      releaseWipAmount({
        wipAmount: 100,
        plannedQuantity: 10,
        completedBefore: 0,
        completeQty: 4,
      }),
    ).toBe(40);
    expect(
      releaseWipAmount({
        wipAmount: 60,
        plannedQuantity: 10,
        completedBefore: 4,
        completeQty: 6,
      }),
    ).toBe(60);
  });

  it('releaseWipAmount returns 0 when no WIP', () => {
    expect(
      releaseWipAmount({
        wipAmount: 0,
        plannedQuantity: 10,
        completedBefore: 0,
        completeQty: 5,
      }),
    ).toBe(0);
  });

  it('nextGlEventSourceId formats workOrderId#seq', () => {
    expect(nextGlEventSourceId('wo-1', 3)).toBe('wo-1#3');
  });
});
