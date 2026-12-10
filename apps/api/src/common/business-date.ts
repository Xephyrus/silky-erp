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
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const get = (type: 'year' | 'month' | 'day'): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function businessTodayIsoDate(timeZone = businessTimeZone()): string {
  return businessIsoDate(new Date(), timeZone);
}
