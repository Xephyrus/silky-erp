import { describe, expect, it } from 'vitest';
import { daysPastDueIsoDate } from './aging.util.js';

describe('daysPastDueIsoDate', () => {
  it('rolls over at business-timezone midnight, not UTC midnight', () => {
    expect(
      daysPastDueIsoDate(
        new Date('2026-12-28T15:59:59.999Z'),
        '2026-12-28',
        'Asia/Shanghai',
      ),
    ).toBe(0);
    expect(
      daysPastDueIsoDate(
        new Date('2026-12-28T16:00:00.000Z'),
        '2026-12-28',
        'Asia/Shanghai',
      ),
    ).toBe(1);
  });

  it('counts whole overdue days and never returns a negative number', () => {
    expect(
      daysPastDueIsoDate(
        new Date('2027-01-30T16:00:00.000Z'),
        '2026-12-28',
        'Asia/Shanghai',
      ),
    ).toBe(34);
    expect(
      daysPastDueIsoDate(
        new Date('2026-12-27T16:00:00.000Z'),
        '2026-12-28',
        'Asia/Shanghai',
      ),
    ).toBe(0);
  });
});
