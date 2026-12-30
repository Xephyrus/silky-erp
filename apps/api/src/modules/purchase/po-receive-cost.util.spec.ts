import { describe, expect, it } from 'vitest';
import {
  appendReceiveCostLayer,
  planReceiveCostReversal,
} from './po-receive-cost.util.js';

describe('po-receive-cost.util', () => {
  it('appendReceiveCostLayer pushes qty and costAmount', () => {
    const layers = appendReceiveCostLayer({
      receiveCostLayers: [{ quantity: 2, costAmount: 20 }],
      quantity: 3,
      costAmount: 45,
    });
    expect(layers).toEqual([
      { quantity: 2, costAmount: 20 },
      { quantity: 3, costAmount: 45 },
    ]);
  });

  it('planReceiveCostReversal consumes LIFO including partial top layer', () => {
    const plan = planReceiveCostReversal({
      receiveCostLayers: [
        { quantity: 10, costAmount: 100 },
        { quantity: 10, costAmount: 140 },
      ],
      unreceiveQuantity: 5,
      fallbackUnitPrice: 99,
    });
    expect(plan.removeAmount).toBe(70);
    expect(plan.legacyQuantity).toBe(0);
    expect(plan.nextLayers).toEqual([
      { quantity: 10, costAmount: 100 },
      { quantity: 5, costAmount: 70 },
    ]);
  });

  it('planReceiveCostReversal falls back to unit price for legacy uncovered qty', () => {
    const plan = planReceiveCostReversal({
      receiveCostLayers: null,
      unreceiveQuantity: 4,
      fallbackUnitPrice: 12.5,
    });
    expect(plan.layerAmount).toBe(0);
    expect(plan.legacyQuantity).toBe(4);
    expect(plan.legacyAmount).toBe(50);
    expect(plan.removeAmount).toBe(50);
    expect(plan.nextLayers).toEqual([]);
  });

  it('planReceiveCostReversal mixes layer then legacy remainder', () => {
    const plan = planReceiveCostReversal({
      receiveCostLayers: [{ quantity: 2, costAmount: 30 }],
      unreceiveQuantity: 5,
      fallbackUnitPrice: 10,
    });
    expect(plan.layerAmount).toBe(30);
    expect(plan.legacyQuantity).toBe(3);
    expect(plan.legacyAmount).toBe(30);
    expect(plan.removeAmount).toBe(60);
    expect(plan.nextLayers).toEqual([]);
  });
});
