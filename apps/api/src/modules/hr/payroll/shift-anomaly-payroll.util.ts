import type { ShiftAttendanceKind } from '@silky/contracts';
import { round4 } from '../hr-date.util.js';

export type ShiftAnomalyReportRow = {
  employeeId: string;
  workDate: string;
  shiftId: string | null;
  kind: ShiftAttendanceKind;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  expectedMinutes: number;
  /** Rule version for this work date; false excludes the row from deduction. */
  payrollDeductAnomalies?: boolean;
};

export type LeaveDateRange = {
  startDate: string;
  endDate: string;
  /**
   * Total approved leave days across the range. Omitted = every calendar day
   * fully covered; 0.5 on a one-day range = half-day leave.
   */
  days?: number;
};

function inclusiveDayCount(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

/**
 * Fraction of a work date covered by approved leave (0..1). Without AM/PM
 * leave metadata, a 0.5-day leave on a one-day range covers half the day.
 */
export function leaveFractionForWorkDate(
  workDate: string,
  ranges: LeaveDateRange[] | undefined,
): number {
  if (!ranges || ranges.length === 0) return 0;
  let fraction = 0;
  for (const range of ranges) {
    if (workDate < range.startDate || workDate > range.endDate) continue;
    const span = inclusiveDayCount(range.startDate, range.endDate);
    if (span <= 0) continue;
    const totalDays = range.days === undefined ? span : Number(range.days);
    if (!Number.isFinite(totalDays) || totalDays <= 0) continue;
    fraction = Math.max(fraction, Math.min(1, totalDays / span));
  }
  return Math.min(1, fraction);
}

/**
 * Billable anomaly minutes for one compare row. A fully approved leave day
 * waives the row; a partial-day leave only reduces missing-punch minutes
 * (NO_PUNCH / MISSING_OUT) proportionally. Late/early minutes stay billable
 * because leave has no half-day (AM/PM) metadata to know which half was off.
 */
export function anomalyMinutesForRow(
  row: {
    kind: ShiftAttendanceKind;
    lateMinutes: number;
    earlyLeaveMinutes: number;
    expectedMinutes: number;
  },
  leaveFraction = 0,
): number {
  const fraction = Math.min(1, Math.max(0, Number(leaveFraction) || 0));
  if (fraction >= 1) return 0;
  switch (row.kind) {
    case 'LATE':
    case 'EARLY_LEAVE':
    case 'LATE_AND_EARLY':
      return (
        Math.max(0, Number(row.lateMinutes) || 0) + Math.max(0, Number(row.earlyLeaveMinutes) || 0)
      );
    case 'NO_PUNCH':
    case 'MISSING_OUT':
      return Math.max(0, (Number(row.expectedMinutes) || 0) * (1 - fraction));
    default:
      return 0;
  }
}

export function workDateOverlapsLeave(
  workDate: string,
  ranges: LeaveDateRange[] | undefined,
): boolean {
  return leaveFractionForWorkDate(workDate, ranges) > 0;
}

/**
 * Sum anomaly minutes per employee for payroll.
 * Skips days on approved leave (any type) and shifts with payrollDeductAnomalies=false.
 */
export function aggregateShiftAnomalyMinutes(input: {
  rows: ShiftAnomalyReportRow[];
  leaveRangesByEmployee: Map<string, LeaveDateRange[]>;
}): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of input.rows) {
    if (!row.shiftId) continue;
    if (row.payrollDeductAnomalies === false) continue;
    const leaveFraction = leaveFractionForWorkDate(
      row.workDate,
      input.leaveRangesByEmployee.get(row.employeeId),
    );
    const minutes = anomalyMinutesForRow(row, leaveFraction);
    if (minutes <= 0) continue;
    totals.set(row.employeeId, round4((totals.get(row.employeeId) ?? 0) + minutes));
  }
  return totals;
}
