import { LotStatus } from '@silky/common';

/** True when lot master status blocks stock moves. */
export function isClosedLotStatus(status: string | null | undefined): boolean {
  return status === LotStatus.CLOSED;
}

/** Drop stock-level slices whose lotCode is in the CLOSED set. */
export function excludeClosedLotSlices<T extends { lotCode?: string | null }>(
  rows: T[],
  closedLotCodes: Set<string>,
): T[] {
  if (closedLotCodes.size === 0) {
    return rows;
  }
  return rows.filter((row) => !closedLotCodes.has(row.lotCode ?? ''));
}
