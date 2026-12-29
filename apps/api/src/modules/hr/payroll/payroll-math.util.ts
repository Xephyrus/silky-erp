import { round4 } from '../hr-date.util.js';

export const PAYROLL_DAYS_PER_MONTH = 21.75;
export const PAYROLL_HOURS_PER_DAY = 8;
export const OVERTIME_MULTIPLIER = 1.5;

export function dailyRate(baseSalary: number): number {
  return round4(baseSalary / PAYROLL_DAYS_PER_MONTH);
}

export function hourlyRate(baseSalary: number): number {
  return round4(dailyRate(baseSalary) / PAYROLL_HOURS_PER_DAY);
}

/** Per-minute rate from monthly base: base / 21.75 / 8 / 60. */
export function minuteRate(baseSalary: number): number {
  return round4(hourlyRate(baseSalary) / 60);
}

/** Shift late/early/missing deduction = minuteRate × anomaly minutes. */
export function shiftAnomalyDeduction(baseSalary: number, anomalyMinutes: number): number {
  const minutes = Math.max(0, Number(anomalyMinutes) || 0);
  return round4(minutes * minuteRate(baseSalary));
}

export function overtimePay(baseSalary: number, overtimeHours: number): number {
  return round4(overtimeHours * hourlyRate(baseSalary) * OVERTIME_MULTIPLIER);
}

/** Regular-rate pay for WO production hours (no OT multiplier). */
export function productionPay(baseSalary: number, productionHours: number): number {
  return round4(productionHours * hourlyRate(baseSalary));
}

/** Piece pay = rate × DONE WO op count. */
export function piecePay(pieceRate: number, pieceQuantity: number): number {
  const rate = Math.max(0, Number(pieceRate) || 0);
  const qty = Math.max(0, Number(pieceQuantity) || 0);
  return round4(rate * qty);
}

/**
 * Production commission = productionPay × ratePercent / 100.
 * ratePercent is 0–100 (e.g. 10 = 10%).
 */
export function commissionPay(productionPayAmount: number, ratePercent: number): number {
  const prod = Math.max(0, Number(productionPayAmount) || 0);
  const rate = Math.max(0, Number(ratePercent) || 0);
  return round4((prod * rate) / 100);
}

/** Convert reported minutes to payroll hours (4dp). */
export function minutesToPayrollHours(minutes: number): number {
  const m = Math.max(0, Number(minutes) || 0);
  return round4(m / 60);
}

export function unpaidLeaveDeduction(
  baseSalary: number,
  unpaidLeaveDays: number,
  daysInMonth = PAYROLL_DAYS_PER_MONTH,
): number {
  const days = Math.max(1, Number(daysInMonth) || PAYROLL_DAYS_PER_MONTH);
  return round4((Math.max(0, Number(baseSalary) || 0) / days) * unpaidLeaveDays);
}

export function grossPay(
  baseSalary: number,
  overtimePayAmount: number,
  unpaidLeaveDeductionAmount: number,
  productionPayAmount = 0,
  piecePayAmount = 0,
  commissionPayAmount = 0,
  shiftAnomalyDeductionAmount = 0,
): number {
  return round4(
    Math.max(
      0,
      baseSalary +
        overtimePayAmount +
        productionPayAmount +
        piecePayAmount +
        commissionPayAmount -
        unpaidLeaveDeductionAmount -
        shiftAnomalyDeductionAmount,
    ),
  );
}

/**
 * Contribution base for SI/HF: explicit base wins; else monthly baseSalary.
 */
export function resolveContributionBase(
  contributionBase: number | null | undefined,
  baseSalary: number,
): number {
  if (contributionBase != null && Number.isFinite(contributionBase) && contributionBase > 0) {
    return round4(contributionBase);
  }
  return round4(Math.max(0, Number(baseSalary) || 0));
}

/** amount = base × ratePercent / 100. */
export function contributionAmount(base: number, ratePercent: number): number {
  const b = Math.max(0, Number(base) || 0);
  const rate = Math.max(0, Number(ratePercent) || 0);
  return round4((b * rate) / 100);
}

/** Take-home pay after employee SI/HF withholdings. */
export function netPay(grossPayAmount: number, employeeSi: number, employeeHf: number): number {
  const gross = Number(grossPayAmount) || 0;
  const si = Number(employeeSi) || 0;
  const hf = Number(employeeHf) || 0;
  return round4(Math.max(0, gross - si - hf));
}

/**
 * Employee SI/HF cannot exceed gross wages. Without this cap the payroll
 * accrual credits more social payable than the gross expense it debits, and
 * the balanced-journal guard rejects the whole run.
 */
export function capEmployeeContributions(
  grossPayAmount: number,
  employeeSi: number,
  employeeHf: number,
): { employeeSi: number; employeeHf: number } {
  const gross = round4(Math.max(0, Number(grossPayAmount) || 0));
  const si = round4(Math.max(0, Number(employeeSi) || 0));
  const hf = round4(Math.max(0, Number(employeeHf) || 0));
  const total = round4(si + hf);
  if (total <= gross + 1e-9) {
    return { employeeSi: si, employeeHf: hf };
  }
  if (gross <= 0) {
    return { employeeSi: 0, employeeHf: 0 };
  }
  const cappedSi = round4(Math.min(si, (si * gross) / total));
  const cappedHf = round4(Math.max(0, gross - cappedSi));
  return {
    employeeSi: cappedSi,
    employeeHf: cappedHf,
  };
}

export function daysInCalendarMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function inclusiveCalendarDays(startIso: string, endIso: string): number {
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
  const serviceStart = hireDate != null && hireDate > monthStart ? hireDate : monthStart;
  const serviceEnd =
    terminationDate != null && terminationDate < monthEnd ? terminationDate : monthEnd;
  const days = inclusiveCalendarDays(serviceStart, serviceEnd);
  if (days <= 0) {
    return 0;
  }
  if (days >= lastDay) {
    return round4(baseSalary);
  }
  return round4((baseSalary * days) / lastDay);
}
