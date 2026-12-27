import { describe, expect, it } from 'vitest';
import { advanceApplicationBaseAmounts } from './advance-fx.util.js';

describe('advanceApplicationBaseAmounts', () => {
  it('uses each document historical rate and reports the FX difference', () => {
    expect(
      advanceApplicationBaseAmounts({
        amount: 100,
        advanceExchangeRate: 7,
        invoiceExchangeRate: 7.1,
      }),
    ).toEqual({ advanceBase: 700, invoiceBase: 710, fxDifference: 10 });
  });

  it('has zero difference for base-currency or unchanged-rate applications', () => {
    expect(
      advanceApplicationBaseAmounts({
        amount: 123.4567,
        advanceExchangeRate: 1,
        invoiceExchangeRate: 1,
      }),
    ).toEqual({
      advanceBase: 123.4567,
      invoiceBase: 123.4567,
      fxDifference: 0,
    });
  });

  it('reports a negative difference when the invoice rate is lower', () => {
    expect(
      advanceApplicationBaseAmounts({
        amount: 10,
        advanceExchangeRate: 7.2,
        invoiceExchangeRate: 7,
      }),
    ).toEqual({ advanceBase: 72, invoiceBase: 70, fxDifference: -2 });
  });
});
