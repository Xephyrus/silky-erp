import {
  CapacityScheduleMode,
  CapacityScheduleObjective,
} from '@silky/common';
import {
  resolveChangeoverMinutes,
  type ChangeoverRuleInput,
} from './changeover.util.js';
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

export type ScheduleSegment = {
  date: string;
  minutes: number;
};

export type ScheduleOpInput = {
  id: string;
  plannedMinutes: number;
  workOrderId?: string;
  /** Finished-good item id for changeover matrix lookup. */
  itemId?: string | null;
  sequence?: number;
  workCenterId?: string;
  dueDate?: string | null;
};

export type ScheduleOpResult = {
  id: string;
  scheduledDate: string | null;
  scheduledEndDate: string | null;
  segments: ScheduleSegment[] | null;
  /** Extra minutes packed when previous op on the WC was a different WO. */
  changeoverMinutesApplied: number;
};

export function normalizeScheduleMode(
  raw: string | null | undefined,
): CapacityScheduleMode {
  const value = String(raw ?? CapacityScheduleMode.FORWARD)
    .trim()
    .toUpperCase();
  if (value === CapacityScheduleMode.BACKWARD) {
    return CapacityScheduleMode.BACKWARD;
  }
  if (value === CapacityScheduleMode.FORWARD || value === '') {
    return CapacityScheduleMode.FORWARD;
  }
  throw new Error('manufacturing.capacity.invalidMode');
}

export function normalizeScheduleObjective(
  raw: string | null | undefined,
): CapacityScheduleObjective {
  const value = String(raw ?? CapacityScheduleObjective.SEQUENCE)
    .trim()
    .toUpperCase();
  if (value === CapacityScheduleObjective.DUE_DATE) {
    return CapacityScheduleObjective.DUE_DATE;
  }
  if (value === CapacityScheduleObjective.MIN_CHANGEOVER) {
    return CapacityScheduleObjective.MIN_CHANGEOVER;
  }
  if (
    value === CapacityScheduleObjective.SEQUENCE ||
    value === '' ||
    value === 'NONE'
  ) {
    return CapacityScheduleObjective.SEQUENCE;
  }
  throw new Error('manufacturing.capacity.invalidObjective');
}

export type ScheduleWorkOrderMeta = {
  workOrderId: string;
  itemId?: string | null;
  dueDate?: string | null;
};

/**
 * Order distinct WOs for packing. Same-WO op sequence stays intact later.
 */
