import { describe, expect, it } from 'vitest';
import { LeaveType } from '@silky/common';
import {
  accruedGrantThrough,
  canConsume,
  carryoverDays,
  defaultAccrualThroughMonth,
  isBalanceLeaveType,
  monthlyAccrualChunk,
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

  it('splits monthly accrual with month-12 remainder', () => {
    expect(monthlyAccrualChunk(12, 1)).toBe(1);
    expect(monthlyAccrualChunk(12, 12)).toBe(1);
    expect(monthlyAccrualChunk(10, 1)).toBe(0.8333);
    expect(monthlyAccrualChunk(10, 12)).toBe(0.8337);
    expect(accruedGrantThrough(12, 0)).toBe(0);
    expect(accruedGrantThrough(12, 3)).toBe(3);
    expect(accruedGrantThrough(12, 12)).toBe(12);
    expect(accruedGrantThrough(10, 12)).toBe(10);
  });

  it('caps carryover', () => {
    expect(carryoverDays(8, 5)).toBe(5);
    expect(carryoverDays(3, 5)).toBe(3);
    expect(carryoverDays(8, 0)).toBe(0);
    expect(carryoverDays(0, 5)).toBe(0);
  });

  it('picks default accrual through-month by year', () => {
    const now = new Date(Date.UTC(2026, 5, 15)); // June
    expect(defaultAccrualThroughMonth(2025, now)).toBe(12);
    expect(defaultAccrualThroughMonth(2026, now)).toBe(6);
    expect(defaultAccrualThroughMonth(2027, now)).toBe(0);
  });
});
