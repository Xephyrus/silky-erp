import { LeaveType } from '@silky/common';
import { round4 } from './hr-date.util.js';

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
