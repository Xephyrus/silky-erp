import { GlAccountType } from '@silky/common';
import type { CashFlowSection } from '@silky/contracts';
import { round4 } from './gl-math.util.js';

/** Counterpart codes treated as operating (AR/AP/tax/payroll/P&L). */
export const OPERATING_COUNTERPART_CODES = new Set([
  '1122',
  '2202',
  '2221',
  '2222',
  '2211',
  '6001',
  '6401',
  '6602',
]);

/**
 * Classify cash movement by counterpart GL account (direct-method lite).
 * Defaults to operating when unknown.
 */
export function classifyCashFlowSection(
  counterpartCode: string | null | undefined,
  counterpartType: GlAccountType | null | undefined,
): CashFlowSection {
  const code = (counterpartCode ?? '').trim();
  if (code && OPERATING_COUNTERPART_CODES.has(code)) {
    return 'operating';
  }
  if (
    counterpartType === GlAccountType.REVENUE ||
    counterpartType === GlAccountType.EXPENSE
  ) {
    return 'operating';
  }
  if (
    counterpartType === GlAccountType.ASSET &&
    code.startsWith('1') &&
    code !== '1001' &&
    code !== '1122'
  ) {
    return 'investing';
  }
  if (counterpartType === GlAccountType.LIABILITY && code && !OPERATING_COUNTERPART_CODES.has(code)) {
    return 'financing';
  }
  if (counterpartType === GlAccountType.EQUITY) {
    return 'financing';
  }
  return 'operating';
}

/** Pick the non-cash line with the largest |debit-credit| as counterpart. */
export function pickCounterpartLine<
  T extends { accountId: string; debit: number; credit: number },
>(cashAccountId: string, lines: T[]): T | null {
  let best: T | null = null;
  let bestAbs = 0;
  for (const line of lines) {
    if (line.accountId === cashAccountId) continue;
    const abs = Math.abs(round4(line.debit - line.credit));
    if (abs > bestAbs + 1e-12) {
      best = line;
      bestAbs = abs;
    }
  }
  return best;
}

export function emptySectionTotals(): Record<
  CashFlowSection,
  { inflow: number; outflow: number }
> {
  return {
    operating: { inflow: 0, outflow: 0 },
    investing: { inflow: 0, outflow: 0 },
    financing: { inflow: 0, outflow: 0 },
  };
}

/** Apply a cash signed amount (debit−credit; inflow positive) to section buckets. */
export function applyCashSignedAmount(
  totals: Record<CashFlowSection, { inflow: number; outflow: number }>,
  section: CashFlowSection,
  signedAmount: number,
): void {
  const amt = round4(signedAmount);
  if (amt > 1e-9) {
    totals[section].inflow = round4(totals[section].inflow + amt);
  } else if (amt < -1e-9) {
    totals[section].outflow = round4(totals[section].outflow + Math.abs(amt));
  }
}
