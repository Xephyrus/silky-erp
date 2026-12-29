import { describe, expect, it } from 'vitest';
import { allocateLandedCost } from './landed-cost.util.js';

describe('allocateLandedCost', () => {
  it('allocates freight and other charges by receipt value', () => {
    const result = allocateLandedCost({
      lines: [
        { key: 'A', quantity: 10, value: 100 },
        { key: 'B', quantity: 5, value: 100 },
      ],
      freightAmount: 30,
      otherCostAmount: 20,
      allocationBasis: 'VALUE',
    });
    expect(result).toEqual([
      { key: 'A', freight: 15, other: 10, total: 25 },
      { key: 'B', freight: 15, other: 10, total: 25 },
    ]);
  });

  it('allocates by quantity when requested', () => {
    const result = allocateLandedCost({
      lines: [
        { key: 'A', quantity: 10, value: 100 },
        { key: 'B', quantity: 5, value: 100 },
      ],
      freightAmount: 30,
      otherCostAmount: 15,
      allocationBasis: 'QUANTITY',
    });
    expect(result).toEqual([
      { key: 'A', freight: 20, other: 10, total: 30 },
      { key: 'B', freight: 10, other: 5, total: 15 },
    ]);
  });

  it('falls back to quantity when value weights are all zero', () => {
    const result = allocateLandedCost({
      lines: [
        { key: 'A', quantity: 3, value: 0 },
        { key: 'B', quantity: 1, value: 0 },
      ],
      freightAmount: 8,
      otherCostAmount: 0,
      allocationBasis: 'VALUE',
    });
    expect(result).toEqual([
      { key: 'A', freight: 6, other: 0, total: 6 },
      { key: 'B', freight: 2, other: 0, total: 2 },
    ]);
  });

  it('keeps the allocated sum exact under 4-decimal rounding', () => {
    const result = allocateLandedCost({
      lines: [
        { key: 'A', quantity: 1, value: 1 },
        { key: 'B', quantity: 1, value: 1 },
        { key: 'C', quantity: 1, value: 1 },
      ],
      freightAmount: 10,
      otherCostAmount: 0.0001,
      allocationBasis: 'QUANTITY',
    });
    expect(result.reduce((sum, row) => sum + row.freight, 0)).toBe(10);
    expect(result.reduce((sum, row) => sum + row.other, 0)).toBe(0.0001);
    for (const row of result) {
      expect(row.freight).toBeGreaterThanOrEqual(3.3333);
      expect(row.freight).toBeLessThanOrEqual(3.3334);
    }
  });

  it('returns zero allocations for empty lines or zero charges', () => {
    expect(
      allocateLandedCost({
        lines: [],
        freightAmount: 10,
        otherCostAmount: 5,
      }),
    ).toEqual([]);
    expect(
      allocateLandedCost({
        lines: [{ key: 'A', quantity: 1, value: 10 }],
        freightAmount: 0,
        otherCostAmount: 0,
      }),
    ).toEqual([{ key: 'A', freight: 0, other: 0, total: 0 }]);
  });
});
