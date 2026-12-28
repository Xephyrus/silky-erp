import { PunchVendorFormat } from '@silky/common';
import {
  businessTimeZone,
  zonedWallClockToUtc,
} from '../../../common/business-date.js';
import {
  parsePunchCsv,
  parsePunchRowInput,
  type ParsedPunchRow,
  type PunchParseError,
} from './punch-ingest.util.js';

export type VendorParseResult = {
  rows: ParsedPunchRow[];
  errors: PunchParseError[];
};

const VENDOR_FORMATS = new Set<string>(Object.values(PunchVendorFormat));

export function normalizeVendorFormat(
  raw: string | null | undefined,
): PunchVendorFormat {
  const value = String(raw ?? PunchVendorFormat.GENERIC)
    .trim()
    .toUpperCase();
  if (!VENDOR_FORMATS.has(value)) {
    throw new Error('hr.punch.invalidVendorFormat');
  }
  return value as PunchVendorFormat;
}

export function devicePunchSource(deviceCode: string): string {
  const code = String(deviceCode ?? '')
    .trim()
    .toUpperCase()
    .slice(0, 64);
  return `DEVICE:${code}`.slice(0, 96);
}

function clipExternalKey(raw: string): string {
  return raw.slice(0, 120);
}

/**
 * ATTLOG device timestamps without an explicit offset are device-local wall
 * clocks in BUSINESS_TIMEZONE. Explicit Z / ±offset stay absolute instants.
 */
function parseAttlogDateTime(datePart: string, timePart?: string): Date | null {
  const date = datePart.trim();
  const time = (timePart ?? '').trim();
  if (!date) return null;
  let candidate: string;
  if (time) {
    const timeOnly = time.includes('T') ? time.slice(time.indexOf('T') + 1) : time;
    candidate = `${date}T${timeOnly}`;
  } else {
    candidate = date.includes(' ') ? date.replace(' ', 'T') : date;
  }

  if (/Z|[+-]\d{2}:?\d{2}$/.test(candidate)) {
    const d = new Date(candidate);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Naive wall clock → business timezone (supports optional fractional seconds trim).
  const naive = candidate.replace(/\.\d+$/, '');
  const tIdx = naive.indexOf('T');
  if (tIdx < 0) return null;
  const isoDate = naive.slice(0, tIdx);
  let hhmmss = naive.slice(tIdx + 1);
  // Allow "HH:mm:ss" or "HH:mm"
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(hhmmss)) {
    // Strip trailing non-time junk if present
    const m = /^(\d{2}:\d{2}(?::\d{2})?)/.exec(hhmmss);
    if (!m) return null;
    hhmmss = m[1]!;
  }
  return zonedWallClockToUtc(isoDate, hhmmss, businessTimeZone());
}

/**
 * ZKTeco-style ATTLOG lines:
 * `badge YYYY-MM-DD HH:MM:SS …` or `badge ISO_DATETIME …`
 */
export function parseAttlogText(text: string): VendorParseResult {
  const rows: ParsedPunchRow[] = [];
  const errors: PunchParseError[] = [];
  const lines = String(text ?? '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i].trim();
    if (!raw) continue;
    if (i === 0 && /^employeeCode\b/i.test(raw.replace(/^\uFEFF/, ''))) {
      continue;
    }
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length < 2) {
      errors.push({ line: lineNo, message: 'hr.punch.attlogTooFewFields' });
      continue;
    }
    const employeeCode = parts[0];
    let punchedAt: Date | null = null;
    if (parts.length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(parts[1])) {
      punchedAt = parseAttlogDateTime(parts[1], parts[2]);
    } else {
      punchedAt = parseAttlogDateTime(parts[1]);
    }
    if (!punchedAt) {
      errors.push({ line: lineNo, message: 'hr.punch.invalidPunchedAt' });
      continue;
    }
    try {
      const parsed = parsePunchRowInput(
        {
          employeeCode,
          punchedAt: punchedAt.toISOString(),
          externalKey: clipExternalKey(
            `attlog:${String(employeeCode).trim().toUpperCase()}:${punchedAt.toISOString()}`,
          ),
        },
        lineNo,
      );
      rows.push(parsed);
    } catch (err) {
      errors.push({
        line: lineNo,
        message: err instanceof Error ? err.message : 'hr.punch.parseFailed',
      });
    }
  }

  return { rows, errors };
}

type HikEventLike = {
  employeeNoString?: unknown;
  employeeCode?: unknown;
  EmpNo?: unknown;
  time?: unknown;
  dateTime?: unknown;
  Time?: unknown;
  serialNo?: unknown;
  eventId?: unknown;
  ExternalKey?: unknown;
};