export function orderWorkOrdersForSchedule(input: {
  workOrders: ScheduleWorkOrderMeta[];
  objective?: CapacityScheduleObjective | string;
  changeoverByCenter?: Map<string, number> | Record<string, number>;
  changeoverRulesByCenter?:
    | Map<string, ChangeoverRuleInput[]>
    | Record<string, ChangeoverRuleInput[]>;
  /** Representative workCenterId per WO (first PENDING op) for changeover. */
  primaryCenterByWorkOrder?: Map<string, string> | Record<string, string>;
}): string[] {
  const objective = normalizeScheduleObjective(input.objective);
  const unique = new Map<string, ScheduleWorkOrderMeta>();
  for (const row of input.workOrders) {
    const id = String(row.workOrderId ?? '').trim();
    if (!id || unique.has(id)) continue;
    unique.set(id, {
      workOrderId: id,
      itemId: row.itemId ?? null,
      dueDate: row.dueDate ?? null,
    });
  }
  const list = [...unique.values()];
  if (list.length <= 1) {
    return list.map((row) => row.workOrderId);
  }

  if (objective === CapacityScheduleObjective.DUE_DATE) {
    return list
      .sort((a, b) => {
        const da = a.dueDate?.trim() || '';
        const db = b.dueDate?.trim() || '';
        if (da && db && da !== db) return da.localeCompare(db);
        if (da && !db) return -1;
        if (!da && db) return 1;
        return a.workOrderId.localeCompare(b.workOrderId);
      })
      .map((row) => row.workOrderId);
  }

  if (objective === CapacityScheduleObjective.MIN_CHANGEOVER) {
    const changeoverMap =
      input.changeoverByCenter instanceof Map
        ? input.changeoverByCenter
        : new Map(Object.entries(input.changeoverByCenter ?? {}));
    const rulesMap =
      input.changeoverRulesByCenter instanceof Map
        ? input.changeoverRulesByCenter
        : new Map(Object.entries(input.changeoverRulesByCenter ?? {}));
    const centerMap =
      input.primaryCenterByWorkOrder instanceof Map
        ? input.primaryCenterByWorkOrder
        : new Map(Object.entries(input.primaryCenterByWorkOrder ?? {}));

    const byDue = [...list].sort((a, b) => {
      const da = a.dueDate?.trim() || '';
      const db = b.dueDate?.trim() || '';
      if (da && db && da !== db) return da.localeCompare(db);
      if (da && !db) return -1;
      if (!da && db) return 1;
      return a.workOrderId.localeCompare(b.workOrderId);
    });
    const remaining = new Map(byDue.map((row) => [row.workOrderId, row]));
    const ordered: string[] = [];
    let current = byDue[0]!;
    ordered.push(current.workOrderId);
    remaining.delete(current.workOrderId);

    while (remaining.size > 0) {
      let bestId: string | null = null;
      let bestCost = Number.POSITIVE_INFINITY;
      for (const candidate of remaining.values()) {
        const centerId =
          centerMap.get(candidate.workOrderId) ??
          centerMap.get(current.workOrderId) ??
          'default';
        const cost = resolveChangeoverMinutes({
          previousWorkOrderId: current.workOrderId,
          nextWorkOrderId: candidate.workOrderId,
          previousItemId: current.itemId,
          nextItemId: candidate.itemId,
          defaultMinutes: Number(changeoverMap.get(centerId) ?? 0),
          rules: rulesMap.get(centerId) ?? [],
        });
        const tie = candidate.workOrderId.localeCompare(bestId ?? '');
        if (
          cost < bestCost - 1e-9 ||
          (Math.abs(cost - bestCost) <= 1e-9 &&
            (bestId == null || tie < 0))
        ) {
          bestCost = cost;
          bestId = candidate.workOrderId;
        }
      }
      const next = remaining.get(bestId!)!;
      ordered.push(next.workOrderId);
      remaining.delete(next.workOrderId);
      current = next;
    }
    return ordered;
  }

  return list
    .sort((a, b) => a.workOrderId.localeCompare(b.workOrderId))
    .map((row) => row.workOrderId);
}

export type ScheduleScoreMetrics = {
  unscheduledCount: number;
  tardinessDays: number;
  changeoverMinutes: number;
  /** Lexicographic score: unscheduled×1e6 + tardiness×1e3 + changeover. */
  score: number;
};

function isoDateDiffDays(later: string, earlier: string): number {
  const [y1, m1, d1] = later.split('-').map((part) => Number(part));
  const [y0, m0, d0] = earlier.split('-').map((part) => Number(part));
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t0 = Date.UTC(y0, m0 - 1, d0);
  return Math.round((t1 - t0) / 86_400_000);
}

/**
 * Score a packed schedule (lower is better).
 * Tardiness uses each WO's latest scheduledEndDate vs the real dueDate
 * (never the BACKWARD pack-anchor clamp into the horizon window).
 */
