import { describe, expect, it } from 'vitest';
import {
  applySalesDemandCover,
  workOrderRemainingQty,
} from './work-order-peg.util.js';

describe('work-order-peg', () => {
  it('computes unfinished WO qty', () => {
    expect(workOrderRemainingQty(10, 3)).toBe(7);
    expect(workOrderRemainingQty(5, 5)).toBe(0);
  });

  it('applies pegged cover before unpegged item cover', () => {
    const unpegged = new Map([['fg', 4]]);
    expect(
      applySalesDemandCover({
        openQuantity: 10,
        peggedCover: 6,
        itemId: 'fg',
        remainingUnpeggedCoverByItem: unpegged,
      }),
    ).toBe(0);
    expect(unpegged.get('fg')).toBe(0);
  });

  it('leaves SO open when cover is insufficient', () => {
    const unpegged = new Map([['fg', 1]]);
    expect(
      applySalesDemandCover({
        openQuantity: 5,
        peggedCover: 2,
        itemId: 'fg',
        remainingUnpeggedCoverByItem: unpegged,
      }),
    ).toBe(2);
    expect(unpegged.get('fg')).toBe(0);
  });
});
