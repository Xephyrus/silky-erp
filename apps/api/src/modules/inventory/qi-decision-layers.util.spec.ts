import { describe, expect, it } from 'vitest';
import {
  appendQiDecisionLayer,
  planQiDecisionReversal,
  sumQiDecisionLayerQuantities,
} from './qi-decision-layers.util.js';

describe('qi-decision-layers.util', () => {
  it('appends pass/fail layers and sums by action', () => {
    let layers = appendQiDecisionLayer({
      action: 'pass',
      quantity: 2,
      concession: true,
      serialNumbers: ['A', 'B'],
    });
    layers = appendQiDecisionLayer({
      layers,
      action: 'fail',
      quantity: 1,
      serialNumbers: ['C'],
    });
    layers = appendQiDecisionLayer({
      layers,
      action: 'pass',
      quantity: 1,
      serialNumbers: ['D'],
    });
    expect(sumQiDecisionLayerQuantities(layers, 'pass')).toBe(3);
    expect(sumQiDecisionLayerQuantities(layers, 'fail')).toBe(1);
  });

  it('reverses pass layers LIFO without touching fail layers', () => {
    const layers = [
      { action: 'pass' as const, quantity: 2, concession: true, serialNumbers: ['A', 'B'] },
      { action: 'fail' as const, quantity: 1, serialNumbers: ['C'] },
      { action: 'pass' as const, quantity: 1, serialNumbers: ['D'] },
    ];
    const plan = planQiDecisionReversal({ layers, action: 'pass', quantity: 2 });
    expect(plan.uncoveredQuantity).toBe(0);
    expect(plan.coveredQuantity).toBe(2);
    expect(plan.serialNumbers).toEqual(['B', 'D']);
    expect(plan.concessionQuantity).toBe(1);
    expect(plan.nextLayers).toEqual([
      { action: 'pass', quantity: 1, concession: true, serialNumbers: ['A'] },
      { action: 'fail', quantity: 1, serialNumbers: ['C'] },
    ]);
  });

  it('reports uncovered quantity when layers are insufficient', () => {
    const plan = planQiDecisionReversal({
      layers: [{ action: 'fail', quantity: 1 }],
      action: 'fail',
      quantity: 3,
    });
    expect(plan.coveredQuantity).toBe(1);
    expect(plan.uncoveredQuantity).toBe(2);
    expect(plan.nextLayers).toEqual([]);
  });
});