export function scoreCapacitySchedule(input: {
  operations: ScheduleOpInput[];
  results: ScheduleOpResult[];
}): ScheduleScoreMetrics {
  const byId = new Map(input.results.map((row) => [row.id, row]));
  let unscheduledCount = 0;
  let changeoverMinutes = 0;
  const woEnd = new Map<string, string>();
  const woDue = new Map<string, string>();

  for (const op of input.operations) {
    const packed = byId.get(op.id);
    const woId = String(op.workOrderId ?? op.id);
    if (op.dueDate?.trim()) {
      woDue.set(woId, op.dueDate.trim());
    }
    if (!packed?.scheduledDate) {
      unscheduledCount += 1;
      continue;
    }
    changeoverMinutes = roundMinutes(
      changeoverMinutes + Number(packed.changeoverMinutesApplied ?? 0),
    );
    const end = packed.scheduledEndDate ?? packed.scheduledDate;
    const prev = woEnd.get(woId);
    if (!prev || end > prev) {
      woEnd.set(woId, end);
    }
  }

  let tardinessDays = 0;
  for (const [woId, end] of woEnd) {
    const due = woDue.get(woId);
    if (!due || end <= due) continue;
    tardinessDays += Math.max(0, isoDateDiffDays(end, due));
  }

  const score =
    unscheduledCount * 1_000_000 +
    tardinessDays * 1_000 +
    changeoverMinutes;
  return {
    unscheduledCount,
    tardinessDays: roundMinutes(tardinessDays),
    changeoverMinutes: roundMinutes(changeoverMinutes),
    score: roundMinutes(score),
  };
}

export function serializeScheduledSegments(
  segments: ScheduleSegment[] | null | undefined,
): string | null {
  if (!segments || segments.length === 0) return null;
  return JSON.stringify(
    segments.map((row) => ({
      date: row.date,
      minutes: roundMinutes(row.minutes),
    })),
  );
}

