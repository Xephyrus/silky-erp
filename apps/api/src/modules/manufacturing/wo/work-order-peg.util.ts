import { roundBomQty } from '../resources/bom-explode.util.js';

/** Unfinished qty that can cover SO open demand. */
export function workOrderRemainingQty(
  plannedQuantity: number | string,
  completedQuantity: number | string,
): number {
  const remaining =
    Number(plannedQuantity) - Number(completedQuantity);
  if (!Number.isFinite(remaining) || remaining <= 1e-9) {
    return 0;
  }
  return roundBomQty(remaining);
}

/**
 * Apply pegged then unpegged FG cover against an SO line open qty.
 * Mutates remainingUnpeggedCoverByItem.
 */
export function applySalesDemandCover(input: {
  openQuantity: number;
  peggedCover: number;
  itemId: string;
  remainingUnpeggedCoverByItem: Map<string, number> | null;
}): number {
  let open = roundBomQty(input.openQuantity);
  if (!(open > 1e-9)) {
    return 0;
  }
  if (input.peggedCover > 1e-9) {
    const applied = Math.min(open, input.peggedCover);
    open = roundBomQty(open - applied);
  }
  if (!(open > 1e-9) || !input.remainingUnpeggedCoverByItem) {
    return open > 1e-9 ? open : 0;
  }
  const covered = input.remainingUnpeggedCoverByItem.get(input.itemId) ?? 0;
  if (covered > 1e-9) {
    const applied = Math.min(open, covered);
    open = roundBomQty(open - applied);
    input.remainingUnpeggedCoverByItem.set(
      input.itemId,
      roundBomQty(covered - applied),
    );
  }
  return open > 1e-9 ? open : 0;
}
