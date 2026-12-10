import { describe, expect, it } from 'vitest';
import {
  BankStatementCsvError,
  parseBankStatementCsv,
  splitCsvRow,
} from './bank-statement-csv.util.js';

describe('splitCsvRow', () => {
  it('splits plain commas', () => {
    expect(splitCsvRow('2026-12-08,12.5,fee')).toEqual([
      '2026-12-08',
      '12.5',
      'fee',
    ]);
  });

  it('keeps commas inside quotes', () => {
    expect(splitCsvRow('2026-12-08,-3.5,"a,b"')).toEqual([
      '2026-12-08',
      '-3.5',
      'a,b',
    ]);
  });
});

describe('parseBankStatementCsv', () => {
  it('parses header + rows (BOM / CRLF / case-insensitive header)', () => {
    const csv =
      '\uFEFFtxnDate,amount,memo\r\n2026-12-01,100,in\r\n2026-12-02,-40.5,out\r\n';
    expect(parseBankStatementCsv(csv)).toEqual([
      { txnDate: '2026-12-01', amount: 100, memo: 'in' },
      { txnDate: '2026-12-02', amount: -40.5, memo: 'out' },
    ]);
  });

  it('allows blank memo', () => {
    expect(
      parseBankStatementCsv('TXNDATE,AMOUNT,MEMO\n2026-01-15,1,\n'),
    ).toEqual([{ txnDate: '2026-01-15', amount: 1, memo: null }]);
  });

  it('rejects bad header', () => {
    expect(() => parseBankStatementCsv('date,amount,memo\n2026-01-01,1,x')).toThrow(
      BankStatementCsvError,
    );
  });

  it('rejects zero amount', () => {
    expect(() =>
      parseBankStatementCsv('txnDate,amount,memo\n2026-01-01,0,x'),
    ).toThrow(/finance\.bank\.csvRowAmountInvalid/);
  });

  it('rejects empty body', () => {
    expect(() => parseBankStatementCsv('txnDate,amount,memo\n')).toThrow(
      'finance.bank.csvNeedsHeaderAndRow',
    );
  });
});
