import { describe, expect, it } from 'vitest';
import { GlAccountType } from '@silky/common';
import {
  applyCashSignedAmount,
  buildIndirectOperatingAdjustments,
  classifyCashFlowSection,
  computePeriodNetIncome,
  emptySectionTotals,
  pickCounterpartLine,
  signedNetToInOut,
  workingCapitalCashAdjustment,
} from './cash-flow.util.js';

describe('classifyCashFlowSection', () => {
  it('maps operating counterpart codes', () => {
    expect(classifyCashFlowSection('1122', GlAccountType.ASSET)).toBe('operating');
    expect(classifyCashFlowSection('2202', GlAccountType.LIABILITY)).toBe(
      'operating',
    );
    expect(classifyCashFlowSection('6001', GlAccountType.REVENUE)).toBe(
      'operating',
    );
  });

  it('maps non-AR asset 1xxx to investing', () => {
    expect(classifyCashFlowSection('1601', GlAccountType.ASSET)).toBe('investing');
  });

  it('maps non-operating liability to financing', () => {
    expect(classifyCashFlowSection('2501', GlAccountType.LIABILITY)).toBe(
      'financing',
    );
  });

  it('defaults unknown to operating', () => {
    expect(classifyCashFlowSection(null, null)).toBe('operating');
  });

  it('prefers section overrides over heuristics', () => {
    const overrides = new Map([['1601', 'operating' as const]]);
    expect(
      classifyCashFlowSection('1601', GlAccountType.ASSET, overrides),
    ).toBe('operating');
    expect(
      classifyCashFlowSection(
        '1122',
        GlAccountType.ASSET,
        new Map([['1122', 'investing']]),
      ),
    ).toBe('investing');
  });
});

describe('pickCounterpartLine', () => {
  it('picks largest absolute non-cash line', () => {
    const cash = 'cash';
    const picked = pickCounterpartLine(cash, [
      { accountId: cash, debit: 10, credit: 0 },
      { accountId: 'a', debit: 0, credit: 3 },
      { accountId: 'b', debit: 0, credit: 7 },
    ]);
    expect(picked?.accountId).toBe('b');
  });

  it('excludes every cash/bank account and returns null for transfers', () => {
    const picked = pickCounterpartLine(['cash-a', 'cash-b'], [
      { accountId: 'cash-a', debit: 10, credit: 0 },
      { accountId: 'cash-b', debit: 0, credit: 10 },
    ]);
    expect(picked).toBeNull();

    const withFee = pickCounterpartLine(['cash-a', 'cash-b'], [
      { accountId: 'cash-a', debit: 10, credit: 0 },
      { accountId: 'cash-b', debit: 0, credit: 9 },
      { accountId: 'fee', debit: 0, credit: 1 },
    ]);
    expect(withFee?.accountId).toBe('fee');
  });
});

describe('applyCashSignedAmount', () => {
  it('splits inflow and outflow', () => {
    const totals = emptySectionTotals();
    applyCashSignedAmount(totals, 'operating', 5);
    applyCashSignedAmount(totals, 'operating', -2);
    expect(totals.operating).toEqual({ inflow: 5, outflow: 2 });
  });
});

describe('signedNetToInOut', () => {
  it('maps positive and negative nets', () => {
    expect(signedNetToInOut(12)).toEqual({ inflow: 12, outflow: 0, net: 12 });
    expect(signedNetToInOut(-4)).toEqual({ inflow: 0, outflow: 4, net: -4 });
    expect(signedNetToInOut(0)).toEqual({ inflow: 0, outflow: 0, net: 0 });
  });
});

describe('computePeriodNetIncome', () => {
  it('sums revenue and expense and skips P&L close', () => {
    const net = computePeriodNetIncome([
      {
        accountType: GlAccountType.REVENUE,
        debit: 0,
        credit: 100,
      },
      {
        accountType: GlAccountType.EXPENSE,
        debit: 40,
        credit: 0,
      },
      {
        accountType: GlAccountType.REVENUE,
        debit: 100,
        credit: 0,
        sourceType: 'year_end_pl_close',
      },
      {
        accountType: GlAccountType.EXPENSE,
        debit: 0,
        credit: 40,
        sourceType: 'year_end_pl_close',
      },
    ]);
    expect(net).toBe(60);
  });
});

describe('workingCapitalCashAdjustment', () => {
  it('AR increase uses cash', () => {
    expect(workingCapitalCashAdjustment(10, 30)).toBe(-20);
  });

  it('AP increase (more negative debit−credit) provides cash', () => {
    expect(workingCapitalCashAdjustment(-5, -25)).toBe(20);
  });
});

describe('buildIndirectOperatingAdjustments', () => {
  it('bridges net income with WC deltas', () => {
    const { adjustments, operatingNet } = buildIndirectOperatingAdjustments({
      netIncome: 60,
      balances: [
        { code: '1122', openingBalance: 0, closingBalance: 20 },
        { code: '2202', openingBalance: 0, closingBalance: -15 },
        { code: '1001', openingBalance: 0, closingBalance: 100 },
      ],
    });
    expect(adjustments).toEqual([
      { key: 'netIncome', accountCode: null, amount: 60 },
      { key: 'delta:1122', accountCode: '1122', amount: -20 },
      { key: 'delta:2202', accountCode: '2202', amount: 15 },
    ]);
    expect(operatingNet).toBe(55);
  });

  it('uses custom wcCodes when provided', () => {
    const { adjustments, operatingNet } = buildIndirectOperatingAdjustments({
      netIncome: 10,
      balances: [
        { code: '1122', openingBalance: 0, closingBalance: 5 },
        { code: '1601', openingBalance: 0, closingBalance: 8 },
      ],
      wcCodes: new Set(['1601']),
    });
    expect(adjustments).toEqual([
      { key: 'netIncome', accountCode: null, amount: 10 },
      { key: 'delta:1601', accountCode: '1601', amount: -8 },
    ]);
    expect(operatingNet).toBe(2);
  });
});
