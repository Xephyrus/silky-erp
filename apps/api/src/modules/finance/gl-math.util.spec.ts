import { describe, expect, it } from 'vitest';
import {
  assertJournalBalanced,
  normalizeJournalLines,
  splitInclusiveTax,
} from './gl-math.util.js';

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
