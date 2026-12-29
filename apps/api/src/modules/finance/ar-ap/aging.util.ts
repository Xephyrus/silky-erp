import {
  businessIsoDate,
  businessTimeZone,
  zonedWallClockToUtc,
} from '../../../common/business-date.js';

/**
 * Whole calendar days past an ISO due date, evaluated in the business timezone.
 * Due dates are date-only values, so they must roll over at local midnight,
 * not at 08:00 Asia/Shanghai (UTC midnight).
 */
export function daysPastDueIsoDate(
  asOf: Date,
  dueDate: string,
  timeZone = businessTimeZone(),
): number {
  const trimmed = dueDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return 0;
  const dueUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const localDate = businessIsoDate(asOf, timeZone);
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!localMatch) return 0;
  const asOfUtc = Date.UTC(Number(localMatch[1]), Number(localMatch[2]) - 1, Number(localMatch[3]));
  return Math.max(0, Math.floor((asOfUtc - dueUtc) / 86_400_000));
}

/**
 * End of the business-calendar day containing `asOf` (23:59:59.999 local).
 * Historical aging `asOf` values are business dates, so the inclusive filter
 * must not use UTC midnight/day boundaries.
 */
export function endOfBusinessDay(asOf: Date, timeZone = businessTimeZone()): Date {
  const date = businessIsoDate(asOf, timeZone);
  const end = zonedWallClockToUtc(date, '23:59:59', timeZone);
  return end ? new Date(end.getTime() + 999) : asOf;
}
