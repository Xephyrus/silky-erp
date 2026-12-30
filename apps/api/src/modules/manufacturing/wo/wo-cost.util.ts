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

export interface IssuedWipCostLayer {
  quantity: number;
  wipAmount: number;
}

/**
 * Parse persisted cost layers defensively. Zero-cost layers are meaningful
 * (an actual issue that booked no WIP) and therefore must be preserved.
 */
export function normalizeIssuedWipCostLayers(raw: unknown): IssuedWipCostLayer[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const layers: IssuedWipCostLayer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { quantity?: unknown; wipAmount?: unknown };
    const quantity = Number(candidate.quantity);
    const wipAmount = Number(candidate.wipAmount);
    if (!Number.isFinite(quantity) || quantity <= 1e-9) continue;
    layers.push({
      quantity: roundWipAmount(quantity),
      wipAmount: roundWipAmount(Number.isFinite(wipAmount) ? Math.max(0, wipAmount) : 0),
    });
  }
  return layers;
}

export function sumIssuedWipCostLayerAmounts(layers: readonly IssuedWipCostLayer[]): number {
  return roundWipAmount(layers.reduce((sum, layer) => sum + Number(layer.wipAmount || 0), 0));
}

/**
 * Cost event layer for WIP releases (WO complete/scrap, SCO receive). Unlike
 * issued-material layers, the amount is the WIP moved out of 1403 by that
 * event. Layers are kept even when costAmount is 0 so a zero-cost event is
 * distinguishable from legacy data that has no snapshot at all.
 */
export interface WipReleaseCostLayer {
  quantity: number;
  costAmount: number;
}

export function normalizeWipReleaseCostLayers(raw: unknown): WipReleaseCostLayer[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const layers: WipReleaseCostLayer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { quantity?: unknown; costAmount?: unknown };
    const quantity = Number(candidate.quantity);
    const costAmount = Number(candidate.costAmount);
    if (!Number.isFinite(quantity) || quantity <= 1e-9) continue;
    layers.push({
      quantity: roundWipAmount(quantity),
      costAmount: roundWipAmount(Number.isFinite(costAmount) ? Math.max(0, costAmount) : 0),
    });
  }
  return layers;
}

export function sumWipReleaseCostLayerAmounts(
  layers: readonly WipReleaseCostLayer[],
): number {
  return roundWipAmount(layers.reduce((sum, layer) => sum + Number(layer.costAmount || 0), 0));
}

export function sumWipReleaseCostLayerQuantities(
  layers: readonly WipReleaseCostLayer[],
): number {
  return roundWipAmount(layers.reduce((sum, layer) => sum + Number(layer.quantity || 0), 0));
}

/**
 * Append one WIP release event as a cost layer. Zero-quantity events are
 * ignored; explicit zero-cost events are preserved.
 */
export function appendWipReleaseCostLayer(input: {
  layers?: unknown;
  quantity: number;
  costAmount: number;
}): WipReleaseCostLayer[] {
  const layers = normalizeWipReleaseCostLayers(input.layers);
  const quantity = roundWipAmount(Number(input.quantity));
  if (!(Number.isFinite(quantity) && quantity > 1e-9)) {
    return layers;
  }
  layers.push({
    quantity,
    costAmount: roundWipAmount(Math.max(0, Number(input.costAmount) || 0)),
  });
  return layers;
}

export interface WipReleaseReversalPlan {
  nextLayers: WipReleaseCostLayer[];
  /** Amount represented by the consumed layers, LIFO. */
  removeAmount: number;
  /** Quantity covered by snapshotted layers. */
  coveredQuantity: number;
  /** Quantity without a snapshot (legacy / pre-migration events). */
  uncoveredQuantity: number;
}

/**
 * Plan reversal of WIP release events. Layers are consumed LIFO to match the
 * stock-inbound reversal order. Quantities not covered by any layer are
 * reported as uncovered so callers can refuse to invent a cost for legacy
 * completions/scraps/receives instead of averaging them into newer events.
 */
export function planWipReleaseReversal(input: {
  layers?: unknown;
  quantity: number;
}): WipReleaseReversalPlan {
  const nextLayers = normalizeWipReleaseCostLayers(input.layers);
  const requested = Math.max(
    0,
    Number.isFinite(Number(input.quantity)) ? Number(input.quantity) : 0,
  );
  let left = requested;
  let removeAmount = 0;
  while (left > 1e-9 && nextLayers.length > 0) {
    const lastIndex = nextLayers.length - 1;
    const layer = nextLayers[lastIndex]!;
    const take = Math.min(left, layer.quantity);
    const partAmount =
      take + 1e-9 >= layer.quantity
        ? layer.costAmount
        : roundWipAmount((layer.costAmount * take) / layer.quantity);
    removeAmount = roundWipAmount(removeAmount + partAmount);
    left = roundWipAmount(left - take);
    if (take + 1e-9 >= layer.quantity) {
      nextLayers.pop();
    } else {
      layer.quantity = roundWipAmount(layer.quantity - take);
      layer.costAmount = roundWipAmount(Math.max(0, layer.costAmount - partAmount));
    }
  }
  const uncoveredQuantity = roundWipAmount(Math.max(0, left));
  return {
    nextLayers,
    removeAmount,
    coveredQuantity: roundWipAmount(Math.max(0, requested - uncoveredQuantity)),
    uncoveredQuantity,
  };
}

