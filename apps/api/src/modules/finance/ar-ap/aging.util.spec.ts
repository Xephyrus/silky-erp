import { describe, expect, it } from 'vitest';
import { daysPastDueIsoDate, endOfBusinessDay } from './aging.util.js';

describe('daysPastDueIsoDate', () => {
  it('rolls over at business-timezone midnight, not UTC midnight', () => {
    expect(
      daysPastDueIsoDate(new Date('2026-12-28T15:59:59.999Z'), '2026-12-28', 'Asia/Shanghai'),
    ).toBe(0);
    expect(
      daysPastDueIsoDate(new Date('2026-12-28T16:00:00.000Z'), '2026-12-28', 'Asia/Shanghai'),
    ).toBe(1);
  });

  it('counts whole overdue days and never returns a negative number', () => {
    expect(
      daysPastDueIsoDate(new Date('2027-01-30T16:00:00.000Z'), '2026-12-28', 'Asia/Shanghai'),
    ).toBe(34);
    expect(
      daysPastDueIsoDate(new Date('2026-12-27T16:00:00.000Z'), '2026-12-28', 'Asia/Shanghai'),
    ).toBe(0);
  });

  it('ends asOf at business-day end rather than UTC day end', () => {
    expect(
      endOfBusinessDay(new Date('2026-12-28T03:00:00.000Z'), 'Asia/Shanghai').toISOString(),
    ).toBe('2026-12-28T15:59:59.999Z');
    expect(
      endOfBusinessDay(new Date('2026-12-28T15:59:59.999Z'), 'Asia/Shanghai').toISOString(),
    ).toBe('2026-12-28T15:59:59.999Z');
  });
});