function hikEventToRow(event: HikEventLike, line: number): ParsedPunchRow {
  const employeeCode = String(
    event.employeeNoString ?? event.employeeCode ?? event.EmpNo ?? '',
  ).trim();
  const punchedRaw = String(
    event.time ?? event.dateTime ?? event.Time ?? '',
  ).trim();
  const serial = event.serialNo ?? event.eventId ?? event.ExternalKey;
  const externalKey =
    serial != null && String(serial).trim()
      ? clipExternalKey(`hik:${String(serial).trim()}`)
      : undefined;
  return parsePunchRowInput(
    {
      employeeCode,
      punchedAt: punchedRaw,
      externalKey,
    },
    line,
  );
}

/**
 * Hikvision-like JSON: single AccessControllerEvent, events[], or row array.
 */
export function parseHikJson(payload: unknown): VendorParseResult {
  const rows: ParsedPunchRow[] = [];
  const errors: PunchParseError[] = [];

  let events: HikEventLike[] = [];
  if (payload == null) {
    return {
      rows,
      errors: [{ line: 1, message: 'hr.punch.payloadRequired' }],
    };
  }
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return {
        rows,
        errors: [{ line: 1, message: 'hr.punch.invalidJson' }],
      };
    }
  }
  if (Array.isArray(payload)) {
    events = payload as HikEventLike[];
  } else if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (obj.AccessControllerEvent && typeof obj.AccessControllerEvent === 'object') {
      events = [obj.AccessControllerEvent as HikEventLike];
    } else if (Array.isArray(obj.events)) {
      events = obj.events as HikEventLike[];
    } else if (
      obj.employeeNoString != null ||
      obj.employeeCode != null ||
      obj.EmpNo != null
    ) {
      events = [obj as HikEventLike];
    } else {
      errors.push({ line: 1, message: 'hr.punch.hikNoEvents' });
      return { rows, errors };
    }
  } else {
    errors.push({ line: 1, message: 'hr.punch.invalidJson' });
    return { rows, errors };
  }

  events.forEach((event, index) => {
    const line = index + 1;
    try {
      rows.push(hikEventToRow(event ?? {}, line));
    } catch (err) {
      errors.push({
        line,
        message: err instanceof Error ? err.message : 'hr.punch.parseFailed',
      });
    }
  });

  return { rows, errors };
}

export function parseGenericVendorPayload(input: {
  rows?: Array<{
    employeeCode?: string | null;
    punchedAt?: string | null;
    externalKey?: string | null;
  }>;
  csv?: string | null;
  text?: string | null;
}): VendorParseResult {
  const rows: ParsedPunchRow[] = [];
  const errors: PunchParseError[] = [];

  const csvOrText =
    (typeof input.csv === 'string' && input.csv.trim()
      ? input.csv
      : null) ??
    (typeof input.text === 'string' && input.text.trim() ? input.text : null);

  if (csvOrText) {
    const fromCsv = parsePunchCsv(csvOrText);
    rows.push(...fromCsv.rows);
    errors.push(...fromCsv.errors);
  }

  if (Array.isArray(input.rows)) {
    input.rows.forEach((row, index) => {
      const line = index + 1;
      try {
        rows.push(parsePunchRowInput(row, line));
      } catch (err) {
        errors.push({
          line,
          message: err instanceof Error ? err.message : 'hr.punch.parseFailed',
        });
      }
    });
  }

  return { rows, errors };
}

/**
 * Dispatch vendor payload → ParsedPunchRow[].
 */
export function parseVendorPunchPayload(
  format: PunchVendorFormat | string,
  input: {
    rows?: Array<{
      employeeCode?: string | null;
      punchedAt?: string | null;
      externalKey?: string | null;
    }>;
    csv?: string | null;
    text?: string | null;
    payload?: unknown;
    body?: unknown;
  },
): VendorParseResult {
  const normalized = normalizeVendorFormat(format);

  if (normalized === PunchVendorFormat.ATTLOG) {
    const text =
      (typeof input.text === 'string' && input.text) ||
      (typeof input.csv === 'string' && input.csv) ||
      (typeof input.payload === 'string' && input.payload) ||
      (typeof input.body === 'string' && input.body) ||
      '';
    if (!String(text).trim()) {
      return {
        rows: [],
        errors: [{ line: 1, message: 'hr.punch.attlogTextRequired' }],
      };
    }
    return parseAttlogText(String(text));
  }

  if (normalized === PunchVendorFormat.HIK_JSON) {
    const payload =
      input.payload !== undefined
        ? input.payload
        : input.body !== undefined
          ? input.body
          : typeof input.text === 'string'
            ? input.text
            : null;
    return parseHikJson(payload);
  }

  return parseGenericVendorPayload(input);
}
