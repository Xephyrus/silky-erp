import { LotStatus } from '@silky/common';

/** Statuses that block inbound, outbound, and reserve. */
export const BLOCKED_LOT_STATUSES: LotStatus[] = [
  LotStatus.CLOSED,
  LotStatus.EXPIRED,
  LotStatus.QUARANTINE,
];

/** True when lot master status blocks stock moves. */
export function isBlockedLotStatus(status: string | null | undefined): boolean {
  return (
    status === LotStatus.CLOSED ||
    status === LotStatus.EXPIRED ||
    status === LotStatus.QUARANTINE
  );
}

/**
 * A lot is expired from the day after its expiryDate (business timezone date).
 * On the expiry date itself it is still usable.
 */
export function isExpiredLotDate(
  expiryDate: string | null | undefined,
  todayIsoDate: string,
): boolean {
  const expiry = expiryDate?.trim();
  if (!expiry) return false;
  return expiry.slice(0, 10) < todayIsoDate.slice(0, 10);
}

/** @deprecated Prefer isBlockedLotStatus — CLOSED is one blocked status. */
export function isClosedLotStatus(status: string | null | undefined): boolean {
  return isBlockedLotStatus(status);
}

/** Drop stock-level slices whose lotCode is in the blocked set. */
export function excludeBlockedLotSlices<T extends { lotCode?: string | null }>(
  rows: T[],
  blockedLotCodes: Set<string>,
): T[] {
  if (blockedLotCodes.size === 0) {
    return rows;
  }
  return rows.filter((row) => !blockedLotCodes.has(row.lotCode ?? ''));
}

/** Alias kept for call-site clarity around CLOSED-era naming. */
export const excludeClosedLotSlices = excludeBlockedLotSlices;

/**
 * FEFO then FIFO: earlier expiryDate first; null/empty expiry last;
 * ties break on createdAt ascending.
 */
export function compareFefoThenFifo(
  a: { expiryDate: string | null | undefined; createdAt: Date | string },
  b: { expiryDate: string | null | undefined; createdAt: Date | string },
): number {
  const ae = a.expiryDate?.trim() || null;
  const be = b.expiryDate?.trim() || null;
  if (ae && be) {
    if (ae < be) return -1;
    if (ae > be) return 1;
  } else if (ae && !be) {
    return -1;
  } else if (!ae && be) {
    return 1;
  }
  const at = new Date(a.createdAt).getTime();
  const bt = new Date(b.createdAt).getTime();
  if (at !== bt) return at - bt;
  return 0;
}

export function sortSlicesFefoThenFifo<
  T extends { lotCode?: string | null; createdAt: Date | string },
>(rows: T[], expiryByLotCode: Map<string, string | null>): T[] {
  return [...rows].sort((left, right) =>
    compareFefoThenFifo(
      {
        expiryDate: left.lotCode
          ? (expiryByLotCode.get(left.lotCode) ?? null)
          : null,
        createdAt: left.createdAt,
      },
      {
        expiryDate: right.lotCode
          ? (expiryByLotCode.get(right.lotCode) ?? null)
          : null,
        createdAt: right.createdAt,
      },
    ),
  );
}
