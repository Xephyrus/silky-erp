import { round4 } from './gl-math.util.js';
import { assertValidCurrency, assertValidRate, toBase } from './fx.util.js';

export type FxOpenDoc = {
  currency: string;
  /** Remaining open amount in document currency (>0). */
  openAmount: number;
  /** Doc → base rate used when the doc was issued. */
  exchangeRate: number;
  /** +1 for AR (asset) / −1 for AP (liability) exposure sign on the monetary account. */
  sign: 1 | -1;
};

export type FxClosingRate = {
  currency: string;
  rate: number;
};

/**
 * Sum open foreign exposure at invoice rates and at closing rates (base).
 * Docs in `baseCurrency` are skipped. Credit/debit notes use sign −1 on the
 * same AR/AP account (they reverse the primary balance).
 */
export function sumForeignExposureBase(
  docs: FxOpenDoc[],
  baseCurrency: string,
  closingRates: Map<string, number>,
): {
  atInvoiceRate: number;
  atClosingRate: number;
  missingCurrencies: string[];
} {
  const base = assertValidCurrency(baseCurrency);
  let atInvoiceRate = 0;
  let atClosingRate = 0;
  const missing = new Set<string>();

  for (const doc of docs) {
    const currency = assertValidCurrency(doc.currency);
    if (currency === base) continue;
    const open = Number(doc.openAmount);
    if (!(open > 1e-9)) continue;

    const invoiceBase = toBase(open, doc.exchangeRate) * doc.sign;
    atInvoiceRate = round4(atInvoiceRate + invoiceBase);

    const closing = closingRates.get(currency);
    if (closing == null) {
      missing.add(currency);
      continue;
    }
    const closingBase = toBase(open, closing) * doc.sign;
    atClosingRate = round4(atClosingRate + closingBase);
  }

  return {
    atInvoiceRate,
    atClosingRate,
    missingCurrencies: [...missing].sort(),
  };
}

/**
 * Delta to post onto a monetary account (debit−credit convention):
 * target book = atClosingRate; current = atInvoiceRate + priorRevalNet.
 */
export function fxRevaluationDelta(input: {
  atInvoiceRate: number;
  atClosingRate: number;
  /** Net of prior fx_revaluation lines on this account (debit − credit). */
  priorRevalNet: number;
}): number {
  const current = round4(input.atInvoiceRate + input.priorRevalNet);
  return round4(input.atClosingRate - current);
}

/** Parse closing rates payload into a currency→rate map. */
export function parseClosingRates(
  rates: Array<{ currency: string; rate: number | string }>,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rates) {
    const currency = assertValidCurrency(row.currency);
    map.set(currency, assertValidRate(row.rate));
  }
  return map;
}

/** Last calendar day of month as ISO date. */
export function monthEndIsoDate(year: number, month: number): string {
  const y = Math.trunc(year);
  const m = Math.trunc(month);
  if (!Number.isFinite(y) || y < 2000 || y > 2100) {
    throw new Error('finance.fxReval.yearRange');
  }
  if (!Number.isFinite(m) || m < 1 || m > 12) {
    throw new Error('finance.fxReval.monthRange');
  }
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
