import { describe, expect, it } from 'vitest';
import { LeaveType } from '@silky/common';
import {
  canConsume,
  isBalanceLeaveType,
  remainingDays,
  resolveAnnualDays,
} from './leave-balance.util.js';

describe('leave-balance.util', () => {
  it('treats UNPAID as non-balance type', () => {
    expect(isBalanceLeaveType(LeaveType.ANNUAL)).toBe(true);
    expect(isBalanceLeaveType(LeaveType.UNPAID)).toBe(false);
  });

  it('computes remaining at 4dp', () => {
    expect(remainingDays(10, 2.5)).toBe(7.5);
  });

  it('prefers override over policy', () => {
    expect(resolveAnnualDays(10, 15)).toBe(15);
    expect(resolveAnnualDays(10, null)).toBe(10);
    expect(resolveAnnualDays(null, null)).toBeNull();
    expect(resolveAnnualDays(0, null)).toBeNull();
  });

  it('checks consume against remaining', () => {
    expect(canConsume(10, 7, 3)).toBe(true);
    expect(canConsume(10, 7, 3.1)).toBe(false);
  });
});
