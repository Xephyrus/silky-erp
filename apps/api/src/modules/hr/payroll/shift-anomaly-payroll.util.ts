import { LeaveDaySession } from '@silky/common';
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
  /** AM/PM half-day session; omit/FULL keeps legacy proportional behavior. */
  session?: LeaveDaySession;
};

export type LeaveCoverage = {
  fraction: number;
  session: LeaveDaySession;
};

function inclusiveDayCount(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

/**
 * Leave coverage for a work date. AM/PM takes priority over a pure FULL
 * fraction; AM+PM on the same day is treated as a full-day waive.
 */
export function leaveCoverageForWorkDate(
  workDate: string,
  ranges: LeaveDateRange[] | undefined,
): LeaveCoverage {
  if (!ranges || ranges.length === 0) {
    return { fraction: 0, session: LeaveDaySession.FULL };
  }
  let fraction = 0;
  let hasAm = false;
  let hasPm = false;
  for (const range of ranges) {
    if (workDate < range.startDate || workDate > range.endDate) continue;
    const span = inclusiveDayCount(range.startDate, range.endDate);
    if (span <= 0) continue;
    const totalDays = range.days === undefined ? span : Number(range.days);
    if (!Number.isFinite(totalDays) || totalDays <= 0) continue;
    const session = range.session ?? LeaveDaySession.FULL;
    if (session === LeaveDaySession.AM) {
      hasAm = true;
      fraction = Math.max(fraction, 0.5);
      continue;
    }
    if (session === LeaveDaySession.PM) {
      hasPm = true;
      fraction = Math.max(fraction, 0.5);
      continue;
    }
    fraction = Math.max(fraction, Math.min(1, totalDays / span));
  }
  fraction = Math.min(1, fraction);
  if (hasAm && hasPm) {
    return { fraction: 1, session: LeaveDaySession.FULL };
  }
  if (hasAm) {
    return { fraction: Math.max(fraction, 0.5), session: LeaveDaySession.AM };
  }
  if (hasPm) {
    return { fraction: Math.max(fraction, 0.5), session: LeaveDaySession.PM };
  }
  return { fraction, session: LeaveDaySession.FULL };
}

/**
 * Fraction of a work date covered by approved leave (0..1).
 */
export function leaveFractionForWorkDate(
  workDate: string,
  ranges: LeaveDateRange[] | undefined,
): number {
  return leaveCoverageForWorkDate(workDate, ranges).fraction;
}

function normalizeCoverage(
  coverage: number | LeaveCoverage | undefined,
): LeaveCoverage {
  if (coverage == null) {
    return { fraction: 0, session: LeaveDaySession.FULL };
  }
  if (typeof coverage === 'number') {
    return {
      fraction: Math.min(1, Math.max(0, Number(coverage) || 0)),
      session: LeaveDaySession.FULL,
    };
  }
  return {
    fraction: Math.min(1, Math.max(0, Number(coverage.fraction) || 0)),
    session: coverage.session ?? LeaveDaySession.FULL,
  };
}

/**
 * Billable anomaly minutes for one compare row.
 * - Full leave (fraction ≥ 1): waive all.
 * - AM: waive up to half of expected minutes of lateness; keep early;
 *   missing punches at half expected.
 * - PM: waive up to half of expected minutes of early leave; keep late;
 *   missing punches at half expected.
 * The half-expected cap approximates the leave-covered half of a standard
 * shift; lateness/early leave beyond that half still reduces pay.
 * - FULL with fraction &lt; 1: only reduce NO_PUNCH / MISSING_OUT proportionally.
 */
export function anomalyMinutesForRow(
  row: {
    kind: ShiftAttendanceKind;
    lateMinutes: number;
    earlyLeaveMinutes: number;
    expectedMinutes: number;
  },
  coverage: number | LeaveCoverage = 0,
): number {
  const { fraction, session } = normalizeCoverage(coverage);
  if (fraction >= 1) return 0;

  const late = Math.max(0, Number(row.lateMinutes) || 0);
  const early = Math.max(0, Number(row.earlyLeaveMinutes) || 0);
  const expected = Math.max(0, Number(row.expectedMinutes) || 0);
  const halfExpected = expected * 0.5;

  if (session === LeaveDaySession.AM) {
    switch (row.kind) {
      case 'LATE':
        return Math.max(0, late - halfExpected);
      case 'EARLY_LEAVE':
        return early;
      case 'LATE_AND_EARLY':
        return Math.max(0, late - halfExpected) + early;
      case 'NO_PUNCH':
      case 'MISSING_OUT':
        return expected * 0.5;
      default:
        return 0;
    }
  }

  if (session === LeaveDaySession.PM) {
    switch (row.kind) {
      case 'LATE':
        return late;
      case 'EARLY_LEAVE':
        return Math.max(0, early - halfExpected);
      case 'LATE_AND_EARLY':
        return late + Math.max(0, early - halfExpected);
      case 'NO_PUNCH':
      case 'MISSING_OUT':
        return expected * 0.5;
      default:
        return 0;
    }
  }

  switch (row.kind) {
    case 'LATE':
    case 'EARLY_LEAVE':
    case 'LATE_AND_EARLY':
      return late + early;
    case 'NO_PUNCH':
    case 'MISSING_OUT':
      return expected * (1 - fraction);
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
    const coverage = leaveCoverageForWorkDate(
      row.workDate,
      input.leaveRangesByEmployee.get(row.employeeId),
    );
    const minutes = anomalyMinutesForRow(row, coverage);
    if (minutes <= 0) continue;
    totals.set(row.employeeId, round4((totals.get(row.employeeId) ?? 0) + minutes));
  }
  return totals;
}
