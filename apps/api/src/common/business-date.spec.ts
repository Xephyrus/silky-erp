import { describe, expect, it } from 'vitest';
import {
  businessIsoDate,
  isValidTimeZone,
  zonedWallClockToUtc,
} from './business-date.js';

describe('business-date', () => {
  it('formats the calendar date in the business timezone', () => {
    const instant = new Date('2026-01-31T16:30:00.000Z');
    expect(businessIsoDate(instant, 'Asia/Shanghai')).toBe('2026-02-01');
    expect(businessIsoDate(instant, 'UTC')).toBe('2026-01-31');
  });

  it('validates IANA time zones', () => {
    expect(isValidTimeZone('Asia/Shanghai')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });

  it('converts wall clock in Asia/Shanghai to UTC', () => {
    expect(
      zonedWallClockToUtc('2026-12-14', '09:00', 'Asia/Shanghai')!.toISOString(),
    ).toBe('2026-12-14T01:00:00.000Z');
    expect(
      zonedWallClockToUtc('2026-12-14', '09:00', 'UTC')!.toISOString(),
    ).toBe('2026-12-14T09:00:00.000Z');
    expect(
      zonedWallClockToUtc('2026-12-03', '09:30:00', 'Asia/Shanghai')!.toISOString(),
    ).toBe('2026-12-03T01:30:00.000Z');
  });
});
