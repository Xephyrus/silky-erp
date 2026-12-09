import { describe, expect, it } from 'vitest';
import { GlAccountType } from '@silky/common';
import {
  applyCashSignedAmount,
  classifyCashFlowSection,
  emptySectionTotals,
  pickCounterpartLine,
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
});

describe('applyCashSignedAmount', () => {
  it('splits inflow and outflow', () => {
    const totals = emptySectionTotals();
    applyCashSignedAmount(totals, 'operating', 5);
    applyCashSignedAmount(totals, 'operating', -2);
    expect(totals.operating).toEqual({ inflow: 5, outflow: 2 });
  });
});
