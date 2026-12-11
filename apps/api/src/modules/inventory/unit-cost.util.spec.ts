import { describe, expect, it } from 'vitest';
import { blendUnitCost, lineCogsAmount } from './unit-cost.util.js';

describe('unit-cost.util', () => {
  it('blendUnitCost averages prior stock with receipt', () => {
    expect(
      blendUnitCost({
        priorQty: 10,
        priorUnitCost: 2,
        addQty: 10,
        addAmount: 40,
      }),
    ).toBe(3);
  });

  it('blendUnitCost uses receipt cost when no prior qty', () => {
    expect(
      blendUnitCost({
        priorQty: 0,
        priorUnitCost: 99,
        addQty: 5,
        addAmount: 25,
      }),
    ).toBe(5);
  });

  it('lineCogsAmount multiplies qty × unit cost', () => {
    expect(lineCogsAmount(4, 2.5)).toBe(10);
    expect(lineCogsAmount(4, 0)).toBe(0);
  });
});