/**
 * Append one issue batch's cost layer. Unlike the old cumulative snapshot,
 * a zero-amount layer is still stored so unissue can distinguish "explicitly
 * zero cost" from legacy rows with no snapshot at all.
 */
export function addIssuedWipCostLayer(input: {
  issuedWipLayers?: unknown;
  issuedQuantityBefore: number;
  issuedWipAmountBefore: number;
  quantity: number;
  wipAmount: number;
}): { layers: IssuedWipCostLayer[]; totalAmount: number } {
  let layers = normalizeIssuedWipCostLayers(input.issuedWipLayers);
  const beforeQty = Number(input.issuedQuantityBefore);
  const beforeAmount = roundWipAmount(Math.max(0, Number(input.issuedWipAmountBefore) || 0));
  // Preserve a legacy cumulative snapshot when it exists without layers.
  if (layers.length === 0 && beforeQty > 1e-9 && beforeAmount > 1e-9) {
    layers = [
      {
        quantity: roundWipAmount(beforeQty),
        wipAmount: beforeAmount,
      },
    ];
  }
  const quantity = roundWipAmount(Number(input.quantity));
  if (Number.isFinite(quantity) && quantity > 1e-9) {
    layers.push({
      quantity,
      wipAmount: roundWipAmount(Math.max(0, Number(input.wipAmount) || 0)),
    });
  }
  return { layers, totalAmount: sumIssuedWipCostLayerAmounts(layers) };
}

export interface IssuedWipReversalPlan {
  /** Layers remaining after consuming the requested quantity (LIFO). */
  nextLayers: IssuedWipCostLayer[];
  /** Snapshot amount represented by layers before this reversal. */
  snapshotBefore: number;
  /** Planned reversal amount covered by cost layers. */
  snapshotAmount: number;
  /** Quantity with no snapshot (legacy remainder), valued at fallback price. */
  legacyQuantity: number;
  legacyAmount: number;
  /** Total planned reversal before any WIP/labor clamp. */
  rawAmount: number;
}

/**
 * Plan a material-WIP reversal for an unissue batch.
 *
 * Tracked issues are consumed LIFO from their exact cost layers, matching the
 * stock layer LIFO policy. A zero-cost layer therefore reverses zero even if
 * the current purchase price is positive. Only quantities not covered by any
 * layer (legacy data or a legacy remainder after newer issues) use the
 * current-price fallback needed for backwards compatibility.
 */
export function planIssuedWipReversal(input: {
  issuedQuantity: number;
  issuedWipAmount: number;
  issuedWipLayers?: unknown;
  unissueQuantity: number;
  fallbackUnitPrice?: number;
}): IssuedWipReversalPlan {
  const issued = Number(input.issuedQuantity);
  let layers = normalizeIssuedWipCostLayers(input.issuedWipLayers);
  const snapshotBeforeRaw = roundWipAmount(Math.max(0, Number(input.issuedWipAmount) || 0));
  // A positive legacy cumulative snapshot (without layers) is one snapshot
  // layer over the issued quantity; never fall back to current price for it.
  if (layers.length === 0 && issued > 1e-9 && snapshotBeforeRaw > 1e-9) {
    layers = [
      {
        quantity: roundWipAmount(issued),
        wipAmount: snapshotBeforeRaw,
      },
    ];
  }
  const snapshotBefore = sumIssuedWipCostLayerAmounts(layers);
  let left = Math.min(
    Number.isFinite(issued) ? Math.max(0, issued) : 0,
    Number.isFinite(Number(input.unissueQuantity)) ? Math.max(0, Number(input.unissueQuantity)) : 0,
  );
  let snapshotAmount = 0;
  const nextLayers = layers.map((layer) => ({ ...layer }));
  while (left > 1e-9 && nextLayers.length > 0) {
    const lastIndex = nextLayers.length - 1;
    const layer = nextLayers[lastIndex]!;
    const take = Math.min(left, layer.quantity);
    const partAmount =
      take + 1e-9 >= layer.quantity
        ? layer.wipAmount
        : roundWipAmount((layer.wipAmount * take) / layer.quantity);
    snapshotAmount = roundWipAmount(snapshotAmount + partAmount);
    left = roundWipAmount(left - take);
    if (take + 1e-9 >= layer.quantity) {
      nextLayers.pop();
    } else {
      layer.quantity = roundWipAmount(layer.quantity - take);
      layer.wipAmount = roundWipAmount(Math.max(0, layer.wipAmount - partAmount));
    }
  }
  const legacyQuantity = roundWipAmount(Math.max(0, left));
  const legacyAmount = issueLineAmount(legacyQuantity, input.fallbackUnitPrice ?? 0);
  return {
    nextLayers,
    snapshotBefore,
    snapshotAmount,
    legacyQuantity,
    legacyAmount,
    rawAmount: roundWipAmount(snapshotAmount + legacyAmount),
  };
}

