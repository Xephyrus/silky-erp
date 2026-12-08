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
