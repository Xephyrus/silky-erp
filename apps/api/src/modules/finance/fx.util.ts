import { round4 } from './gl-math.util.js';

const CURRENCY_RE = /^[A-Z]{3}$/;

/** Normalize ISO 4217 code (trim + upper). Throws Error with i18n key. */
export function assertValidCurrency(raw: string | null | undefined): string {
  const code = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!CURRENCY_RE.test(code)) {
    throw new Error('finance.fx.invalidCurrency');
  }
  return code;
}

/** Positive finite exchange rate (doc → base). */
export function assertValidRate(raw: number | string | null | undefined): number {
  const rate = typeof raw === 'string' ? Number(raw) : Number(raw);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error('finance.fx.invalidRate');
  }
  return rate;
}

/** Convert document amount to tenant base currency (4dp). */
export function toBase(
  amount: number,
  exchangeRate: number | string | null | undefined,
): number {
  const rate = assertValidRate(exchangeRate);
  return round4(Number(amount) * rate);
}

/**
 * Build a dual-currency cash journal line.
 * Exactly one of foreignDebit/foreignCredit must be >0; base = foreign × rate.
 */
export function buildForeignCashLine(input: {
  foreignDebit?: number | null;
  foreignCredit?: number | null;
  exchangeRate: number | string;
}): {
  debit: number;
  credit: number;
  foreignDebit: number;
  foreignCredit: number;
  exchangeRate: number;
} {
  const rate = assertValidRate(input.exchangeRate);
  const foreignDebit = round4(Number(input.foreignDebit) || 0);
  const foreignCredit = round4(Number(input.foreignCredit) || 0);
  if (foreignDebit < 0 || foreignCredit < 0) {
    throw new Error('finance.fx.foreignAmountsNonNegative');
  }
  if (
    (foreignDebit > 0 && foreignCredit > 0) ||
    (foreignDebit === 0 && foreignCredit === 0)
  ) {
    throw new Error('finance.fx.foreignExactlyOneAmount');
  }
  if (foreignDebit > 0) {
    return {
      debit: toBase(foreignDebit, rate),
      credit: 0,
      foreignDebit,
      foreignCredit: 0,
      exchangeRate: rate,
    };
  }
  return {
    debit: 0,
    credit: toBase(foreignCredit, rate),
    foreignDebit: 0,
    foreignCredit,
    exchangeRate: rate,
  };
}

/**
 * Cash FX revaluation delta (debit−credit on the cash account):
 * target base = foreignBalance × closingRate; delta = target − book base.
 */
export function cashFxRevaluationDelta(input: {
  foreignBalance: number;
  baseBalance: number;
  closingRate: number;
}): number {
  const target = toBase(input.foreignBalance, input.closingRate);
  return round4(target - input.baseBalance);
}

/**
 * Resolve currency + rate for a new/updated AR/AP doc.
 * Same as base → rate forced to 1; foreign → rate required (>0).
 */
export function resolveDocFx(input: {
  baseCurrency: string;
  currency?: string | null;
  exchangeRate?: number | string | null;
}): { currency: string; exchangeRate: number } {
  const base = assertValidCurrency(input.baseCurrency);
  const currency = assertValidCurrency(input.currency ?? base);
  if (currency === base) {
    return { currency, exchangeRate: 1 };
  }
  if (input.exchangeRate == null || input.exchangeRate === '') {
    throw new Error('finance.fx.rateRequiredForForeign');
  }
  return { currency, exchangeRate: assertValidRate(input.exchangeRate) };
}
