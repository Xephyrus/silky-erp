import { describe, expect, it } from 'vitest';
import { buildYearEndToRetainedLines } from './pl-close.util.js';

describe('buildYearEndToRetainedLines', () => {
  it('moves profit (credit balance) to retained', () => {
    expect(
      buildYearEndToRetainedLines({
        currentYearProfitAccountId: 'cy',
        retainedEarningsAccountId: 're',
        currentYearProfitBalance: -120,
      }),
    ).toEqual([
      { accountId: 'cy', debit: 120 },
      { accountId: 're', credit: 120 },
    ]);
  });

  it('moves loss (debit balance) to retained', () => {
    expect(
      buildYearEndToRetainedLines({
        currentYearProfitAccountId: 'cy',
        retainedEarningsAccountId: 're',
        currentYearProfitBalance: 45,
      }),
    ).toEqual([
      { accountId: 're', debit: 45 },
      { accountId: 'cy', credit: 45 },
    ]);
  });

  it('returns empty when balance is zero', () => {
    expect(
      buildYearEndToRetainedLines({
        currentYearProfitAccountId: 'cy',
        retainedEarningsAccountId: 're',
        currentYearProfitBalance: 0,
      }),
    ).toEqual([]);
  });
});
