import { GlAccountType } from '@silky/common';
import type {
  CashFlowAdjustmentDto,
  CashFlowSection,
} from '@silky/contracts';
import { round4 } from './gl-math.util.js';

/** Counterpart codes treated as operating (AR/AP/tax/payroll/P&L). */
export const OPERATING_COUNTERPART_CODES = new Set([
  '1122',
  '1123',
  '2202',
  '2203',
  '2221',
  '2222',
  '2211',
  '2241',
  '6001',
  '6401',
  '6602',
]);

/** Operating WC asset codes (Δdebit−credit; increase → negative CF). */
export const OPERATING_WC_ASSET_CODES = new Set([
  '1122',
  '1123',
  '1403',
  '1405',
  '2222',
]);

/** Operating WC liability codes (Δdebit−credit; increase → positive CF via −Δ). */
export const OPERATING_WC_LIABILITY_CODES = new Set([
  '2202',
  '2203',
  '2221',
  '2211',
  '2241',
]);

/** P&L close journals must not cancel period net income. */
export const PL_CLOSE_SOURCE_TYPES = new Set([
  'month_end_pl_close',
  'year_end_pl_close',
  'year_end_to_retained',
]);

/**
 * Classify cash movement by counterpart GL account (direct-method lite).
 * Prefer tenant mapping overrides; else type/code heuristics. Defaults to operating.
 */
export function classifyCashFlowSection(
  counterpartCode: string | null | undefined,
  counterpartType: GlAccountType | null | undefined,
  sectionOverrides?: Map<string, CashFlowSection> | null,
): CashFlowSection {
  const code = (counterpartCode ?? '').trim();
  if (code && sectionOverrides?.has(code)) {
    return sectionOverrides.get(code)!;
  }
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
    code !== '1122' &&
    code !== '1123'
  ) {
    return 'investing';
  }
  if (
    counterpartType === GlAccountType.LIABILITY &&
    code &&
    !OPERATING_COUNTERPART_CODES.has(code)
  ) {
    return 'financing';
  }
  if (counterpartType === GlAccountType.EQUITY) {
    return 'financing';
  }
  return 'operating';
}

/** Default seed rows for cash-flow account mappings (code → section + WC). */
export function defaultCashFlowMappingSeeds(): Array<{
  code: string;
  section: CashFlowSection;
  wcRole: 'none' | 'asset' | 'liability';
}> {
  const codes = new Set<string>([
    ...OPERATING_COUNTERPART_CODES,
    ...OPERATING_WC_ASSET_CODES,
    ...OPERATING_WC_LIABILITY_CODES,
  ]);
  return [...codes]
    .sort((a, b) => a.localeCompare(b))
    .map((code) => {
      let wcRole: 'none' | 'asset' | 'liability' = 'none';
      if (OPERATING_WC_ASSET_CODES.has(code)) wcRole = 'asset';
      else if (OPERATING_WC_LIABILITY_CODES.has(code)) wcRole = 'liability';
      return { code, section: 'operating' as const, wcRole };
    });
}

/** Pick the non-cash line with the largest |debit-credit| as counterpart. */
export function pickCounterpartLine<
  T extends { accountId: string; debit: number; credit: number },
>(
  cashAccountIds: string | string[],
  lines: T[],
): T | null {
  const cashIds = new Set(
    Array.isArray(cashAccountIds) ? cashAccountIds : [cashAccountIds],
  );
  let best: T | null = null;
  let bestAbs = 0;
  for (const line of lines) {
    if (cashIds.has(line.accountId)) continue;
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

/** Fold a signed net into inflow/outflow buckets. */
export function signedNetToInOut(net: number): {
  inflow: number;
  outflow: number;
  net: number;
} {
  const n = round4(net);
  if (n > 1e-9) {
    return { inflow: n, outflow: 0, net: n };
  }
  if (n < -1e-9) {
    return { inflow: 0, outflow: round4(Math.abs(n)), net: n };
  }
  return { inflow: 0, outflow: 0, net: 0 };
}

/**
 * Period net income from REVENUE/EXPENSE lines (excludes P&L close journals).
 * Revenue: +(credit−debit); expense: −(debit−credit).
 */
export function computePeriodNetIncome(
  lines: Array<{
    accountType: GlAccountType;
    debit: number;
    credit: number;
    sourceType?: string | null;
  }>,
): number {
  let net = 0;
  for (const line of lines) {
    if (line.sourceType && PL_CLOSE_SOURCE_TYPES.has(line.sourceType)) {
      continue;
    }
    if (line.accountType === GlAccountType.REVENUE) {
      net = round4(net + (line.credit - line.debit));
    } else if (line.accountType === GlAccountType.EXPENSE) {
      net = round4(net - (line.debit - line.credit));
    }
  }
  return net;
}

/**
 * WC cash adjustment from debit−credit balances: −(closing − opening).
 * Works for both operating assets and liabilities under that convention.
 */
export function workingCapitalCashAdjustment(
  openingBalance: number,
  closingBalance: number,
): number {
  return round4(-(closingBalance - openingBalance));
}

/** Build indirect operating bridge: netIncome + ΔWC lines. */
export function buildIndirectOperatingAdjustments(input: {
  netIncome: number;
  balances: Array<{
    code: string;
    openingBalance: number;
    closingBalance: number;
  }>;
  /** Codes treated as WC; when omitted, falls back to default WC code sets. */
  wcCodes?: Set<string> | null;
}): { adjustments: CashFlowAdjustmentDto[]; operatingNet: number } {
  const adjustments: CashFlowAdjustmentDto[] = [
    {
      key: 'netIncome',
      accountCode: null,
      amount: round4(input.netIncome),
    },
  ];
  let operatingNet = round4(input.netIncome);

  const wcCodes =
    input.wcCodes ??
    new Set([...OPERATING_WC_ASSET_CODES, ...OPERATING_WC_LIABILITY_CODES]);

  const sorted = [...input.balances].sort((a, b) =>
    a.code.localeCompare(b.code),
  );
  for (const row of sorted) {
    if (!wcCodes.has(row.code)) continue;
    const amount = workingCapitalCashAdjustment(
      row.openingBalance,
      row.closingBalance,
    );
    if (Math.abs(amount) < 1e-9) continue;
    adjustments.push({
      key: `delta:${row.code}`,
      accountCode: row.code,
      amount,
    });
    operatingNet = round4(operatingNet + amount);
  }

  return { adjustments, operatingNet };
}