export function parseScheduledSegments(
  raw: string | null | undefined,
): ScheduleSegment[] | null {
  if (raw == null || String(raw).trim() === '') return null;
  try {
    const parsed = JSON.parse(String(raw)) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const out: ScheduleSegment[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue;
      const date = String((row as { date?: unknown }).date ?? '').trim();
      const minutes = Number((row as { minutes?: unknown }).minutes);
      if (!ISO_DATE_RE.test(date) || !Number.isFinite(minutes) || minutes < 0) {
        continue;
      }
      out.push({ date, minutes: roundMinutes(minutes) });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function emptyResult(id: string): ScheduleOpResult {
  return {
    id,
    scheduledDate: null,
    scheduledEndDate: null,
    segments: null,
    changeoverMinutesApplied: 0,
  };
}

function resultFromSegments(
  id: string,
  segments: ScheduleSegment[],
  changeoverMinutesApplied = 0,
): ScheduleOpResult {
  if (segments.length === 0) return emptyResult(id);
  const ordered = [...segments].sort((a, b) => a.date.localeCompare(b.date));
  return {
    id,
    scheduledDate: ordered[0]!.date,
    scheduledEndDate: ordered[ordered.length - 1]!.date,
    segments: ordered,
    changeoverMinutesApplied: roundMinutes(
      Math.max(0, Number(changeoverMinutesApplied) || 0),
    ),
  };
}

function clampDateIndex(
  dates: string[],
  iso: string | null | undefined,
  fallbackIndex: number,
): number {
  if (!iso || dates.length === 0) return fallbackIndex;
  if (iso <= dates[0]!) return 0;
  if (iso >= dates[dates.length - 1]!) return dates.length - 1;
  const exact = dates.indexOf(iso);
  if (exact >= 0) return exact;
  // iso inside range but not a listed day (should not happen) → nearest earlier
  for (let i = dates.length - 1; i >= 0; i -= 1) {
    if (dates[i]! <= iso) return i;
  }
  return fallbackIndex;
}

/**
 * Finite-capacity pack with optional cross-day split and FORWARD/BACKWARD.
 * Same-WO sequence: FORWARD start ≥ prior end; BACKWARD end ≤ next start.
 * Different-WO consecutive ops on the same WC consume matrix / WC default minutes.
 */
export function scheduleCapacityOperations(input: {
  operations: ScheduleOpInput[];
  /** workCenterId → daily capacity minutes */
  capacityByCenter: Map<string, number> | Record<string, number>;
  /** workCenterId → fallback changeover minutes between different WOs */
  changeoverByCenter?: Map<string, number> | Record<string, number>;
  /** workCenterId → FG→FG changeover rules (matrix lite) */
  changeoverRulesByCenter?:
    | Map<string, ChangeoverRuleInput[]>
    | Record<string, ChangeoverRuleInput[]>;
  startDate: string;
  horizonDays: number;
  mode?: CapacityScheduleMode | string;
  /** Default true: split across days. false keeps whole-op / overload semantics. */
  allowSplit?: boolean;
  /**
   * Explicit WO packing order (from objective heuristic).
   * When omitted, falls back to SEQUENCE (workOrderId localeCompare).
   */
  workOrderOrder?: string[];
}): ScheduleOpResult[] {
  const mode = normalizeScheduleMode(input.mode);
  const allowSplit = input.allowSplit !== false;
  const dates = isoDateRange(input.startDate, input.horizonDays);
  const capacityMap =
    input.capacityByCenter instanceof Map
      ? input.capacityByCenter
      : new Map(Object.entries(input.capacityByCenter));
  const changeoverMap =
    input.changeoverByCenter instanceof Map
      ? input.changeoverByCenter
      : new Map(Object.entries(input.changeoverByCenter ?? {}));
  const changeoverRulesMap =
    input.changeoverRulesByCenter instanceof Map
      ? input.changeoverRulesByCenter
      : new Map(Object.entries(input.changeoverRulesByCenter ?? {}));

  const remaining = new Map<string, number[]>();
  const ensureCenter = (centerId: string) => {
    if (remaining.has(centerId)) return;
    const cap = Math.max(0, Number(capacityMap.get(centerId)) || 0);
    remaining.set(
      centerId,
      dates.map(() => cap),
    );
  };
  for (const centerId of capacityMap.keys()) {
    ensureCenter(centerId);
  }
  for (const op of input.operations) {
    ensureCenter(String(op.workCenterId ?? 'default'));
  }

  const resultsById = new Map<string, ScheduleOpResult>();
  /** FORWARD: last end date per WO after packing lower sequences. */
  const woLastEnd = new Map<string, string>();
  /** BACKWARD: earliest start date per WO after packing higher sequences. */
  const woNextStart = new Map<string, string>();
  /** Last successfully packed WO + FG per work center (for changeover). */
  const lastPackedByCenter = new Map<
    string,
    { workOrderId: string; itemId: string | null }
  >();

  const woRank = new Map<string, number>();
  if (input.workOrderOrder?.length) {
    input.workOrderOrder.forEach((id, index) => {
      const key = String(id);
      if (!woRank.has(key)) woRank.set(key, index);
    });
  }

  const ordered = [...input.operations].sort((a, b) => {
    const woA = String(a.workOrderId ?? a.id);
    const woB = String(b.workOrderId ?? b.id);
    const rankA = woRank.has(woA)
      ? woRank.get(woA)!
      : Number.MAX_SAFE_INTEGER;
    const rankB = woRank.has(woB)
      ? woRank.get(woB)!
      : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    if (!woRank.size) {
      const byWo = woA.localeCompare(woB);
      if (byWo !== 0) return byWo;
    } else {
      const byWo = woA.localeCompare(woB);
      if (byWo !== 0 && rankA === Number.MAX_SAFE_INTEGER) return byWo;
    }
    const seqA = Number(a.sequence ?? 0);
    const seqB = Number(b.sequence ?? 0);
    return mode === CapacityScheduleMode.BACKWARD ? seqB - seqA : seqA - seqB;
  });

  for (const op of ordered) {
    const id = op.id;
    const woId = String(op.workOrderId ?? id);
    const itemId = op.itemId == null ? null : String(op.itemId);
    const centerId = String(op.workCenterId ?? 'default');
    const minutes = Math.max(0, Number(op.plannedMinutes) || 0);
    const rem = remaining.get(centerId)!;
    const capacity = Math.max(0, Number(capacityMap.get(centerId)) || 0);
    const previous = lastPackedByCenter.get(centerId);
    // FORWARD: lastPacked is chronologically earlier → lastPacked → current.
    // BACKWARD: lastPacked is chronologically later → current → lastPacked.
    const changeover =
      mode === CapacityScheduleMode.BACKWARD
        ? resolveChangeoverMinutes({
            previousWorkOrderId: woId,
            nextWorkOrderId: previous?.workOrderId,
            previousItemId: itemId,
            nextItemId: previous?.itemId ?? null,
            defaultMinutes: Number(changeoverMap.get(centerId) ?? 0),
            rules: changeoverRulesMap.get(centerId) ?? [],
          })
        : resolveChangeoverMinutes({
            previousWorkOrderId: previous?.workOrderId,
            nextWorkOrderId: woId,
            previousItemId: previous?.itemId,
            nextItemId: itemId,
            defaultMinutes: Number(changeoverMap.get(centerId) ?? 0),
            rules: changeoverRulesMap.get(centerId) ?? [],
          });
    const packMinutes = roundMinutes(minutes + changeover);

    if (dates.length === 0) {
      resultsById.set(id, emptyResult(id));
      continue;
    }

    if (!(capacity > 0)) {
      // Zero capacity: park on constrained day as overloaded (legacy).
      const dayIdx =
        mode === CapacityScheduleMode.BACKWARD
          ? clampDateIndex(
              dates,
              woNextStart.get(woId) ?? op.dueDate ?? dates[dates.length - 1]!,
              dates.length - 1,
            )
          : clampDateIndex(dates, woLastEnd.get(woId), 0);
      rem[dayIdx] = roundMinutes(rem[dayIdx]! - packMinutes);
      const packed = resultFromSegments(
        id,
        [{ date: dates[dayIdx]!, minutes: packMinutes }],
        changeover,
      );
      resultsById.set(id, packed);
      lastPackedByCenter.set(centerId, { workOrderId: woId, itemId });
      if (mode === CapacityScheduleMode.FORWARD) {
        woLastEnd.set(woId, packed.scheduledEndDate!);
      } else {
        woNextStart.set(woId, packed.scheduledDate!);
      }
      continue;
    }

    let packed: ScheduleOpResult;
    if (mode === CapacityScheduleMode.BACKWARD) {
      packed = packBackward({
        id,
        minutes: packMinutes,
        rem,
        dates,
        capacity,
        allowSplit,
        dueDate: op.dueDate,
        nextStart: woNextStart.get(woId) ?? null,
        changeoverMinutesApplied: changeover,
      });
      if (packed.scheduledDate) {
        woNextStart.set(woId, packed.scheduledDate);
        lastPackedByCenter.set(centerId, { workOrderId: woId, itemId });
      }
    } else {
      packed = packForward({
        id,
        minutes: packMinutes,
        rem,
        dates,
        capacity,
        allowSplit,
        priorEnd: woLastEnd.get(woId) ?? null,
        changeoverMinutesApplied: changeover,
      });
      if (packed.scheduledEndDate) {
        woLastEnd.set(woId, packed.scheduledEndDate);
        lastPackedByCenter.set(centerId, { workOrderId: woId, itemId });
      }
    }
    resultsById.set(id, packed);
  }

  return input.operations.map(
    (op) => resultsById.get(op.id) ?? emptyResult(op.id),
  );
}

function packForward(input: {
  id: string;
  minutes: number;
  rem: number[];
  dates: string[];
  capacity: number;
  allowSplit: boolean;
  priorEnd: string | null;
  changeoverMinutesApplied?: number;
}): ScheduleOpResult {
  const {
    id,
    minutes,
    rem,
    dates,
    capacity,
    allowSplit,
    priorEnd,
    changeoverMinutesApplied = 0,
  } = input;
  const earliest = clampDateIndex(dates, priorEnd, 0);

  if (!allowSplit) {
    if (minutes > capacity) {
      let slot = -1;
      for (let i = earliest; i < dates.length; i += 1) {
        if (rem[i]! >= capacity - 1e-9) {
          slot = i;
          break;
        }
      }
      if (slot < 0) slot = earliest;
      rem[slot] = roundMinutes(rem[slot]! - minutes);
      return resultFromSegments(
        id,
        [{ date: dates[slot]!, minutes }],
        changeoverMinutesApplied,
      );
    }
    for (let i = earliest; i < dates.length; i += 1) {
      if (rem[i]! + 1e-9 >= minutes) {
        rem[i] = roundMinutes(rem[i]! - minutes);
        return resultFromSegments(
          id,
          [{ date: dates[i]!, minutes }],
          changeoverMinutesApplied,
        );
      }
    }
    return emptyResult(id);
  }

  let left = minutes;
  const segments: ScheduleSegment[] = [];
  for (let i = earliest; i < dates.length && left > 1e-9; i += 1) {
    const take = Math.min(rem[i]!, left);
    if (take > 1e-9) {
      const mins = roundMinutes(take);
      segments.push({ date: dates[i]!, minutes: mins });
      rem[i] = roundMinutes(rem[i]! - mins);
      left = roundMinutes(left - mins);
    }
  }
  if (left > 1e-9) return emptyResult(id);
  return resultFromSegments(id, segments, changeoverMinutesApplied);
}

function packBackward(input: {
  id: string;
  minutes: number;
  rem: number[];
  dates: string[];
  capacity: number;
  allowSplit: boolean;
  dueDate: string | null | undefined;
  nextStart: string | null;
  changeoverMinutesApplied?: number;
}): ScheduleOpResult {
  const {
    id,
    minutes,
    rem,
    dates,
    capacity,
    allowSplit,
    dueDate,
    nextStart,
    changeoverMinutesApplied = 0,
  } = input;
  let anchorIso = dueDate ?? dates[dates.length - 1]!;
  if (nextStart && nextStart < anchorIso) {
    anchorIso = nextStart;
  }
  const latest = clampDateIndex(dates, anchorIso, dates.length - 1);

  if (!allowSplit) {
    if (minutes > capacity) {
      let slot = -1;
      for (let i = latest; i >= 0; i -= 1) {
        if (rem[i]! >= capacity - 1e-9) {
          slot = i;
          break;
        }
      }
      if (slot < 0) slot = latest;
      rem[slot] = roundMinutes(rem[slot]! - minutes);
      return resultFromSegments(
        id,
        [{ date: dates[slot]!, minutes }],
        changeoverMinutesApplied,
      );
    }
    for (let i = latest; i >= 0; i -= 1) {
      if (rem[i]! + 1e-9 >= minutes) {
        rem[i] = roundMinutes(rem[i]! - minutes);
        return resultFromSegments(
          id,
          [{ date: dates[i]!, minutes }],
          changeoverMinutesApplied,
        );
      }
    }
    return emptyResult(id);
  }

  let left = minutes;
  const segments: ScheduleSegment[] = [];
  for (let i = latest; i >= 0 && left > 1e-9; i -= 1) {
    const take = Math.min(rem[i]!, left);
    if (take > 1e-9) {
      const mins = roundMinutes(take);
      segments.push({ date: dates[i]!, minutes: mins });
      rem[i] = roundMinutes(rem[i]! - mins);
      left = roundMinutes(left - mins);
    }
  }
  if (left > 1e-9) return emptyResult(id);
  return resultFromSegments(id, segments, changeoverMinutesApplied);
}

/**
 * Single-WC greedy pack (legacy API). Defaults: FORWARD, allowSplit=false
 * so oversized ops still overload one day as before.
 */
export function scheduleOperationsOntoDays(input: {
  operations: Array<{ id: string; plannedMinutes: number }>;
  capacityMinutesPerDay: number;
  startDate: string;
  horizonDays: number;
  mode?: CapacityScheduleMode | string;
  allowSplit?: boolean;
}): ScheduleOpResult[] {
  return scheduleCapacityOperations({
    operations: input.operations.map((op) => ({
      id: op.id,
      plannedMinutes: op.plannedMinutes,
      workOrderId: op.id,
      sequence: 0,
      workCenterId: 'default',
    })),
    capacityByCenter: { default: input.capacityMinutesPerDay },
    startDate: input.startDate,
    horizonDays: input.horizonDays,
    mode: input.mode ?? CapacityScheduleMode.FORWARD,
    allowSplit: input.allowSplit ?? false,
  });
}
