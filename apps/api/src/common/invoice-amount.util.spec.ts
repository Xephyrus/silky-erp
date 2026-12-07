import { describe, expect, it } from 'vitest';
import { computeUninvoicedAmount } from './invoice-amount.util.js';

describe('invoice-amount.util', () => {
  it('returns the shipped amount that has not been invoiced yet', () => {
    expect(computeUninvoicedAmount(100, 25)).toBe(75);
    expect(computeUninvoicedAmount(100, 0)).toBe(100);
  });

  it('returns zero when everything is already invoiced', () => {
    expect(computeUninvoicedAmount(100, 100)).toBe(0);
  });

  it('clamps over-invoiced or floating-point noise to zero', () => {
    expect(computeUninvoicedAmount(100, 120)).toBe(0);
    expect(computeUninvoicedAmount(100, 100.0000000001)).toBe(0);
  });

  it('returns zero for non-finite input', () => {
    expect(computeUninvoicedAmount(Number.NaN, 0)).toBe(0);
    expect(computeUninvoicedAmount(100, Number.POSITIVE_INFINITY)).toBe(0);
  });
});
