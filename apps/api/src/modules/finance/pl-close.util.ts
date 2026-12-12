import { round4 } from './gl-math.util.js';

/**
 * Build balanced lines to move current-year profit (3103) into retained (3104).
 * Credit balance on 3103 (profit) → Dr 3103 / Cr 3104.
 * Debit balance on 3103 (loss) → Dr 3104 / Cr 3103.
 * Returns [] when balance is ~0.
 */
export function buildYearEndToRetainedLines(input: {
  currentYearProfitAccountId: string;
  retainedEarningsAccountId: string;
  /** Debit−credit signed balance of 3103 as of year-end. */
  currentYearProfitBalance: number;
}): Array<{ accountId: string; debit?: number; credit?: number }> {
  const amt = round4(Math.abs(input.currentYearProfitBalance));
  if (amt < 1e-9) return [];
  if (input.currentYearProfitBalance < 0) {
    // Credit balance = profit
    return [
      { accountId: input.currentYearProfitAccountId, debit: amt },
      { accountId: input.retainedEarningsAccountId, credit: amt },
    ];
  }
  // Debit balance = loss
  return [
    { accountId: input.retainedEarningsAccountId, debit: amt },
    { accountId: input.currentYearProfitAccountId, credit: amt },
  ];
}
