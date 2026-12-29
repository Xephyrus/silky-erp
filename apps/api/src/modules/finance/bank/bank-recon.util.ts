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

export type BankReconSuggestionKind = 'EXACT' | 'UNDER' | 'OVER';

export type SuggestedBankReconMatch = {
  lineId: string;
  journalLineId: string;
  /** Signed match amount (bank for EXACT/UNDER; journal open for OVER). */
  amount: number;
  dayDelta: number;
  kind: BankReconSuggestionKind;
  /** Absolute |bank − open|; 0 for EXACT. */
  feeDelta: number;
};

export type SuggestBankReconMatchesOptions = {
  /** Inclusive |txnDate − entryDate| window; default 3. */
  dateWindowDays?: number;
  /** Absolute amount tolerance for UNDER/OVER fee tips; default 0 (exact only). */
  feeTolerance?: number;
};

type RankedCandidate = SuggestBankReconCandidate & {
  dayDelta: number;
  kind: BankReconSuggestionKind;
  feeDelta: number;
  matchAmount: number;
  /** EXACT=0, UNDER=1, OVER=2 — lower wins. */
  tier: number;
};

function classifyCandidate(
  lineAmount: number,
  openAmount: number,
  feeTolerance: number,
): Pick<RankedCandidate, 'kind' | 'feeDelta' | 'matchAmount' | 'tier'> | null {
  const bankAbs = Math.abs(lineAmount);
  const openAbs = Math.abs(openAmount);
  const absDelta = round4(Math.abs(openAbs - bankAbs));
  if (absDelta < 1e-9) {
    return { kind: 'EXACT', feeDelta: 0, matchAmount: lineAmount, tier: 0 };
  }
  if (!(feeTolerance > 0) || absDelta - feeTolerance > 1e-9) {
    return null;
  }
  // Same sign already required. Compare magnitudes so outflow (negative) works.
  // |bank| < |open|: bank net of fee → match full bank line
  if (bankAbs < openAbs) {
    return {
      kind: 'UNDER',
      feeDelta: absDelta,
      matchAmount: lineAmount,
      tier: 1,
    };
  }
  // |bank| > |open|: bank gross including fee → match journal open, split remainder
  return {
    kind: 'OVER',
    feeDelta: absDelta,
    matchAmount: openAmount,
    tier: 2,
  };
}

/**
 * Greedy 1:1 suggestions within a date window.
 * Prefers EXACT over UNDER/OVER fee-tolerance matches; skips ambiguous dayDelta ties.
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

  const rawTol = options.feeTolerance;
  const feeTolerance =
    rawTol === undefined || !Number.isFinite(rawTol) ? 0 : Math.max(0, round4(Number(rawTol)));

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
  const suggestionByLineId = new Map<string, SuggestedBankReconMatch>();

  const collectEligible = (line: (typeof unmatched)[number]): RankedCandidate[] => {
    const eligible: RankedCandidate[] = [];
    for (const cand of openCandidates) {
      if (usedJournalLineIds.has(cand.journalLineId)) continue;
      if (Math.sign(cand.openAmount) !== Math.sign(line.amount)) continue;
      const dayDelta = isoDateDayDelta(line.txnDate, cand.entryDate);
      if (dayDelta > dateWindowDays) continue;
      const classified = classifyCandidate(line.amount, cand.openAmount, feeTolerance);
      if (!classified) continue;
      eligible.push({
        ...cand,
        dayDelta,
        ...classified,
      });
    }
    return eligible;
  };

  const sortEligible = (eligible: RankedCandidate[]): void => {
    eligible.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.dayDelta !== b.dayDelta) return a.dayDelta - b.dayDelta;
      if (a.feeDelta !== b.feeDelta) return a.feeDelta - b.feeDelta;
      if (a.entryDate !== b.entryDate) {
        return a.entryDate < b.entryDate ? -1 : 1;
      }
      return a.journalLineId < b.journalLineId ? -1 : a.journalLineId > b.journalLineId ? 1 : 0;
    });
  };

  // Pass 1: reserve globally unique exact matches first. Only after every
  // line has had its chance at an exact candidate may tolerance matches use
  // the remaining candidates. This prevents an earlier UNDER/OVER suggestion
  // from consuming a candidate that exactly matches a later bank line.
  const pendingTolerance: typeof unmatched = [];
  for (const line of unmatched) {
    const exact = collectEligible(line).filter((cand) => cand.tier === 0);
    if (exact.length === 0) {
      pendingTolerance.push(line);
      continue;
    }
    sortEligible(exact);
    const best = exact[0]!;
    const tied = exact.filter((cand) => cand.dayDelta === best.dayDelta);
    if (tied.length > 1) continue;
    usedJournalLineIds.add(best.journalLineId);
    suggestionByLineId.set(line.id, {
      lineId: line.id,
      journalLineId: best.journalLineId,
      amount: best.matchAmount,
      dayDelta: best.dayDelta,
      kind: best.kind,
      feeDelta: best.feeDelta,
    });
  }

  // Pass 2: tolerance suggestions for lines without any exact candidate.
  for (const line of pendingTolerance) {
    const eligible = collectEligible(line);
    if (eligible.length === 0) continue;
    sortEligible(eligible);
    const best = eligible[0]!;
    const tied = eligible.filter(
      (cand) => cand.tier === best.tier && cand.dayDelta === best.dayDelta,
    );
    if (tied.length > 1) continue;

    usedJournalLineIds.add(best.journalLineId);
    suggestionByLineId.set(line.id, {
      lineId: line.id,
      journalLineId: best.journalLineId,
      amount: best.matchAmount,
      dayDelta: best.dayDelta,
      kind: best.kind,
      feeDelta: best.feeDelta,
    });
  }

  return unmatched
    .map((line) => suggestionByLineId.get(line.id))
    .filter((row): row is SuggestedBankReconMatch => Boolean(row));
}
