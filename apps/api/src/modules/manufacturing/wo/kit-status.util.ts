import { roundMinutes } from '../resources/routing-time.util.js';

export type KitLineInput = {
  workOrderLineId: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
  /**
   * Warehouse free ATP (on-hand − all reserved), shared across lines with the
   * same componentItemId. First row per item seeds the pool.
   */
  freeAvailableQuantity: number;
  /** This line's kit-lock reserved qty (already excluded from free ATP). */
  reservedQuantity?: number;
};

export type KitLineResult = {
  workOrderLineId: string;
  componentItemId: string;
  requiredQuantity: number;
  issuedQuantity: number;
  remainingQuantity: number;
  /** Cover allocated to this line (own reserved + taken free). */
  availableQuantity: number;
  shortfallQuantity: number;
  ready: boolean;
};

export type KitStatusResult = {
  ready: boolean;
  lines: KitLineResult[];
};

/**
 * Kit readiness with shared free-ATP allocation per componentItemId.
 * Line order is preserved; each line's reserved covers only that line first,
 * then free pool is consumed sequentially so two lines cannot both claim the
 * same free qty.
 */
export function evaluateKitStatus(lines: KitLineInput[]): KitStatusResult {
  const freeLeft = new Map<string, number>();
  for (const line of lines) {
    const itemId = String(line.componentItemId ?? '');
    if (!itemId || freeLeft.has(itemId)) continue;
    freeLeft.set(
      itemId,
      Math.max(0, Number(line.freeAvailableQuantity) || 0),
    );
  }

  const evaluated: KitLineResult[] = lines.map((line) => {
    const itemId = String(line.componentItemId ?? '');
    const required = Math.max(0, Number(line.requiredQuantity) || 0);
    const issued = Math.max(0, Number(line.issuedQuantity) || 0);
    const remaining = roundMinutes(Math.max(0, required - issued));
    const reserved = Math.max(0, Number(line.reservedQuantity) || 0);
    const reservedCover = roundMinutes(Math.min(reserved, remaining));
    const needFromFree = roundMinutes(Math.max(0, remaining - reservedCover));
    const pool = freeLeft.get(itemId) ?? 0;
    const take = roundMinutes(Math.min(needFromFree, pool));
    if (itemId) {
      freeLeft.set(itemId, roundMinutes(Math.max(0, pool - take)));
    }
    const available = roundMinutes(reservedCover + take);
    const shortfall = roundMinutes(Math.max(0, remaining - available));
    return {
      workOrderLineId: line.workOrderLineId,
      componentItemId: line.componentItemId,
      requiredQuantity: roundMinutes(required),
      issuedQuantity: roundMinutes(issued),
      remainingQuantity: remaining,
      availableQuantity: available,
      shortfallQuantity: shortfall,
      ready: shortfall <= 1e-9,
    };
  });
  return {
    ready: evaluated.every((row) => row.ready),
    lines: evaluated,
  };
}

export {
  CHANGEOVER_ITEM_ANY,
  changeoverMinutesBetween,
  normalizeChangeoverItemKey,
  resolveChangeoverMinutes,
} from '../resources/changeover.util.js';
export type { ChangeoverRuleInput } from '../resources/changeover.util.js';
