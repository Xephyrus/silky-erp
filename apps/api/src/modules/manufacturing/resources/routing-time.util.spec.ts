import { describe, expect, it } from 'vitest';
import {
  countPendingOperations,
  laborCostAmount,
  plannedOperationMinutes,
} from './routing-time.util.js';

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

  it('laborCostAmount is hours × rate', () => {
    // 15 min × 60/hour = 15 currency
    expect(
      laborCostAmount({ plannedMinutes: 15, laborRatePerHour: 60 }),
    ).toBe(15);
  });

  it('laborCostAmount returns 0 when rate or minutes missing', () => {
    expect(laborCostAmount({ plannedMinutes: 15, laborRatePerHour: 0 })).toBe(
      0,
    );
    expect(laborCostAmount({ plannedMinutes: 0, laborRatePerHour: 60 })).toBe(
      0,
    );
  });

  it('countPendingOperations gates FG complete', () => {
    expect(
      countPendingOperations([
        { status: 'DONE' },
        { status: 'PENDING' },
      ]),
    ).toBe(1);
    expect(countPendingOperations([{ status: 'DONE' }])).toBe(0);
    expect(countPendingOperations([])).toBe(0);
  });
});
