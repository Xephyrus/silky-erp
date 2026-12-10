export type ParsedBankStatementCsvLine = {
  txnDate: string;
  amount: number;
  memo: string | null;
};

export class BankStatementCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankStatementCsvError';
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Split one CSV row on commas; supports simple double-quoted fields. */
export function splitCsvRow(row: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < row.length; i += 1) {
    const ch = row[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (row[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/**
 * Parse bank statement CSV text.
 * Required header: txnDate,amount,memo (order fixed; header case-insensitive).
 * Amounts: inflow positive, outflow negative; zero rejected.
 */
export function parseBankStatementCsv(csv: string): ParsedBankStatementCsvLine[] {
  if (typeof csv !== 'string') {
    throw new BankStatementCsvError('finance.bank.csvMustBeString');
  }
  const text = csv.replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new BankStatementCsvError('finance.bank.csvEmpty');
  }
  const rows = text
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row.length > 0);
  if (rows.length < 2) {
    throw new BankStatementCsvError('finance.bank.csvNeedsHeaderAndRow');
  }

  const header = splitCsvRow(rows[0]!).map((cell) => cell.toLowerCase());
  if (
    header.length < 3 ||
    header[0] !== 'txndate' ||
    header[1] !== 'amount' ||
    header[2] !== 'memo'
  ) {
    throw new BankStatementCsvError(
      'finance.bank.csvHeaderInvalid',
    );
  }

  const lines: ParsedBankStatementCsvLine[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cells = splitCsvRow(rows[i]!);
    const label = `row ${i + 1}`;
    if (cells.length < 2) {
      throw new BankStatementCsvError(JSON.stringify({ message: 'finance.bank.csvRowExpectedColumns', args: { label } }));
    }
    const txnDate = (cells[0] ?? '').trim();
    if (!ISO_DATE.test(txnDate)) {
      throw new BankStatementCsvError(JSON.stringify({ message: 'finance.bank.csvRowTxnDateInvalid', args: { label } }));
    }
    const amount = round4(Number((cells[1] ?? '').trim()));
    if (!Number.isFinite(amount) || Math.abs(amount) < 1e-9) {
      throw new BankStatementCsvError(JSON.stringify({ message: 'finance.bank.csvRowAmountInvalid', args: { label } }));
    }
    const memoRaw = (cells[2] ?? '').trim();
    lines.push({
      txnDate,
      amount,
      memo: memoRaw ? memoRaw.slice(0, 500) : null,
    });
  }
  return lines;
}