/**
 * Settle a planned reversal after any WIP/labor clamp. Layer quantities are
 * already reduced by the returned quantity; layer amounts are scaled to the
 * snapshot amount that actually remains booked.
 */
export function settleIssuedWipReversal(
  plan: IssuedWipReversalPlan,
  appliedAmount: number,
): { layers: IssuedWipCostLayer[]; remainingSnapshotAmount: number } {
  const applied = roundWipAmount(
    Math.min(Math.max(0, Number(appliedAmount) || 0), Math.max(0, plan.rawAmount)),
  );
  const appliedLayer =
    plan.rawAmount > 1e-9 ? roundWipAmount((plan.snapshotAmount * applied) / plan.rawAmount) : 0;
  const layerNow = Math.min(plan.snapshotAmount, appliedLayer);
  const target = roundWipAmount(Math.max(0, plan.snapshotBefore - layerNow));
  let layers = plan.nextLayers.map((layer) => ({ ...layer }));
  if (layers.length > 0) {
    const current = sumIssuedWipCostLayerAmounts(layers);
    if (target <= 1e-9) {
      layers = layers.map((layer) => ({ ...layer, wipAmount: 0 }));
    } else if (Math.abs(current - target) > 1e-4) {
      if (current > 1e-9) {
        const factor = target / current;
        layers = layers.map((layer) => ({
          ...layer,
          wipAmount: roundWipAmount(layer.wipAmount * factor),
        }));
      } else {
        layers[layers.length - 1]!.wipAmount = target;
      }
    }
  }
  return {
    layers,
    remainingSnapshotAmount: sumIssuedWipCostLayerAmounts(layers),
  };
}

/** Split a clamped total reversal across parts proportionally to raw plans. */
export function allocateWipReversalAmounts(
  rawAmounts: readonly number[],
  appliedTotal: number,
): number[] {
  const totalRaw = roundWipAmount(
    rawAmounts.reduce((sum, raw) => sum + Math.max(0, Number(raw) || 0), 0),
  );
  if (rawAmounts.length === 0) return [];
  const applied = roundWipAmount(
    Math.min(Math.max(0, Number(appliedTotal) || 0), Math.max(0, totalRaw)),
  );
  if (!(applied > 1e-9) || !(totalRaw > 1e-9)) {
    return rawAmounts.map(() => 0);
  }
  const scale = applied / totalRaw;
  let remaining = applied;
  return rawAmounts.map((raw, index) => {
    if (index === rawAmounts.length - 1) {
      return roundWipAmount(Math.max(0, remaining));
    }
    const positiveRaw = Math.max(0, Number(raw) || 0);
    const value = roundWipAmount(Math.min(positiveRaw, positiveRaw * scale));
    remaining = roundWipAmount(remaining - value);
    return value;
  });
}

/**
 * Reverse a proportional share of snapshotted line WIP on unissue.
 * Full unissue (qty ≈ issued) returns the entire snapshot to avoid float residue.
 */
export function reverseSnapshottedWipAmount(input: {
  issuedQuantity: number;
  issuedWipAmount: number;
  unissueQuantity: number;
}): number {
  const issued = Number(input.issuedQuantity);
  const snap = roundWipAmount(Math.max(0, Number(input.issuedWipAmount) || 0));
  const qty = Number(input.unissueQuantity);
  if (!(issued > 1e-9) || !(qty > 1e-9) || !(snap > 0)) {
    return 0;
  }
  if (qty + 1e-9 >= issued) {
    return snap;
  }
  return roundWipAmount((snap * qty) / issued);
}

/**
 * Prefer snapshotted line WIP; fall back to qty × current firm PO price when
 * legacy rows have issued qty but `issuedWipAmount` is still 0.
 */
export function reverseIssuedLineWipAmount(input: {
  issuedQuantity: number;
  issuedWipAmount: number;
  issuedWipLayers?: unknown;
  unissueQuantity: number;
  fallbackUnitPrice?: number;
}): number {
  return planIssuedWipReversal(input).rawAmount;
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
  const accountedBefore = Number(input.accountedBefore ?? input.completedBefore ?? 0);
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
export function pickLatestPurchaseUnitPrices(rows: PurchasePriceRow[]): Map<string, number> {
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

export function nextGlEventSourceId(workOrderId: string, glEventSeq: number): string {
  return `${workOrderId}#${glEventSeq}`;
}
