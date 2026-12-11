import { round4 } from './hr-date.util.js';

export const PAYROLL_DAYS_PER_MONTH = 21.75;
export const PAYROLL_HOURS_PER_DAY = 8;
export const OVERTIME_MULTIPLIER = 1.5;

export function dailyRate(baseSalary: number): number {
  return round4(baseSalary / PAYROLL_DAYS_PER_MONTH);
}

export function hourlyRate(baseSalary: number): number {
  return round4(dailyRate(baseSalary) / PAYROLL_HOURS_PER_DAY);
}

export function overtimePay(baseSalary: number, overtimeHours: number): number {
  return round4(overtimeHours * hourlyRate(baseSalary) * OVERTIME_MULTIPLIER);
}

export function unpaidLeaveDeduction(
  baseSalary: number,
  unpaidLeaveDays: number,
): number {
  return round4(unpaidLeaveDays * dailyRate(baseSalary));
}

export function grossPay(
  baseSalary: number,
  overtimePayAmount: number,
  unpaidLeaveDeductionAmount: number,
): number {
  return round4(
    Math.max(0, baseSalary + overtimePayAmount - unpaidLeaveDeductionAmount),
  );
}

export function daysInCalendarMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function inclusiveCalendarDays(
  startIso: string,
  endIso: string,
): number {
  const start = Date.parse(`${startIso}T00:00:00.000Z`);
  const end = Date.parse(`${endIso}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 0;
  }
  return Math.floor((end - start) / 86_400_000) + 1;
}

/** Employed overlapping [monthStart, monthEnd] (ISO dates). */
export function isEmployedInMonth(input: {
  hireDate: string | null;
  terminationDate: string | null;
  monthStart: string;
  monthEnd: string;
}): boolean {
  const { hireDate, terminationDate, monthStart, monthEnd } = input;
  if (hireDate != null && hireDate > monthEnd) {
    return false;
  }
  if (terminationDate != null && terminationDate < monthStart) {
    return false;
  }
  return true;
}

/**
 * Payroll line eligibility: date overlap plus status guard.
 * INACTIVE without terminationDate is never paid (dirty/legacy rows).
 * Mid-month leavers with a terminationDate still prorate.
 */
export function isPayrollEligible(input: {
  status: string;
  hireDate: string | null;
  terminationDate: string | null;
  monthStart: string;
  monthEnd: string;
}): boolean {
  if (
    input.status === 'INACTIVE' &&
    (input.terminationDate == null || input.terminationDate === '')
  ) {
    return false;
  }
  return isEmployedInMonth({
    hireDate: input.hireDate,
    terminationDate: input.terminationDate,
    monthStart: input.monthStart,
    monthEnd: input.monthEnd,
  });
}

/**
 * Calendar-day proration of monthly base for partial employment in the month.
 * OT / unpaid leave still use full monthly base via dailyRate().
 */
export function prorateBaseSalaryForMonth(input: {
  baseSalary: number;
  hireDate: string | null;
  terminationDate: string | null;
  year: number;
  month: number;
}): number {
  const { baseSalary, hireDate, terminationDate, year, month } = input;
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = daysInCalendarMonth(year, month);
  const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  if (
    !isEmployedInMonth({
      hireDate,
      terminationDate,
      monthStart,
      monthEnd,
    })
  ) {
    return 0;
  }
  const serviceStart =
    hireDate != null && hireDate > monthStart ? hireDate : monthStart;
  const serviceEnd =
    terminationDate != null && terminationDate < monthEnd
      ? terminationDate
      : monthEnd;
  const days = inclusiveCalendarDays(serviceStart, serviceEnd);
  if (days <= 0) {
    return 0;
  }
  if (days >= lastDay) {
    return round4(baseSalary);
  }
  return round4((baseSalary * days) / lastDay);
}
