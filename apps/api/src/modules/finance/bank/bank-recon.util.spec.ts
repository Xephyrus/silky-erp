import { describe, expect, it } from 'vitest';
import { isoDateDayDelta, shiftIsoDate, suggestBankReconMatches } from './bank-recon.util.js';

describe('isoDateDayDelta / shiftIsoDate', () => {
  it('computes absolute day distance', () => {
    expect(isoDateDayDelta('2026-12-01', '2026-12-01')).toBe(0);
    expect(isoDateDayDelta('2026-12-01', '2026-12-04')).toBe(3);
    expect(isoDateDayDelta('2026-12-04', '2026-12-01')).toBe(3);
  });

  it('shifts ISO dates by whole days', () => {
    expect(shiftIsoDate('2026-12-01', -3)).toBe('2026-11-28');
    expect(shiftIsoDate('2026-12-01', 3)).toBe('2026-12-04');
  });
});

describe('suggestBankReconMatches', () => {
  it('suggests unique exact-amount same-sign matches within the window', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-02',
          amount: 100,
          matchedJournalLineId: null,
        },
        {
          id: 'L2',
          txnDate: '2026-12-03',
          amount: -40.5,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: 100,
        },
        {
          journalLineId: 'J2',
          entryDate: '2026-12-03',
          openAmount: -40.5,
        },
      ],
      { dateWindowDays: 3 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'J1',
        amount: 100,
        dayDelta: 1,
        kind: 'EXACT',
        feeDelta: 0,
      },
      {
        lineId: 'L2',
        journalLineId: 'J2',
        amount: -40.5,
        dayDelta: 0,
        kind: 'EXACT',
        feeDelta: 0,
      },
    ]);
  });

  it('excludes candidates outside the date window', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 10,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-10',
          openAmount: 10,
        },
      ],
      { dateWindowDays: 3 },
    );
    expect(suggestions).toEqual([]);
  });

  it('excludes opposite-sign or non-exact amounts when feeTolerance is 0', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 10,
          matchedJournalLineId: null,
        },
        {
          id: 'L2',
          txnDate: '2026-12-01',
          amount: 20,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'Jneg',
          entryDate: '2026-12-01',
          openAmount: -10,
        },
        {
          journalLineId: 'Jpartial',
          entryDate: '2026-12-01',
          openAmount: 19.5,
        },
      ],
    );
    expect(suggestions).toEqual([]);
  });

  it('skips already-matched bank lines', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 10,
          matchedJournalLineId: 'already',
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: 10,
        },
      ],
    );
    expect(suggestions).toEqual([]);
  });

  it('skips a line when multiple equal dayDelta candidates exist', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-02',
          amount: 50,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'Ja',
          entryDate: '2026-12-01',
          openAmount: 50,
        },
        {
          journalLineId: 'Jb',
          entryDate: '2026-12-03',
          openAmount: 50,
        },
      ],
      { dateWindowDays: 3 },
    );
    // both dayDelta = 1 → ambiguous
    expect(suggestions).toEqual([]);
  });

  it('picks closer date over farther when amounts match', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-02',
          amount: 50,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'Jfar',
          entryDate: '2026-12-05',
          openAmount: 50,
        },
        {
          journalLineId: 'Jnear',
          entryDate: '2026-12-02',
          openAmount: 50,
        },
      ],
      { dateWindowDays: 3 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'Jnear',
        amount: 50,
        dayDelta: 0,
        kind: 'EXACT',
        feeDelta: 0,
      },
    ]);
  });

  it('assigns a contested journal line to the earliest bank line only', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L2',
          txnDate: '2026-12-02',
          amount: 10,
          matchedJournalLineId: null,
        },
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 10,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: 10,
        },
      ],
      { dateWindowDays: 3 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'J1',
        amount: 10,
        dayDelta: 0,
        kind: 'EXACT',
        feeDelta: 0,
      },
    ]);
  });

  it('suggests UNDER when bank is less than open within feeTolerance', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 98,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: 100,
        },
      ],
      { feeTolerance: 2 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'J1',
        amount: 98,
        dayDelta: 0,
        kind: 'UNDER',
        feeDelta: 2,
      },
    ]);
  });

  it('suggests OVER when bank exceeds open within feeTolerance', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: -102,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: -100,
        },
      ],
      { feeTolerance: 2.5 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'J1',
        amount: -100,
        dayDelta: 0,
        kind: 'OVER',
        feeDelta: 2,
      },
    ]);
  });

  it('suggests UNDER for outflow when |bank| is less than |open|', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: -98,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: -100,
        },
      ],
      { feeTolerance: 2 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'J1',
        amount: -98,
        dayDelta: 0,
        kind: 'UNDER',
        feeDelta: 2,
      },
    ]);
  });

  it('prefers EXACT over UNDER when both exist', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 100,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'Junder',
          entryDate: '2026-12-01',
          openAmount: 102,
        },
        {
          journalLineId: 'Jexact',
          entryDate: '2026-12-02',
          openAmount: 100,
        },
      ],
      { dateWindowDays: 3, feeTolerance: 5 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'L1',
        journalLineId: 'Jexact',
        amount: 100,
        dayDelta: 1,
        kind: 'EXACT',
        feeDelta: 0,
      },
    ]);
  });

  it('does not suggest when delta exceeds feeTolerance', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-01',
          amount: 90,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-12-01',
          openAmount: 100,
        },
      ],
      { feeTolerance: 5 },
    );
    expect(suggestions).toEqual([]);
  });

  it('skips ambiguous UNDER candidates with the same dayDelta', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'L1',
          txnDate: '2026-12-02',
          amount: 98,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'Ja',
          entryDate: '2026-12-01',
          openAmount: 100,
        },
        {
          journalLineId: 'Jb',
          entryDate: '2026-12-03',
          openAmount: 100,
        },
      ],
      { dateWindowDays: 3, feeTolerance: 2 },
    );
    expect(suggestions).toEqual([]);
  });

  it('reserves an exact match for a later line before offering a tolerance match', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'A',
          txnDate: '2026-01-01',
          amount: 100,
          matchedJournalLineId: null,
        },
        {
          id: 'B',
          txnDate: '2026-01-02',
          amount: 98,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-01-02',
          openAmount: 98,
        },
      ],
      { dateWindowDays: 3, feeTolerance: 5 },
    );
    expect(suggestions).toEqual([
      {
        lineId: 'B',
        journalLineId: 'J1',
        amount: 98,
        dayDelta: 0,
        kind: 'EXACT',
        feeDelta: 0,
      },
    ]);
  });

  it('does not fall back to a tolerance suggestion when exact candidates are ambiguous', () => {
    const suggestions = suggestBankReconMatches(
      [
        {
          id: 'A',
          txnDate: '2026-01-02',
          amount: 100,
          matchedJournalLineId: null,
        },
      ],
      [
        {
          journalLineId: 'J1',
          entryDate: '2026-01-01',
          openAmount: 100,
        },
        {
          journalLineId: 'J2',
          entryDate: '2026-01-03',
          openAmount: 100,
        },
        {
          journalLineId: 'J3',
          entryDate: '2026-01-02',
          openAmount: 101,
        },
      ],
      { dateWindowDays: 3, feeTolerance: 5 },
    );
    expect(suggestions).toEqual([]);
  });
});
