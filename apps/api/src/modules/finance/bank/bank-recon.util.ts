import { BadRequestException } from '@nestjs/common';
import { round4 } from '../gl/gl-math.util.js';

export function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  return trimmed;
}

export function requireFiniteNumber(value: unknown, field: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new BadRequestException({ message: 'common.fieldMustBeFinite', args: { field: field } });
  }
  return round4(n);
}

/** Absolute calendar-day distance between ISO dates (YYYY-MM-DD). */
export function isoDateDayDelta(a: string, b: string): number {
  const msA = Date.parse(`${a.slice(0, 10)}T00:00:00.000Z`);
  const msB = Date.parse(`${b.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return Number.POSITIVE_INFINITY;
  return Math.round(Math.abs(msA - msB) / 86_400_000);
}

/** Shift an ISO date (YYYY-MM-DD) by whole days (UTC calendar). */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return isoDate.slice(0, 10);
  const next = new Date(ms + deltaDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export type SuggestBankReconLine = {
  id: string;
  txnDate: string;
  amount: number;
  matchedJournalLineId?: string | null;
};

export type SuggestBankReconCandidate = {
  journalLineId: string;
  entryDate: string;
  openAmount: number;
};

export type SuggestedBankReconMatch = {
  lineId: string;
  journalLineId: string;
  amount: number;
  dayDelta: number;
};

export type SuggestBankReconMatchesOptions = {
  /** Inclusive |txnDate − entryDate| window; default 3. */
  dateWindowDays?: number;
};

/**
 * Greedy 1:1 exact-amount suggestions within a date window.
 * Skips ambiguous lines (multiple equal dayDelta candidates).
 * Does not suggest partial splits.
 */
export function suggestBankReconMatches(
  lines: SuggestBankReconLine[],
  candidates: SuggestBankReconCandidate[],
  options: SuggestBankReconMatchesOptions = {},
): SuggestedBankReconMatch[] {
  const rawWindow = options.dateWindowDays;
  const dateWindowDays =
    rawWindow === undefined || !Number.isFinite(rawWindow)
      ? 3
      : Math.max(0, Math.floor(Number(rawWindow)));

  const unmatched = lines
    .filter((line) => !line.matchedJournalLineId)
    .filter((line) => Math.abs(Number(line.amount)) >= 1e-9)
    .map((line) => ({
      id: line.id,
      txnDate: String(line.txnDate).slice(0, 10),
      amount: round4(Number(line.amount)),
    }))
    .sort((a, b) => {
      if (a.txnDate !== b.txnDate) return a.txnDate < b.txnDate ? -1 : 1;
      if (a.amount !== b.amount) return a.amount < b.amount ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  const openCandidates = candidates
    .filter((row) => Math.abs(Number(row.openAmount)) >= 1e-9)
    .map((row) => ({
      journalLineId: row.journalLineId,
      entryDate: String(row.entryDate).slice(0, 10),
      openAmount: round4(Number(row.openAmount)),
    }));

  const usedJournalLineIds = new Set<string>();
  const suggestions: SuggestedBankReconMatch[] = [];

  for (const line of unmatched) {
    const eligible = openCandidates
      .filter((cand) => !usedJournalLineIds.has(cand.journalLineId))
      .filter((cand) => Math.sign(cand.openAmount) === Math.sign(line.amount))
      .filter((cand) => Math.abs(cand.openAmount - line.amount) < 1e-9)
      .map((cand) => ({
        ...cand,
        dayDelta: isoDateDayDelta(line.txnDate, cand.entryDate),
      }))
      .filter((cand) => cand.dayDelta <= dateWindowDays)
      .sort((a, b) => {
        if (a.dayDelta !== b.dayDelta) return a.dayDelta - b.dayDelta;
        if (a.entryDate !== b.entryDate) {
          return a.entryDate < b.entryDate ? -1 : 1;
        }
        return a.journalLineId < b.journalLineId
          ? -1
          : a.journalLineId > b.journalLineId
            ? 1
            : 0;
      });

    if (eligible.length === 0) continue;
    const best = eligible[0]!;
    const tied = eligible.filter((cand) => cand.dayDelta === best.dayDelta);
    if (tied.length > 1) continue;

    usedJournalLineIds.add(best.journalLineId);
    suggestions.push({
      lineId: line.id,
      journalLineId: best.journalLineId,
      amount: line.amount,
      dayDelta: best.dayDelta,
    });
  }

  return suggestions;
}
