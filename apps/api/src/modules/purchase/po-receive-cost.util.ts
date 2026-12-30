import { roundUnitCost } from '../inventory/unit-cost.util.js';

export interface ReceiveCostLayer {
  quantity: number;
  costAmount: number;
}

/**
 * Parse persisted receive cost layers. Zero-cost layers are kept so unreceive
 * can distinguish an explicit zero-amount receive from legacy missing snapshots.
 */
export function normalizeReceiveCostLayers(raw: unknown): ReceiveCostLayer[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const layers: ReceiveCostLayer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { quantity?: unknown; costAmount?: unknown };
    const quantity = Number(candidate.quantity);
    const costAmount = Number(candidate.costAmount);
    if (!Number.isFinite(quantity) || quantity <= 1e-9) continue;
    layers.push({
      quantity: roundUnitCost(quantity),
      costAmount: roundUnitCost(Number.isFinite(costAmount) ? Math.max(0, costAmount) : 0),
    });
  }
  return layers;
}

export function appendReceiveCostLayer(input: {
  receiveCostLayers?: unknown;
  quantity: number;
  costAmount: number;
}): ReceiveCostLayer[] {
  const layers = normalizeReceiveCostLayers(input.receiveCostLayers);
  const quantity = roundUnitCost(Number(input.quantity));
  if (!(Number.isFinite(quantity) && quantity > 1e-9)) {
    return layers;
  }
  layers.push({
    quantity,
    costAmount: roundUnitCost(Math.max(0, Number(input.costAmount) || 0)),
  });
  return layers;
}

export interface ReceiveCostReversalPlan {
  nextLayers: ReceiveCostLayer[];
  /** Amount covered by snapshotted layers (LIFO). */
  layerAmount: number;
  /** Quantity not covered by layers (legacy), valued at fallback unit price. */
  legacyQuantity: number;
  legacyAmount: number;
  /** Total amount to remove from moving-average unitCost. */
  removeAmount: number;
}

/**
 * Plan an unreceive cost reversal. Snapshotted batches are consumed LIFO.
 * Only uncovered legacy quantity falls back to `qty × fallbackUnitPrice`
 * (freight/other from pre-layer receives is lost).
 */
export function planReceiveCostReversal(input: {
  receiveCostLayers?: unknown;
  unreceiveQuantity: number;
  fallbackUnitPrice?: number;
}): ReceiveCostReversalPlan {
  const layers = normalizeReceiveCostLayers(input.receiveCostLayers);
  let left = Math.max(
    0,
    Number.isFinite(Number(input.unreceiveQuantity)) ? Number(input.unreceiveQuantity) : 0,
  );
  let layerAmount = 0;
  const nextLayers = layers.map((layer) => ({ ...layer }));
  while (left > 1e-9 && nextLayers.length > 0) {
    const lastIndex = nextLayers.length - 1;
    const layer = nextLayers[lastIndex]!;
    const take = Math.min(left, layer.quantity);
    const partAmount =
      take + 1e-9 >= layer.quantity
        ? layer.costAmount
        : roundUnitCost((layer.costAmount * take) / layer.quantity);
    layerAmount = roundUnitCost(layerAmount + partAmount);
    left = roundUnitCost(left - take);
    if (take + 1e-9 >= layer.quantity) {
      nextLayers.pop();
    } else {
      layer.quantity = roundUnitCost(layer.quantity - take);
      layer.costAmount = roundUnitCost(Math.max(0, layer.costAmount - partAmount));
    }
  }
  const legacyQuantity = roundUnitCost(Math.max(0, left));
  const fallback = Math.max(0, Number(input.fallbackUnitPrice) || 0);
  const legacyAmount =
    legacyQuantity > 1e-9 && fallback > 0 ? roundUnitCost(legacyQuantity * fallback) : 0;
  return {
    nextLayers,
    layerAmount,
    legacyQuantity,
    legacyAmount,
    removeAmount: roundUnitCost(layerAmount + legacyAmount),
  };
}
