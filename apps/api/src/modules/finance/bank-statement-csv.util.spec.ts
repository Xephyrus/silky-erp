import { describe, expect, it } from 'vitest';
import {
  BankStatementCsvError,
  detectCsvDelimiter,
  parseBankAmount,
  parseBankStatementCsv,
  parseBankStatementImport,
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

  it('splits on semicolon', () => {
    expect(splitCsvRow('2026-12-08;12.5;fee', ';')).toEqual([
      '2026-12-08',
      '12.5',
      'fee',
    ]);
  });
});

describe('detectCsvDelimiter', () => {
  it('prefers tab, then semicolon when more than commas', () => {
    expect(detectCsvDelimiter('a\tb\tc')).toBe('\t');
    expect(detectCsvDelimiter('a;b;c')).toBe(';');
    expect(detectCsvDelimiter('a,b,c')).toBe(',');
  });
});

describe('parseBankAmount', () => {
  it('parses thousands and parentheses negatives', () => {
    expect(parseBankAmount('1,234.5')).toBe(1234.5);
    expect(parseBankAmount('(40.5)')).toBe(-40.5);
  });

  it('parses European decimal separators without losing scale', () => {
    expect(parseBankAmount('1.234,56')).toBe(1234.56);
    expect(parseBankAmount('123,45')).toBe(123.45);
    expect(parseBankAmount('1,234')).toBe(1234);
    expect(parseBankAmount('1.234.567,89')).toBe(1234567.89);
  });
});

describe('parseBankStatementCsv / auto', () => {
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

  it('accepts date alias headers under auto', () => {
    expect(
      parseBankStatementCsv('date,amount,memo\n2026-01-01,1,x'),
    ).toEqual([{ txnDate: '2026-01-01', amount: 1, memo: 'x' }]);
  });

  it('rejects unknown header', () => {
    expect(() =>
      parseBankStatementCsv('foo,bar,baz\n2026-01-01,1,x'),
    ).toThrow(BankStatementCsvError);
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

  it('parses Chinese headers and slash dates', () => {
    const csv =
      '交易日期,金额,摘要\n2026/12/01,100,收款\n2026/12/02,(40.5),付款\n';
    expect(parseBankStatementImport(csv, 'auto')).toEqual([
      { txnDate: '2026-12-01', amount: 100, memo: '收款' },
      { txnDate: '2026-12-02', amount: -40.5, memo: '付款' },
    ]);
  });

  it('parses semicolon-separated signed rows', () => {
    const csv = 'txnDate;amount;memo\n2026-03-01;10;a\n2026-03-02;-3;b\n';
    expect(parseBankStatementImport(csv, 'signed')).toEqual([
      { txnDate: '2026-03-01', amount: 10, memo: 'a' },
      { txnDate: '2026-03-02', amount: -3, memo: 'b' },
    ]);
  });
});

describe('parseBankStatementImport debit_credit', () => {
  it('maps credit inflow and debit outflow', () => {
    const csv =
      'txnDate,debit,credit,memo\n2026-04-01,,50,in\n2026-04-02,20,,out\n';
    expect(parseBankStatementImport(csv, 'debit_credit')).toEqual([
      { txnDate: '2026-04-01', amount: 50, memo: 'in' },
      { txnDate: '2026-04-02', amount: -20, memo: 'out' },
    ]);
  });

  it('auto-detects Chinese debit/credit headers', () => {
    const csv =
      '记账日期,借方金额,贷方金额,备注\n2026.05.01,,80,存\n2026.05.02,15,,取\n';
    expect(parseBankStatementImport(csv, 'auto')).toEqual([
      { txnDate: '2026-05-01', amount: 80, memo: '存' },
      { txnDate: '2026-05-02', amount: -15, memo: '取' },
    ]);
  });

  it('rejects both debit and credit non-zero', () => {
    expect(() =>
      parseBankStatementImport(
        'txnDate,debit,credit,memo\n2026-01-01,1,2,x',
        'debit_credit',
      ),
    ).toThrow(/finance\.bank\.csvDebitCreditConflict/);
  });

  it('rejects signed format when only debit/credit columns', () => {
    expect(() =>
      parseBankStatementImport(
        'txnDate,debit,credit,memo\n2026-01-01,,1,x',
        'signed',
      ),
    ).toThrow('finance.bank.csvHeaderInvalid');
  });
});
