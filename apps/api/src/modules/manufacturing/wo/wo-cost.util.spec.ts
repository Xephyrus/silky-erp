import { describe, expect, it } from 'vitest';
import { PurchaseOrderStatus } from '@silky/common';
import {
  addIssuedWipCostLayer,
  allocateWipReversalAmounts,
  appendWipReleaseCostLayer,
  issueLineAmount,
  planIssuedWipReversal,
  planWipReleaseReversal,
  reverseIssuedLineWipAmount,
  reverseSnapshottedWipAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  releaseWipAmount,
  settleIssuedWipReversal,
  sumWipReleaseCostLayerQuantities,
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

  it('reverseSnapshottedWipAmount takes proportional share', () => {
    expect(
      reverseSnapshottedWipAmount({
        issuedQuantity: 10,
        issuedWipAmount: 100,
        unissueQuantity: 4,
      }),
    ).toBe(40);
  });

  it('reverseSnapshottedWipAmount returns full snapshot on full unissue', () => {
    expect(
      reverseSnapshottedWipAmount({
        issuedQuantity: 3,
        issuedWipAmount: 10.0001,
        unissueQuantity: 3,
      }),
    ).toBe(10.0001);
  });

  it('reverseIssuedLineWipAmount uses snapshot when present', () => {
    expect(
      reverseIssuedLineWipAmount({
        issuedQuantity: 10,
        issuedWipAmount: 50,
        unissueQuantity: 2,
        fallbackUnitPrice: 99,
      }),
    ).toBe(10);
  });

  it('reverseIssuedLineWipAmount falls back to current PO price', () => {
    expect(
      reverseIssuedLineWipAmount({
        issuedQuantity: 10,
        issuedWipAmount: 0,
        unissueQuantity: 2,
        fallbackUnitPrice: 7.5,
      }),
    ).toBe(15);
  });

  it('stores an explicit zero-cost issue layer instead of falling back later', () => {
    const snapshot = addIssuedWipCostLayer({
      issuedQuantityBefore: 0,
      issuedWipAmountBefore: 0,
      quantity: 2,
      wipAmount: 0,
    });
    expect(snapshot.layers).toEqual([{ quantity: 2, wipAmount: 0 }]);
    expect(snapshot.totalAmount).toBe(0);

    const reversal = planIssuedWipReversal({
      issuedQuantity: 2,
      issuedWipAmount: snapshot.totalAmount,
      issuedWipLayers: snapshot.layers,
      unissueQuantity: 1,
      fallbackUnitPrice: 99,
    });
    expect(reversal.rawAmount).toBe(0);
    expect(reversal.nextLayers).toEqual([{ quantity: 1, wipAmount: 0 }]);
  });

  it('reverses the latest cost layer first and preserves older batch cost', () => {
    const layers = [
      { quantity: 2, wipAmount: 10 },
      { quantity: 2, wipAmount: 30 },
    ];
    const first = planIssuedWipReversal({
      issuedQuantity: 4,
      issuedWipAmount: 40,
      issuedWipLayers: layers,
      unissueQuantity: 2,
      fallbackUnitPrice: 100,
    });
    expect(first.rawAmount).toBe(30);
    expect(first.nextLayers).toEqual([{ quantity: 2, wipAmount: 10 }]);

    const second = planIssuedWipReversal({
      issuedQuantity: 2,
      issuedWipAmount: 10,
      issuedWipLayers: first.nextLayers,
      unissueQuantity: 2,
      fallbackUnitPrice: 100,
    });
    expect(second.rawAmount).toBe(10);
    expect(second.nextLayers).toEqual([]);
  });

  it('consumes a newer zero-cost layer before an older priced layer', () => {
    const layers = [
      { quantity: 2, wipAmount: 10 },
      { quantity: 2, wipAmount: 0 },
    ];
    const zeroFirst = planIssuedWipReversal({
      issuedQuantity: 4,
      issuedWipAmount: 10,
      issuedWipLayers: layers,
      unissueQuantity: 2,
      fallbackUnitPrice: 99,
    });
    expect(zeroFirst.rawAmount).toBe(0);
    expect(zeroFirst.nextLayers).toEqual([{ quantity: 2, wipAmount: 10 }]);

    const mixed = planIssuedWipReversal({
      issuedQuantity: 4,
      issuedWipAmount: 10,
      issuedWipLayers: layers,
      unissueQuantity: 3,
      fallbackUnitPrice: 99,
    });
    expect(mixed.rawAmount).toBe(5);
    expect(mixed.nextLayers).toEqual([{ quantity: 1, wipAmount: 5 }]);
  });

  it('adds a zero-cost layer after a priced one without losing the old batch', () => {
    const snapshot = addIssuedWipCostLayer({
      issuedWipLayers: [{ quantity: 2, wipAmount: 10 }],
      issuedQuantityBefore: 2,
      issuedWipAmountBefore: 10,
      quantity: 1,
      wipAmount: 0,
    });
    expect(snapshot.layers).toEqual([
      { quantity: 2, wipAmount: 10 },
      { quantity: 1, wipAmount: 0 },
    ]);
    expect(snapshot.totalAmount).toBe(10);
  });

  it('keeps explicit zero-cost WIP release layers with their quantity', () => {
    const layers = appendWipReleaseCostLayer({
      layers: null,
      quantity: 2,
      costAmount: 0,
    });
    expect(layers).toEqual([{ quantity: 2, costAmount: 0 }]);
    expect(sumWipReleaseCostLayerQuantities(layers)).toBe(2);

    const plan = planWipReleaseReversal({ layers, quantity: 2 });
    expect(plan.removeAmount).toBe(0);
    expect(plan.uncoveredQuantity).toBe(0);
    expect(plan.nextLayers).toEqual([]);
  });

  it('reverses per-event WIP release costs LIFO instead of averaging batches', () => {
    const layers = appendWipReleaseCostLayer({
      layers: appendWipReleaseCostLayer({ layers: null, quantity: 5, costAmount: 50 }),
      quantity: 5,
      costAmount: 150,
    });
    expect(layers).toEqual([
      { quantity: 5, costAmount: 50 },
      { quantity: 5, costAmount: 150 },
    ]);

    const plan = planWipReleaseReversal({ layers, quantity: 5 });
    expect(plan.removeAmount).toBe(150);
    expect(plan.nextLayers).toEqual([{ quantity: 5, costAmount: 50 }]);
    expect(plan.uncoveredQuantity).toBe(0);
  });

  it('splits the last consumed WIP release layer proportionally after draining newer layers', () => {
    const plan = planWipReleaseReversal({
      layers: [
        { quantity: 4, costAmount: 100 },
        { quantity: 2, costAmount: 60 },
      ],
      quantity: 3,
    });
    expect(plan.removeAmount).toBe(85);
    expect(plan.coveredQuantity).toBe(3);
    expect(plan.uncoveredQuantity).toBe(0);
    expect(plan.nextLayers).toEqual([{ quantity: 3, costAmount: 75 }]);
  });

  it('reports legacy quantity not covered by any WIP release layer', () => {
    const plan = planWipReleaseReversal({
      layers: [{ quantity: 2, costAmount: 30 }],
      quantity: 5,
    });
    expect(plan.removeAmount).toBe(30);
    expect(plan.coveredQuantity).toBe(2);
    expect(plan.uncoveredQuantity).toBe(3);
    expect(plan.nextLayers).toEqual([]);
  });

  it('does not overwrite legacy WIP release totals when appending a new layer', () => {
    const layers = appendWipReleaseCostLayer({
      layers: null,
      quantity: 2,
      costAmount: 20,
    });
    expect(layers).toEqual([{ quantity: 2, costAmount: 20 }]);
  });

  it('does not use current price for a legacy positive snapshot without layers', () => {
    expect(
      reverseIssuedLineWipAmount({
        issuedQuantity: 10,
        issuedWipAmount: 50,
        issuedWipLayers: null,
        unissueQuantity: 2,
        fallbackUnitPrice: 99,
      }),
    ).toBe(10);
  });

  it('settles clamped reversals and keeps remaining layer snapshots consistent', () => {
    const plan = planIssuedWipReversal({
      issuedQuantity: 4,
      issuedWipAmount: 20,
      issuedWipLayers: [{ quantity: 4, wipAmount: 20 }],
      unissueQuantity: 2,
      fallbackUnitPrice: 0,
    });
    expect(allocateWipReversalAmounts([plan.rawAmount], 6)).toEqual([6]);
    const settled = settleIssuedWipReversal(plan, 6);
    expect(settled.layers).toEqual([{ quantity: 2, wipAmount: 14 }]);
    expect(settled.remainingSnapshotAmount).toBe(14);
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
