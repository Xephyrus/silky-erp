import { businessIsoDate, businessTimeZone } from '../../../common/business-date.js';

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
  const dueUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  const localDate = businessIsoDate(asOf, timeZone);
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!localMatch) return 0;
  const asOfUtc = Date.UTC(
    Number(localMatch[1]),
    Number(localMatch[2]) - 1,
    Number(localMatch[3]),
  );
  return Math.max(0, Math.floor((asOfUtc - dueUtc) / 86_400_000));
}
