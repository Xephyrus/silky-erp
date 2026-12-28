import { toBase } from '../gl/fx.util.js';
import { round4 } from '../gl/gl-math.util.js';

/**
 * Base-currency amounts when applying an advance to an invoice/bill.
 * The invoice leg uses the invoice's historical rate; the advance leg uses the
 * advance's historical rate. Any difference is an FX gain/loss, not a residual
 * on the AR/AP control account.
 */
export function advanceApplicationBaseAmounts(input: {
  amount: number;
  advanceExchangeRate: number;
  invoiceExchangeRate: number;
}): { advanceBase: number; invoiceBase: number; fxDifference: number } {
  const advanceBase = toBase(input.amount, input.advanceExchangeRate);
  const invoiceBase = toBase(input.amount, input.invoiceExchangeRate);
  return {
    advanceBase,
    invoiceBase,
    fxDifference: round4(invoiceBase - advanceBase),
  };
}
