export type ShiftRuleVersion = {
  /** Inclusive ISO date (YYYY-MM-DD) from which this rule applies. */
  effectiveFrom: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  workWeekdays: number;
  payrollDeductAnomalies: boolean;
};

export type ShiftRuleFields = Omit<ShiftRuleVersion, 'effectiveFrom'>;

export const INITIAL_SHIFT_RULE_EFFECTIVE_FROM = '1970-01-01';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function asNonNegativeInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

function asTime(value: unknown, fallback: string): string {
  const text = String(value ?? '').trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : fallback;
}

function asWeekdays(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 127) return 31;
  return n;
}

/** Normalize the penalty-relevant fields of a work shift. */
export function shiftRuleFieldsFromRow(row: {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  workWeekdays: number;
  payrollDeductAnomalies?: boolean | null;
}): ShiftRuleFields {
  return {
    startTime: asTime(row.startTime, '09:00'),
    endTime: asTime(row.endTime, '18:00'),
    breakMinutes: asNonNegativeInt(row.breakMinutes),
    lateGraceMinutes: asNonNegativeInt(row.lateGraceMinutes),
    earlyLeaveGraceMinutes: asNonNegativeInt(row.earlyLeaveGraceMinutes),
    workWeekdays: asWeekdays(row.workWeekdays),
    payrollDeductAnomalies: row.payrollDeductAnomalies === true,
  };
}

export function parseShiftRuleHistory(raw: string | null | undefined): ShiftRuleVersion[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ShiftRuleVersion[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const effectiveFrom = String(row.effectiveFrom ?? '').trim();
      if (!ISO_DATE.test(effectiveFrom)) continue;
      const fields = shiftRuleFieldsFromRow({
        startTime: String(row.startTime ?? ''),
        endTime: String(row.endTime ?? ''),
        breakMinutes: Number(row.breakMinutes ?? 0),
        lateGraceMinutes: Number(row.lateGraceMinutes ?? 0),
        earlyLeaveGraceMinutes: Number(row.earlyLeaveGraceMinutes ?? 0),
        workWeekdays: Number(row.workWeekdays ?? 31),
        payrollDeductAnomalies: row.payrollDeductAnomalies === true,
      });
      out.push({ effectiveFrom, ...fields });
    }
    out.sort((a, b) =>
      a.effectiveFrom < b.effectiveFrom ? -1 : a.effectiveFrom > b.effectiveFrom ? 1 : 0,
    );
    return out;
  } catch {
    return [];
  }
}

/**
 * Rule history for a shift row. Legacy rows (no JSON yet) fall back to a
 * single version effective from 1970-01-01 using the current field values.
 */
export function shiftRuleHistoryFromRow(row: {
  penaltyRuleHistoryJson?: string | null;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  workWeekdays: number;
  payrollDeductAnomalies?: boolean | null;
}): ShiftRuleVersion[] {
  const parsed = parseShiftRuleHistory(row.penaltyRuleHistoryJson);
  if (parsed.length > 0) return parsed;
  return [
    {
      effectiveFrom: INITIAL_SHIFT_RULE_EFFECTIVE_FROM,
      ...shiftRuleFieldsFromRow(row),
    },
  ];
}

/** Resolve the rule version in effect on a work date. Falls back to the earliest version. */
export function resolveShiftRuleForDate(
  history: ShiftRuleVersion[],
  workDate: string,
): ShiftRuleVersion | null {
  if (history.length === 0) return null;
  let chosen = history[0]!;
  for (const version of history) {
    if (version.effectiveFrom <= workDate) {
      chosen = version;
    } else {
      break;
    }
  }
  return chosen;
}

export function shiftRuleFieldsEqual(a: ShiftRuleFields, b: ShiftRuleFields): boolean {
  return (
    a.startTime === b.startTime &&
    a.endTime === b.endTime &&
    a.breakMinutes === b.breakMinutes &&
    a.lateGraceMinutes === b.lateGraceMinutes &&
    a.earlyLeaveGraceMinutes === b.earlyLeaveGraceMinutes &&
    a.workWeekdays === b.workWeekdays &&
    a.payrollDeductAnomalies === b.payrollDeductAnomalies
  );
}

export function latestShiftRule(history: ShiftRuleVersion[]): ShiftRuleVersion | null {
  return history.length > 0 ? history[history.length - 1]! : null;
}

/**
 * Add a rule version. A second change on the same effective date replaces the
 * previous version for that date; callers should reject backdating before the
 * latest version.
 */
export function appendShiftRuleVersion(
  history: ShiftRuleVersion[],
  version: ShiftRuleVersion,
): ShiftRuleVersion[] {
  const latest = latestShiftRule(history);
  if (latest && version.effectiveFrom === latest.effectiveFrom) {
    return [...history.slice(0, -1), version];
  }
  return [...history, version];
}
