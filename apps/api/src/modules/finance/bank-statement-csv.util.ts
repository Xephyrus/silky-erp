export type ParsedBankStatementCsvLine = {
  txnDate: string;
  amount: number;
  memo: string | null;
};

export type BankStatementImportFormat = 'auto' | 'signed' | 'debit_credit';

export class BankStatementCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankStatementCsvError';
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const DATE_ALIASES = new Set([
  'txndate',
  'date',
  '交易日期',
  '记账日期',
  '日期',
]);
const AMOUNT_ALIASES = new Set(['amount', '金额', '发生额']);
const DEBIT_ALIASES = new Set(['debit', '借方', '借方金额']);
const CREDIT_ALIASES = new Set(['credit', '贷方', '贷方金额']);
const MEMO_ALIASES = new Set([
  'memo',
  'description',
  '摘要',
  '备注',
  '附言',
]);

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function normalizeHeaderCell(cell: string): string {
  return cell.replace(/\s+/g, '').trim().toLowerCase();
}

/** Detect delimiter from header line: tab, else `;` if more than `,`, else comma. */
export function detectCsvDelimiter(headerLine: string): string {
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (tabs > 0) return '\t';
  const semis = (headerLine.match(/;/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  return semis > commas ? ';' : ',';
}

/** Split one CSV row; supports simple double-quoted fields. */
export function splitCsvRow(row: string, delimiter = ','): string[] {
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
    if (ch === delimiter) {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function findAliasIndex(
  header: string[],
  aliases: Set<string>,
): number {
  return header.findIndex((cell) => aliases.has(cell));
}

function normalizeTxnDate(raw: string): string | null {
  const value = raw.trim();
  if (ISO_DATE.test(value)) return value;
  const slash = value.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (!slash) return null;
  const y = slash[1]!;
  const m = slash[2]!.padStart(2, '0');
  const d = slash[3]!.padStart(2, '0');
  const iso = `${y}-${m}-${d}`;
  return ISO_DATE.test(iso) ? iso : null;
}

/**
 * Parse amount with US or European separators; support (123.45) negatives.
 * Examples: 1,234.56 → 1234.56; 1.234,56 → 1234.56; 123,45 → 123.45.
 */
export function parseBankAmount(raw: string): number | null {
  let text = raw.trim();
  if (!text) return null;
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/\s+/g, '');
  if (!text) return null;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  let decimalSeparator: ',' | '.' | null = null;
  if (lastComma >= 0 && lastDot >= 0) {
    decimalSeparator = lastComma > lastDot ? ',' : '.';
  } else if (lastComma >= 0) {
    const groups = text.split(',').length - 1;
    const after = text.slice(lastComma + 1);
    if (groups === 1 && /^\d{1,2}$/.test(after)) {
      decimalSeparator = ',';
    }
  } else if (lastDot >= 0) {
    const groups = text.split('.').length - 1;
    const after = text.slice(lastDot + 1);
    if (groups === 1 && !/^\d{3}$/.test(after)) {
      decimalSeparator = '.';
    } else if (groups > 1 && /^\d{1,2}$/.test(after)) {
      decimalSeparator = '.';
    }
  }
  if (decimalSeparator === ',') {
    const parts = text.split(',');
    text = `${parts.slice(0, -1).join('').replace(/\./g, '')}.${parts.at(-1)}`;
  } else if (decimalSeparator === '.') {
    const parts = text.split('.');
    text = `${parts.slice(0, -1).join('').replace(/,/g, '')}.${parts.at(-1)}`;
  } else {
    text = text.replace(/[.,]/g, '');
  }
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return round4(negative ? -Math.abs(n) : n);
}

function rowLabel(index: number): string {
  return `row ${index + 1}`;
}

function throwRow(
  message: string,
  label: string,
): never {
  throw new BankStatementCsvError(
    JSON.stringify({ message, args: { label } }),
  );
}

type ColumnLayout =
  | { mode: 'signed'; dateIdx: number; amountIdx: number; memoIdx: number }
  | {
      mode: 'debit_credit';
      dateIdx: number;
      debitIdx: number;
      creditIdx: number;
      memoIdx: number;
    };

function resolveLayout(
  header: string[],
  format: BankStatementImportFormat,
): ColumnLayout {
  const dateIdx = findAliasIndex(header, DATE_ALIASES);
  const amountIdx = findAliasIndex(header, AMOUNT_ALIASES);
  const debitIdx = findAliasIndex(header, DEBIT_ALIASES);
  const creditIdx = findAliasIndex(header, CREDIT_ALIASES);
  const memoIdx = findAliasIndex(header, MEMO_ALIASES);
  const hasDc = debitIdx >= 0 && creditIdx >= 0;

  let mode: 'signed' | 'debit_credit';
  if (format === 'signed') {
    mode = 'signed';
  } else if (format === 'debit_credit') {
    mode = 'debit_credit';
  } else {
    mode = hasDc ? 'debit_credit' : 'signed';
  }

  if (dateIdx < 0) {
    throw new BankStatementCsvError('finance.bank.csvHeaderInvalid');
  }

  if (mode === 'debit_credit') {
    if (debitIdx < 0 || creditIdx < 0) {
      throw new BankStatementCsvError('finance.bank.csvFormatUnsupported');
    }
    return { mode, dateIdx, debitIdx, creditIdx, memoIdx };
  }

  if (amountIdx < 0) {
    throw new BankStatementCsvError('finance.bank.csvHeaderInvalid');
  }
  return { mode: 'signed', dateIdx, amountIdx, memoIdx };
}

function parseMemo(cells: string[], memoIdx: number): string | null {
  if (memoIdx < 0) return null;
  const memoRaw = (cells[memoIdx] ?? '').trim();
  return memoRaw ? memoRaw.slice(0, 500) : null;
}

/**
 * Multi-format bank statement text import.
 * Still outputs signed amounts (inflow +, outflow −).
 */
export function parseBankStatementImport(
  csv: string,
  format: BankStatementImportFormat = 'auto',
): ParsedBankStatementCsvLine[] {
  if (typeof csv !== 'string') {
    throw new BankStatementCsvError('finance.bank.csvMustBeString');
  }
  if (
    format !== 'auto' &&
    format !== 'signed' &&
    format !== 'debit_credit'
  ) {
    throw new BankStatementCsvError('finance.bank.csvFormatUnsupported');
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

  const delimiter = detectCsvDelimiter(rows[0]!);
  const header = splitCsvRow(rows[0]!, delimiter).map(normalizeHeaderCell);
  const layout = resolveLayout(header, format);

  const lines: ParsedBankStatementCsvLine[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cells = splitCsvRow(rows[i]!, delimiter);
    const label = rowLabel(i);

    const txnDateRaw = (cells[layout.dateIdx] ?? '').trim();
    const txnDate = normalizeTxnDate(txnDateRaw);
    if (!txnDate) {
      throwRow('finance.bank.csvRowTxnDateInvalid', label);
    }

    let amount: number;
    if (layout.mode === 'signed') {
      const parsed = parseBankAmount(cells[layout.amountIdx] ?? '');
      if (parsed == null || Math.abs(parsed) < 1e-9) {
        throwRow('finance.bank.csvRowAmountInvalid', label);
      }
      amount = parsed;
    } else {
      const debitRaw = (cells[layout.debitIdx] ?? '').trim();
      const creditRaw = (cells[layout.creditIdx] ?? '').trim();
      const debit =
        debitRaw === '' ? 0 : parseBankAmount(debitRaw);
      const credit =
        creditRaw === '' ? 0 : parseBankAmount(creditRaw);
      if (debit == null || credit == null) {
        throwRow('finance.bank.csvRowAmountInvalid', label);
      }
      if (Math.abs(debit) > 1e-9 && Math.abs(credit) > 1e-9) {
        throwRow('finance.bank.csvDebitCreditConflict', label);
      }
      // credit inflow +, debit outflow −
      amount = round4(credit - debit);
      if (!Number.isFinite(amount) || Math.abs(amount) < 1e-9) {
        throwRow('finance.bank.csvRowAmountInvalid', label);
      }
    }

    lines.push({
      txnDate,
      amount,
      memo: parseMemo(cells, layout.memoIdx),
    });
  }
  return lines;
}

/**
 * Backward-compatible entry: auto-detect columns (aliases + signed/debit_credit).
 * Prefer {@link parseBankStatementImport} with an explicit format.
 */
export function parseBankStatementCsv(csv: string): ParsedBankStatementCsvLine[] {
  return parseBankStatementImport(csv, 'auto');
}
