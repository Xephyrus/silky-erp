import { roundBomQty } from '../resources/bom-explode.util.js';

/** Remaining FG still covered by a work order (planned − completed). */
export function workOrderFgRemaining(
  plannedQuantity: number | string,
  completedQuantity: number | string,
): number {
  const remaining = Number(plannedQuantity) - Number(completedQuantity);
  if (!Number.isFinite(remaining) || remaining <= 1e-9) {
    return 0;
  }
  return roundBomQty(remaining);
}

/**
 * Reduce open SO qty by pegged WO cover for that line, then by unpegged
 * same-item FG cover (generic). Mutates remainingUnpeggedCover.
 */
export function applySoFgCoverage(input: {
  openQuantity: number;
  peggedCover: number;
  unpeggedCoverByItem: Map<string, number> | null;
  itemId: string;
}): number {
  let open = input.openQuantity;
  if (!(open > 1e-9)) {
    return 0;
  }
  if (input.peggedCover > 1e-9) {
    const applied = Math.min(open, input.peggedCover);
    open = roundBomQty(open - applied);
  }
  if (open <= 1e-9) {
    return 0;
  }
  if (!input.unpeggedCoverByItem) {
    return roundBomQty(open);
  }
  const covered = input.unpeggedCoverByItem.get(input.itemId) ?? 0;
  if (covered > 1e-9) {
    const applied = Math.min(open, covered);
    open = roundBomQty(open - applied);
    input.unpeggedCoverByItem.set(
      input.itemId,
      roundBomQty(covered - applied),
    );
  }
  return open > 1e-9 ? roundBomQty(open) : 0;
}
