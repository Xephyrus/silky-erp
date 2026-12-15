import { describe, expect, it } from 'vitest';
import {
  addMoney,
  assertJournalBalanced,
  moneyProduct,
  normalizeJournalLines,
  openAmountInBase,
  round4,
  splitInclusiveTax,
} from './gl-math.util.js';

describe('round4 / openAmountInBase / moneyProduct', () => {
  it('collapses IEEE float noise to 4dp', () => {
    expect(round4(10.0002000000000001)).toBe(10.0002);
    expect(round4(1.00002 * 10)).toBe(10.0002);
    expect(moneyProduct(1.00002, 10)).toBe(10.0002);
    expect(addMoney(10.0001, 0.0001)).toBe(10.0002);
    expect(openAmountInBase(10.0002, 0, 1)).toBe(10.0002);
    expect(openAmountInBase(100, 89.9998, 1)).toBe(10.0002);
    expect(openAmountInBase(10, 0, 1.00002)).toBe(10.0002);
  });
});

describe('splitInclusiveTax', () => {
  it('returns tax 0 when rate missing or zero', () => {
    expect(splitInclusiveTax(113, null)).toEqual({
      taxAmount: 0,
      netAmount: 113,
    });
    expect(splitInclusiveTax(113, 0)).toEqual({ taxAmount: 0, netAmount: 113 });
  });

  it('splits 13% inclusive at 4dp', () => {
    expect(splitInclusiveTax(113, 0.13)).toEqual({
      taxAmount: 13,
      netAmount: 100,
    });
    expect(splitInclusiveTax(11, 0.13)).toEqual({
      taxAmount: 1.2655,
      netAmount: 9.7345,
    });
  });

  it('treats non-positive total as tax 0', () => {
    expect(splitInclusiveTax(0, 0.13)).toEqual({ taxAmount: 0, netAmount: 0 });
    expect(splitInclusiveTax(-10, 0.13)).toEqual({
      taxAmount: 0,
      netAmount: -10,
    });
  });
});

describe('normalizeJournalLines / assertJournalBalanced', () => {
  it('rejects fewer than two lines', () => {
    expect(() =>
      normalizeJournalLines([{ accountId: 'a', debit: 1 }]),
    ).toThrow('finance.journal.requiresAtLeastTwoLines');
  });

  it('rejects a line with both debit and credit', () => {
    expect(() =>
      normalizeJournalLines([
        { accountId: 'a', debit: 1, credit: 1 },
        { accountId: 'b', credit: 1 },
      ]),
    ).toThrow(/finance\.journal\.lineExactlyOneAmount/);
  });

  it('rejects unbalanced lines', () => {
    const lines = normalizeJournalLines([
      { accountId: 'a', debit: 10 },
      { accountId: 'b', credit: 9 },
    ]);
    expect(() => assertJournalBalanced(lines)).toThrow(
      /finance\.journal\.linesMustBalance/,
    );
  });

  it('accepts balanced lines', () => {
    const lines = normalizeJournalLines([
      { accountId: 'a', debit: 10 },
      { accountId: 'b', credit: 10 },
    ]);
    expect(() => assertJournalBalanced(lines)).not.toThrow();
  });
});
