import { describe, expect, it } from 'vitest';
import { businessIsoDate, isValidTimeZone } from './business-date.js';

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
});
