export type ParsedPunchRow = {
  employeeCode: string;
  punchedAt: Date;
  workDate: string;
  externalKey: string | null;
  /** 1-based source line number for error reporting. */
  line: number;
};

export type PunchParseError = {
  line: number;
  message: string;
};

import { businessIsoDate } from '../../../common/business-date.js';

/** Business-calendar date YYYY-MM-DD for the punch instant. */
export function workDateFromPunchedAt(punchedAt: Date): string {
  return businessIsoDate(punchedAt);
}

function parsePunchedAt(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function normalizeExternalKey(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

/**
 * Parse one logical punch row. Throws Error with i18n-ish message key suffix
 * for invalid fields (caller maps to result.errors).
 */
export function parsePunchRowInput(
  input: {
    employeeCode?: string | null;
    punchedAt?: string | null;
    externalKey?: string | null;
  },
  line: number,
): ParsedPunchRow {
  const employeeCode = String(input.employeeCode ?? '')
    .trim()
    .toUpperCase();
  if (!employeeCode) {
    throw new Error('hr.punch.employeeCodeRequired');
  }
  const punchedAt = parsePunchedAt(String(input.punchedAt ?? ''));
  if (!punchedAt) {
    throw new Error('hr.punch.invalidPunchedAt');
  }
  return {
    employeeCode,
    punchedAt,
    workDate: workDateFromPunchedAt(punchedAt),
    externalKey: normalizeExternalKey(input.externalKey),
    line,
  };
}

/**
 * Parse CSV text: `employeeCode,punchedAt[,externalKey]`.
 * Skips blank lines; skips a header row when first cell looks like employeeCode.
 */
export function parsePunchCsv(csv: string): {
  rows: ParsedPunchRow[];
  errors: PunchParseError[];
} {
  const rows: ParsedPunchRow[] = [];
  const errors: PunchParseError[] = [];
  const lines = String(csv ?? '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i].trim();
    if (!raw) continue;
    const parts = raw.split(',').map((p) => p.trim());
    if (
      i === 0 &&
      parts[0] &&
      /^employeeCode$/i.test(parts[0].replace(/^\uFEFF/, ''))
    ) {
      continue;
    }
    try {
      rows.push(
        parsePunchRowInput(
          {
            employeeCode: parts[0],
            punchedAt: parts[1],
            externalKey: parts[2],
          },
          lineNo,
        ),
      );
    } catch (err) {
      errors.push({
        line: lineNo,
        message: err instanceof Error ? err.message : 'hr.punch.parseFailed',
      });
    }
  }

  return { rows, errors };
}

/** Unique workDate keys per employeeCode from parsed rows (for attendance upsert). */
export function uniqueEmployeeWorkDates(
  rows: Array<{ employeeCode: string; workDate: string }>,
): Array<{ employeeCode: string; workDate: string }> {
  const seen = new Set<string>();
  const out: Array<{ employeeCode: string; workDate: string }> = [];
  for (const row of rows) {
    const key = `${row.employeeCode}|${row.workDate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ employeeCode: row.employeeCode, workDate: row.workDate });
  }
  return out;
}
