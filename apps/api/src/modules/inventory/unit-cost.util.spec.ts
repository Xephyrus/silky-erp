import { describe, expect, it } from 'vitest';
import { blendUnitCost, lineCogsAmount, unblendUnitCost } from './unit-cost.util.js';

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

  it('unblendUnitCost restores prior cost after a clean reverse', () => {
    const afterReceive = blendUnitCost({
      priorQty: 10,
      priorUnitCost: 2,
      addQty: 10,
      addAmount: 40,
    });
    expect(afterReceive).toBe(3);
    expect(
      unblendUnitCost({
        onHandAfter: 10,
        removeQty: 10,
        currentUnitCost: afterReceive,
        removeAmount: 40,
      }),
    ).toBe(2);
  });

  it('unblendUnitCost zeros when stock is fully removed', () => {
    expect(
      unblendUnitCost({
        onHandAfter: 0,
        removeQty: 5,
        currentUnitCost: 12,
        removeAmount: 60,
      }),
    ).toBe(0);
  });

  it('unblendUnitCost clamps to zero when removeAmount exceeds book value', () => {
    expect(
      unblendUnitCost({
        onHandAfter: 5,
        removeQty: 5,
        currentUnitCost: 2,
        removeAmount: 999,
      }),
    ).toBe(0);
  });

  it('lineCogsAmount multiplies qty × unit cost', () => {
    expect(lineCogsAmount(4, 2.5)).toBe(10);
    expect(lineCogsAmount(4, 0)).toBe(0);
  });
});
