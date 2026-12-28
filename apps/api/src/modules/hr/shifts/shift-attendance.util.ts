import type { ShiftAttendanceKind } from '@silky/contracts';
import {
  businessTimeZone,
  zonedWallClockToUtc,
} from '../../../common/business-date.js';

export type ShiftWindow = {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  workWeekdays: number;
};

export type ShiftDayEval = {
  kind: ShiftAttendanceKind;
  firstPunchAt: Date | null;
  lastPunchAt: Date | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
  expectedMinutes: number;
};

export type ShiftResolveSource = 'ROSTER' | 'DEFAULT' | 'OFF' | 'NO_SHIFT';

export type ResolvedShiftDay = {
  source: ShiftResolveSource;
  shiftId: string | null;
  /** When source is ROSTER with a shift, weekday mask should be ignored. */
  ignoreWeekdayMask: boolean;
};

/**
 * Roster row (if any) wins over employee defaultShiftId.
 * rosterShiftId === null with hasRoster → explicit OFF.
 */
export function resolveShiftForDay(input: {
  /** Present when a roster entry exists for the day. */
  hasRoster: boolean;
  rosterShiftId: string | null | undefined;
  defaultShiftId: string | null | undefined;
}): ResolvedShiftDay {
  if (input.hasRoster) {
    if (input.rosterShiftId == null || input.rosterShiftId === '') {
      return { source: 'OFF', shiftId: null, ignoreWeekdayMask: true };
    }
    return {
      source: 'ROSTER',
      shiftId: String(input.rosterShiftId),
      ignoreWeekdayMask: true,
    };
  }
  if (input.defaultShiftId) {
    return {
      source: 'DEFAULT',
      shiftId: String(input.defaultShiftId),
      ignoreWeekdayMask: false,
    };
  }
  return { source: 'NO_SHIFT', shiftId: null, ignoreWeekdayMask: false };
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Parse HH:mm → minutes from midnight; null if invalid. */
export function parseHhMm(value: string): number | null {
  const m = HHMM.exec(String(value ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function assertHhMm(value: string, field: string): string {
  const trimmed = String(value ?? '').trim();
  if (parseHhMm(trimmed) == null) {
    throw new Error(`hr.shift.invalidTime:${field}`);
  }
  return trimmed;
}

/**
 * bit0=Mon … bit6=Sun. ISO date uses UTC calendar day.
 */
export function isWorkday(workWeekdays: number, isoDate: string): boolean {
  const mask = Number(workWeekdays) & 127;
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return false;
  const jsDay = d.getUTCDay(); // 0=Sun
  const bit = jsDay === 0 ? 6 : jsDay - 1;
  return (mask & (1 << bit)) !== 0;
}

/** Span from start→end in minutes, overnight-aware, minus break. */
export function expectedMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 0,
): number {
  const start = parseHhMm(startTime);
  const end = parseHhMm(endTime);
  if (start == null || end == null) return 0;
  let span = end - start;
  if (span <= 0) span += 24 * 60;
  const brk = Math.max(0, Math.floor(Number(breakMinutes) || 0));
  return Math.max(0, span - brk);
}

export function isOvernightShift(startTime: string, endTime: string): boolean {
  const start = parseHhMm(startTime);
  const end = parseHhMm(endTime);
  if (start == null || end == null) return false;
  return end <= start;
}

/**
 * Shift window bounds as UTC instants for a workDate wall clock in timeZone.
 */
export function shiftWindowBounds(input: {
  workDate: string;
  startTime: string;
  endTime: string;
  timeZone?: string;
}): { start: Date; end: Date } | null {
  const timeZone = input.timeZone ?? businessTimeZone();
  const start = zonedWallClockToUtc(input.workDate, input.startTime, timeZone);
  let end = zonedWallClockToUtc(input.workDate, input.endTime, timeZone);
  if (!start || !end) return null;
  if (end.getTime() <= start.getTime()) {
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }
  return { start, end };
}

const DEFAULT_COLLECT_PAD_MS = 6 * 60 * 60 * 1000;

/**
 * Collect punches that belong to a shift day (overnight-aware).
 * Includes a pad before start / after end so late/early punches still match.
 */
export function collectPunchesForShiftDay(input: {
  workDate: string;
  shift: Pick<ShiftWindow, 'startTime' | 'endTime'>;
  punches: Date[];
  timeZone?: string;
  padMs?: number;
}): Date[] {
  const bounds = shiftWindowBounds({
    workDate: input.workDate,
    startTime: input.shift.startTime,
    endTime: input.shift.endTime,
    timeZone: input.timeZone,
  });
  if (!bounds) return [];
  const pad = Math.max(0, Number(input.padMs) || DEFAULT_COLLECT_PAD_MS);
  const from = bounds.start.getTime() - pad;
  const to = bounds.end.getTime() + pad;
  return [...input.punches]
    .filter((p) => p instanceof Date && !Number.isNaN(p.getTime()))
    .filter((p) => {
      const t = p.getTime();
      return t >= from && t <= to;
    })
    .sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Evaluate one employee-day against a shift using punch timestamps.
 * Shift HH:mm is interpreted in `timeZone` (default business TZ).
 */
export function evaluateShiftDay(input: {
  shift: ShiftWindow;
  workDate: string;
  punches: Date[];
  /** When true (roster override), skip workWeekdays mask. */
  ignoreWeekdayMask?: boolean;
  /** IANA TZ for shift wall clock; defaults to BUSINESS_TIMEZONE. */
  timeZone?: string;
}): ShiftDayEval {
  const timeZone = input.timeZone ?? businessTimeZone();
  const expected = expectedMinutes(
    input.shift.startTime,
    input.shift.endTime,
    input.shift.breakMinutes,
  );
  const empty: ShiftDayEval = {
    kind: 'OFF',
    firstPunchAt: null,
    lastPunchAt: null,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    workedMinutes: 0,
    expectedMinutes: expected,
  };

  if (
    !input.ignoreWeekdayMask &&
    !isWorkday(input.shift.workWeekdays, input.workDate)
  ) {
    return { ...empty, kind: 'OFF', expectedMinutes: 0 };
  }

  const sorted = [...input.punches]
    .filter((p) => p instanceof Date && !Number.isNaN(p.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  if (sorted.length === 0) {
    return { ...empty, kind: 'NO_PUNCH' };
  }

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const workedMinutes = Math.max(
    0,
    Math.round((last.getTime() - first.getTime()) / 60000),
  );

  if (sorted.length === 1) {
    return {
      kind: 'MISSING_OUT',
      firstPunchAt: first,
      lastPunchAt: first,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      workedMinutes: 0,
      expectedMinutes: expected,
    };
  }

  const bounds = shiftWindowBounds({
    workDate: input.workDate,
    startTime: input.shift.startTime,
    endTime: input.shift.endTime,
    timeZone,
  });
  if (!bounds) {
    return { ...empty, kind: 'NO_PUNCH' };
  }

  const graceLate = Math.max(0, Math.floor(input.shift.lateGraceMinutes || 0));
  const graceEarly = Math.max(
    0,
    Math.floor(input.shift.earlyLeaveGraceMinutes || 0),
  );

  const lateThreshold = bounds.start.getTime() + graceLate * 60000;
  const earlyThreshold = bounds.end.getTime() - graceEarly * 60000;

  const lateMinutes =
    first.getTime() > lateThreshold
      ? Math.round((first.getTime() - bounds.start.getTime()) / 60000)
      : 0;
  const earlyLeaveMinutes =
    last.getTime() < earlyThreshold
      ? Math.round((bounds.end.getTime() - last.getTime()) / 60000)
      : 0;

  let kind: ShiftAttendanceKind = 'OK';
  if (lateMinutes > 0 && earlyLeaveMinutes > 0) kind = 'LATE_AND_EARLY';
  else if (lateMinutes > 0) kind = 'LATE';
  else if (earlyLeaveMinutes > 0) kind = 'EARLY_LEAVE';

  return {
    kind,
    firstPunchAt: first,
    lastPunchAt: last,
    lateMinutes,
    earlyLeaveMinutes,
    workedMinutes,
    expectedMinutes: expected,
  };
}
