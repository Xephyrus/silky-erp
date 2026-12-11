import { describe, expect, it } from 'vitest';
import { applySoFgCoverage, workOrderFgRemaining } from './wo-so-peg.util.js';

describe('wo-so-peg', () => {
  it('computes unfinished FG on a work order', () => {
    expect(workOrderFgRemaining(10, 3)).toBe(7);
    expect(workOrderFgRemaining(5, 5)).toBe(0);
  });

  it('applies pegged cover before unpegged item cover', () => {
    const unpegged = new Map([['fg', 4]]);
    expect(
      applySoFgCoverage({
        openQuantity: 10,
        peggedCover: 6,
        unpeggedCoverByItem: unpegged,
        itemId: 'fg',
      }),
    ).toBe(0);
    expect(unpegged.get('fg')).toBe(0);
  });

  it('leaves residual SO open when covers are short', () => {
    const unpegged = new Map([['fg', 2]]);
    expect(
      applySoFgCoverage({
        openQuantity: 10,
        peggedCover: 3,
        unpeggedCoverByItem: unpegged,
        itemId: 'fg',
      }),
    ).toBe(5);
    expect(unpegged.get('fg')).toBe(0);
  });
});
