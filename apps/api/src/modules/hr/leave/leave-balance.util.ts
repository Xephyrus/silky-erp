import { LeaveAccrualMode, LeaveType } from '@silky/common';
import { round4 } from '../hr-date.util.js';

/** Leave types that may carry annual entitlement (never UNPAID). */
export const BALANCE_LEAVE_TYPES: readonly LeaveType[] = [
  LeaveType.ANNUAL,
  LeaveType.SICK,
  LeaveType.PERSONAL,
] as const;

export function isBalanceLeaveType(leaveType: LeaveType): boolean {
  return BALANCE_LEAVE_TYPES.includes(leaveType);
}

export function remainingDays(grantedDays: number, usedDays: number): number {
  return round4(grantedDays - usedDays);
}

/**
 * Resolve annual grant: employee override wins over tenant policy.
 * Returns null when neither is configured (no balance enforcement).
 */
export function resolveAnnualDays(
  policyDays: number | null | undefined,
  overrideDays: number | null | undefined,
): number | null {
  if (overrideDays != null && Number.isFinite(overrideDays) && overrideDays > 0) {
    return round4(overrideDays);
  }
  if (policyDays != null && Number.isFinite(policyDays) && policyDays > 0) {
    return round4(policyDays);
  }
  return null;
}

export function canConsume(
  grantedDays: number,
  usedDays: number,
  requestDays: number,
): boolean {
  return remainingDays(grantedDays, usedDays) + 1e-9 >= requestDays;
}

export function parseAccrualMode(
  value: string | LeaveAccrualMode | null | undefined,
): LeaveAccrualMode {
  if (value === LeaveAccrualMode.MONTHLY) return LeaveAccrualMode.MONTHLY;
  return LeaveAccrualMode.FULL;
}

/**
 * Days granted for a single calendar month under MONTHLY accrual.
 * Months 1–11 use round4(annual/12); month 12 catches the remainder.
 */
export function monthlyAccrualChunk(annualDays: number, month: number): number {
  if (month < 1 || month > 12) return 0;
  const base = round4(annualDays / 12);
  if (month < 12) return base;
  return round4(annualDays - base * 11);
}

/** Sum of monthly chunks for months 1..throughMonth (0 → 0). */
export function accruedGrantThrough(
  annualDays: number,
  throughMonth: number,
): number {
  const capped = Math.max(0, Math.min(12, Math.floor(throughMonth)));
  let total = 0;
  for (let m = 1; m <= capped; m += 1) {
    total = round4(total + monthlyAccrualChunk(annualDays, m));
  }
  return total;
}

/** Cap remaining days for year-end carryover (maxDays ≤ 0 → 0). */
export function carryoverDays(remaining: number, maxDays: number): number {
  if (!(maxDays > 0) || !(remaining > 0)) return 0;
  return round4(Math.min(remaining, maxDays));
}

/**
 * Target accrual month when ensuring a year balance:
 * past years → 12; future years → 0; current year → UTC month.
 */
export function defaultAccrualThroughMonth(
  year: number,
  now: Date = new Date(),
): number {
  const currentYear = now.getUTCFullYear();
  if (year < currentYear) return 12;
  if (year > currentYear) return 0;
  return now.getUTCMonth() + 1;
}
