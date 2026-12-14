const DEFAULT_BUSINESS_TIMEZONE = 'Asia/Shanghai';

/** Configured business timezone (IANA name). */
export function businessTimeZone(): string {
  return process.env.BUSINESS_TIMEZONE?.trim() || DEFAULT_BUSINESS_TIMEZONE;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function zonedParts(value: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Format an instant as the calendar date in the business timezone.
 * Date-only strings are returned unchanged by callers; this helper is for
 * timestamps such as issuedAt/paidAt/new Date().
 */
export function businessIsoDate(
  value: Date,
  timeZone = businessTimeZone(),
): string {
  if (Number.isNaN(value.getTime())) {
    throw new Error('Invalid date');
  }
  const parts = zonedParts(value, timeZone);
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${parts.year}-${mm}-${dd}`;
}

export function businessTodayIsoDate(timeZone = businessTimeZone()): string {
  return businessIsoDate(new Date(), timeZone);
}

/**
 * Convert a calendar date + HH:mm[:ss] wall clock in `timeZone` to a UTC Date.
 * Returns null when the date/time is invalid.
 */
export function zonedWallClockToUtc(
  isoDate: string,
  hhmm: string,
  timeZone = businessTimeZone(),
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? '').trim());
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(
    String(hhmm ?? '').trim(),
  );
  if (!dateMatch || !timeMatch) return null;
  if (!isValidTimeZone(timeZone)) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] != null ? Number(timeMatch[3]) : 0;

  // Iterate from a UTC guess until local wall clock matches (handles DST).
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 4; i += 1) {
    const local = zonedParts(new Date(utcMs), timeZone);
    const localAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
    );
    const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const diff = desiredAsUtc - localAsUtc;
    utcMs += diff;
    if (diff === 0) break;
  }

  const verified = zonedParts(new Date(utcMs), timeZone);
  if (
    verified.year !== year ||
    verified.month !== month ||
    verified.day !== day ||
    verified.hour !== hour ||
    verified.minute !== minute ||
    verified.second !== second
  ) {
    return null;
  }
  return new Date(utcMs);
}
