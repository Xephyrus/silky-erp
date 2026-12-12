import { describe, expect, it } from 'vitest';
import {
  fxRevaluationDelta,
  monthEndIsoDate,
  parseClosingRates,
  sumForeignExposureBase,
} from './fx-reval.util.js';

describe('sumForeignExposureBase', () => {
  it('skips base currency and applies AR/AP signs', () => {
    const result = sumForeignExposureBase(
      [
        { currency: 'CNY', openAmount: 50, exchangeRate: 1, sign: 1 },
        { currency: 'USD', openAmount: 10, exchangeRate: 7, sign: 1 },
        { currency: 'USD', openAmount: 4, exchangeRate: 7, sign: -1 },
      ],
      'CNY',
      new Map([['USD', 7.2]]),
    );
    expect(result.atInvoiceRate).toBe(42); // (10-4)*7
    expect(result.atClosingRate).toBe(43.2); // (10-4)*7.2
    expect(result.missingCurrencies).toEqual([]);
  });

  it('reports missing closing rates', () => {
    const result = sumForeignExposureBase(
      [{ currency: 'EUR', openAmount: 5, exchangeRate: 8, sign: 1 }],
      'CNY',
      new Map(),
    );
    expect(result.missingCurrencies).toEqual(['EUR']);
  });
});

describe('fxRevaluationDelta', () => {
  it('targets closing vs invoice+prior', () => {
    expect(
      fxRevaluationDelta({
        atInvoiceRate: 70,
        atClosingRate: 72,
        priorRevalNet: 0,
      }),
    ).toBe(2);
    expect(
      fxRevaluationDelta({
        atInvoiceRate: 70,
        atClosingRate: 72,
        priorRevalNet: 2,
      }),
    ).toBe(0);
  });
});

describe('parseClosingRates / monthEndIsoDate', () => {
  it('normalizes rates and month end', () => {
    const map = parseClosingRates([{ currency: 'usd', rate: '7.1' }]);
    expect(map.get('USD')).toBe(7.1);
    expect(monthEndIsoDate(2026, 2)).toBe('2026-02-28');
  });
});
