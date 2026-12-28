import { describe, expect, it } from 'vitest';
import {
  assertValidCurrency,
  assertValidRate,
  buildForeignCashLine,
  cashFxRevaluationDelta,
  resolveDocFx,
  toBase,
} from './fx.util.js';

describe('assertValidCurrency', () => {
  it('normalizes ISO codes', () => {
    expect(assertValidCurrency('usd')).toBe('USD');
    expect(assertValidCurrency(' CNY ')).toBe('CNY');
  });

  it('rejects invalid codes', () => {
    expect(() => assertValidCurrency('US')).toThrow('finance.fx.invalidCurrency');
    expect(() => assertValidCurrency('')).toThrow('finance.fx.invalidCurrency');
  });
});

describe('assertValidRate', () => {
  it('accepts positive rates', () => {
    expect(assertValidRate(7)).toBe(7);
    expect(assertValidRate('1.5')).toBe(1.5);
  });

  it('rejects non-positive', () => {
    expect(() => assertValidRate(0)).toThrow('finance.fx.invalidRate');
    expect(() => assertValidRate(-1)).toThrow('finance.fx.invalidRate');
  });
});

describe('toBase', () => {
  it('multiplies and rounds 4dp', () => {
    expect(toBase(100, 7)).toBe(700);
    expect(toBase(10.12345, 2)).toBe(20.2469);
  });
});

describe('resolveDocFx', () => {
  it('forces rate 1 for base currency', () => {
    expect(
      resolveDocFx({ baseCurrency: 'CNY', currency: 'CNY', exchangeRate: 9 }),
    ).toEqual({ currency: 'CNY', exchangeRate: 1 });
  });

  it('requires rate for foreign currency', () => {
    expect(() =>
      resolveDocFx({ baseCurrency: 'CNY', currency: 'USD' }),
    ).toThrow('finance.fx.rateRequiredForForeign');
    expect(
      resolveDocFx({ baseCurrency: 'CNY', currency: 'USD', exchangeRate: 7.2 }),
    ).toEqual({ currency: 'USD', exchangeRate: 7.2 });
  });
});

describe('buildForeignCashLine', () => {
  it('converts foreign debit to base', () => {
    expect(
      buildForeignCashLine({ foreignDebit: 10, exchangeRate: 7 }),
    ).toEqual({
      debit: 70,
      credit: 0,
      foreignDebit: 10,
      foreignCredit: 0,
      exchangeRate: 7,
    });
  });

  it('rejects both or neither foreign amounts', () => {
    expect(() =>
      buildForeignCashLine({ foreignDebit: 1, foreignCredit: 1, exchangeRate: 7 }),
    ).toThrow('finance.fx.foreignExactlyOneAmount');
    expect(() => buildForeignCashLine({ exchangeRate: 7 })).toThrow(
      'finance.fx.foreignExactlyOneAmount',
    );
  });
});

describe('cashFxRevaluationDelta', () => {
  it('computes target minus book', () => {
    expect(
      cashFxRevaluationDelta({
        foreignBalance: 10,
        baseBalance: 70,
        closingRate: 7.5,
      }),
    ).toBe(5);
    expect(
      cashFxRevaluationDelta({
        foreignBalance: 10,
        baseBalance: 80,
        closingRate: 7,
      }),
    ).toBe(-10);
  });
});
