import { roundMinutes } from './routing-time.util.js';

export const DEFAULT_CAPACITY_HORIZON_DAYS = 7;
export const DEFAULT_CAPACITY_MINUTES_PER_DAY = 480;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Clamp horizon to a positive integer (default 7, max 90). */
export function normalizeHorizonDays(value: unknown): number {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_CAPACITY_HORIZON_DAYS;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) {
    return DEFAULT_CAPACITY_HORIZON_DAYS;
  }
  return Math.min(90, Math.floor(n));
}

/** Accept YYYY-MM-DD; reject invalid calendar dates. */
export function requireIsoDate(value: unknown, field = 'startDate'): string {
  const raw = String(value ?? '').trim();
  if (!ISO_DATE_RE.test(raw)) {
    throw new Error(`invalid:${field}`);
  }
  const [y, m, d] = raw.split('-').map((part) => Number(part));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error(`invalid:${field}`);
  }
  return raw;
}

/** Add calendar days to an ISO date (UTC date arithmetic). */
export function addIsoDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map((part) => Number(part));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Inclusive list of ISO dates for [start, start+horizonDays). */
export function isoDateRange(startDate: string, horizonDays: number): string[] {
  const days = Math.max(0, Math.floor(horizonDays));
  const out: string[] = [];
  for (let i = 0; i < days; i += 1) {
    out.push(addIsoDays(startDate, i));
  }
  return out;
}

export function capacityMinutesForHorizon(
  capacityMinutesPerDay: number,
  horizonDays: number,
): number {
  const perDay = Math.max(0, Number(capacityMinutesPerDay) || 0);
  const days = Math.max(0, Number(horizonDays) || 0);
  return roundMinutes(perDay * days);
}

/** load / capacity; 0 when capacity is 0. */
export function capacityUtilization(
  loadMinutes: number,
  capacityMinutes: number,
): number {
  const load = Math.max(0, Number(loadMinutes) || 0);
  const capacity = Math.max(0, Number(capacityMinutes) || 0);
  if (!(capacity > 0)) {
    return 0;
  }
  return roundMinutes(load / capacity);
}

/**
 * Whether a WO op contributes to capacity load:
 * firm WO (RELEASED/IN_PROGRESS) + PENDING op only.
 */
export function operationCountsTowardCapacityLoad(input: {
  workOrderStatus: string;
  operationStatus: string;
}): boolean {
  const firm =
    input.workOrderStatus === 'RELEASED' ||
    input.workOrderStatus === 'IN_PROGRESS';
  return firm && input.operationStatus === 'PENDING';
}

export type ScheduleOpInput = {
  id: string;
  plannedMinutes: number;
};

export type ScheduleOpResult = {
  id: string;
  scheduledDate: string | null;
};

/**
 * Greedy pack onto calendar days for one work center.
 * Place each op on the earliest day with enough remaining capacity for the
 * full planned minutes. Ops larger than daily capacity take the first empty
 * day (or day 0) alone and may overload that day. Ops that do not fit the
 * horizon remain unscheduled (null).
 */
export function scheduleOperationsOntoDays(input: {
  operations: ScheduleOpInput[];
  capacityMinutesPerDay: number;
  startDate: string;
  horizonDays: number;
}): ScheduleOpResult[] {
  const capacity = Math.max(0, Number(input.capacityMinutesPerDay) || 0);
  const dates = isoDateRange(input.startDate, input.horizonDays);
  const remaining = dates.map(() => capacity);
  const results: ScheduleOpResult[] = [];

  for (const op of input.operations) {
    const minutes = Math.max(0, Number(op.plannedMinutes) || 0);
    if (dates.length === 0) {
      results.push({ id: op.id, scheduledDate: null });
      continue;
    }
    if (!(capacity > 0)) {
      // Zero daily capacity: park everything on day 0 as overloaded.
      remaining[0] = roundMinutes(remaining[0] - minutes);
      results.push({ id: op.id, scheduledDate: dates[0]! });
      continue;
    }
    if (minutes > capacity) {
      let slot = remaining.findIndex((left) => left >= capacity - 1e-9);
      if (slot < 0) slot = 0;
      remaining[slot] = roundMinutes(remaining[slot]! - minutes);
      results.push({ id: op.id, scheduledDate: dates[slot]! });
      continue;
    }
    const slot = remaining.findIndex((left) => left + 1e-9 >= minutes);
    if (slot < 0) {
      results.push({ id: op.id, scheduledDate: null });
      continue;
    }
    remaining[slot] = roundMinutes(remaining[slot]! - minutes);
    results.push({ id: op.id, scheduledDate: dates[slot]! });
  }

  return results;
}
