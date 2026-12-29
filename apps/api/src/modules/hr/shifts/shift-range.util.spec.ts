import { describe, expect, it } from 'vitest';
import { effectiveShiftRange } from './shift-range.util.js';

describe('effectiveShiftRange', () => {
  it('clips the start to the hire date and the end to the max date', () => {
    expect(
      effectiveShiftRange({
        from: '2026-11-01',
        to: '2026-11-30',
        hireDate: '2026-11-16',
        maxDate: '2026-11-28',
      }),
    ).toEqual({ from: '2026-11-16', to: '2026-11-28' });
  });

  it('clips the end to the termination date', () => {
    expect(
      effectiveShiftRange({
        from: '2026-12-01',
        to: '2026-12-31',
        terminationDate: '2026-12-15',
      }),
    ).toEqual({ from: '2026-12-01', to: '2026-12-15' });
  });

  it('returns null when the employee has not started by the maximum work date', () => {
    expect(
      effectiveShiftRange({
        from: '2027-01-01',
        to: '2027-01-31',
        maxDate: '2026-12-28',
      }),
    ).toBeNull();
  });

  it('returns null when employment ends before the requested range starts', () => {
    expect(
      effectiveShiftRange({
        from: '2026-12-01',
        to: '2026-12-31',
        terminationDate: '2026-11-30',
      }),
    ).toBeNull();
  });
});
