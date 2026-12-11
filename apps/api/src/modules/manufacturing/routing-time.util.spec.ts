import { describe, expect, it } from 'vitest';
import { plannedOperationMinutes } from './routing-time.util.js';

describe('routing-time.util', () => {
  it('sums setup + run × qty', () => {
    expect(
      plannedOperationMinutes({
        setupMinutes: 10,
        runMinutesPerUnit: 2.5,
        plannedQuantity: 4,
      }),
    ).toBe(20);
  });

  it('treats missing values as zero', () => {
    expect(
      plannedOperationMinutes({
        setupMinutes: 0,
        runMinutesPerUnit: 0,
        plannedQuantity: 10,
      }),
    ).toBe(0);
  });
});
