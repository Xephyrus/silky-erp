import { PurchaseOrderStatus } from '@silky/common';

/** Money / qty rounding used by WIP GL lite (collapse IEEE float noise). */
export function roundWipAmount(n: number): number {
  if (!Number.isFinite(n)) return n;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/**
 * PO statuses whose unit price may capitalize WIP materials.
 * Draft / pending-approval prices are excluded; missing firm price → 0 (skip GL).
 */
export const WIP_MATERIAL_PO_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.SUBMITTED,
  PurchaseOrderStatus.PARTIALLY_RECEIVED,
  PurchaseOrderStatus.RECEIVED,
];

/** Issue line amount = qty × last firm PO unit price (0 when missing/non-positive). */
export function issueLineAmount(quantity: number, unitPrice: number): number {
  const qty = Number(quantity);
  const price = Number(unitPrice);
  if (!(qty > 0) || !(price > 0) || !Number.isFinite(qty) || !Number.isFinite(price)) {
    return 0;
  }
  return roundWipAmount(qty * price);
}

/**
 * Release WIP on complete (→ FG) or scrap (→ expense).
 * Final release that covers remaining planned drains all remaining WIP.
 * `accountedBefore` = completed + scraped before this action.
 */
export function releaseWipAmount(input: {
  wipAmount: number;
  plannedQuantity: number;
  /** @deprecated Prefer accountedBefore; treated as accountedBefore when omitted. */
  completedBefore?: number;
  accountedBefore?: number;
  /** Release qty this action (complete or scrap). */
  completeQty: number;
}): number {
  const wip = roundWipAmount(Math.max(0, Number(input.wipAmount) || 0));
  const planned = Number(input.plannedQuantity);
  const accountedBefore = Number(
    input.accountedBefore ?? input.completedBefore ?? 0,
  );
  const completeQty = Number(input.completeQty);
  if (!(wip > 0) || !(planned > 0) || !(completeQty > 0)) {
    return 0;
  }
  const remaining = roundWipAmount(planned - accountedBefore);
  if (!(remaining > 0)) {
    return 0;
  }
  if (completeQty + 1e-9 >= remaining) {
    return wip;
  }
  return roundWipAmount((wip * completeQty) / remaining);
}

export interface PurchasePriceRow {
  itemId: string;
  unitPrice: number;
  /** PO createdAt (ISO or Date); newer wins. */
  poCreatedAt: Date | string;
}

/**
 * Pick latest firm PO unit price per item (by PO createdAt DESC).
 * Caller should only pass rows from WIP_MATERIAL_PO_STATUSES.
 * Items with no positive price are omitted (issue treats as 0).
 */
export function pickLatestPurchaseUnitPrices(
  rows: PurchasePriceRow[],
): Map<string, number> {
  const best = new Map<string, { price: number; at: number }>();
  for (const row of rows) {
    const itemId = String(row.itemId ?? '').trim();
    if (!itemId) continue;
    const price = Number(row.unitPrice);
    if (!(price > 0) || !Number.isFinite(price)) continue;
    const at = new Date(row.poCreatedAt).getTime();
    if (!Number.isFinite(at)) continue;
    const prev = best.get(itemId);
    if (!prev || at > prev.at) {
      best.set(itemId, { price: roundWipAmount(price), at });
    }
  }
  const out = new Map<string, number>();
  for (const [itemId, row] of best) {
    out.set(itemId, row.price);
  }
  return out;
}

export function nextGlEventSourceId(
  workOrderId: string,
  glEventSeq: number,
): string {
  return `${workOrderId}#${glEventSeq}`;
}
