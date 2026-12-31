import { round4 } from '../finance/gl/gl-math.util.js';

export type QiDecisionAction = 'pass' | 'fail';

export interface QiDecisionLayer {
  action: QiDecisionAction;
  quantity: number;
  concession?: boolean;
  serialNumbers?: string[];
}

export function normalizeQiDecisionLayers(raw: unknown): QiDecisionLayer[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const layers: QiDecisionLayer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as {
      action?: unknown;
      quantity?: unknown;
      concession?: unknown;
      serialNumbers?: unknown;
    };
    const action = candidate.action === 'pass' || candidate.action === 'fail' ? candidate.action : null;
    const quantity = round4(Number(candidate.quantity));
    if (!action || !(Number.isFinite(quantity) && quantity > 1e-9)) continue;
    const layer: QiDecisionLayer = { action, quantity };
    if (action === 'pass' && candidate.concession === true) {
      layer.concession = true;
    }
    if (Array.isArray(candidate.serialNumbers)) {
      const codes = candidate.serialNumbers
        .map((code) => String(code ?? '').trim())
        .filter(Boolean);
      if (codes.length > 0) layer.serialNumbers = codes;
    }
    layers.push(layer);
  }
  return layers;
}

export function sumQiDecisionLayerQuantities(
  layers: readonly QiDecisionLayer[],
  action: QiDecisionAction,
): number {
  return round4(
    layers.reduce((sum, layer) => (layer.action === action ? sum + layer.quantity : sum), 0),
  );
}

export function appendQiDecisionLayer(input: {
  layers?: unknown;
  action: QiDecisionAction;
  quantity: number;
  concession?: boolean;
  serialNumbers?: string[];
}): QiDecisionLayer[] {
  const layers = normalizeQiDecisionLayers(input.layers);
  const quantity = round4(Number(input.quantity));
  if (!(Number.isFinite(quantity) && quantity > 1e-9)) return layers;
  const layer: QiDecisionLayer = { action: input.action, quantity };
  if (input.action === 'pass' && input.concession === true) {
    layer.concession = true;
  }
  if (input.serialNumbers && input.serialNumbers.length > 0) {
    layer.serialNumbers = [...input.serialNumbers];
  }
  layers.push(layer);
  return layers;
}

export interface QiDecisionReversalPlan {
  nextLayers: QiDecisionLayer[];
  coveredQuantity: number;
  uncoveredQuantity: number;
  concessionQuantity: number;
  serialNumbers: string[];
}

/**
 * Consume layers of one action LIFO (skipping the other action).
 * Serial codes are taken from the end of each consumed layer's list.
 */
export function planQiDecisionReversal(input: {
  layers?: unknown;
  action: QiDecisionAction;
  quantity: number;
}): QiDecisionReversalPlan {
  const nextLayers = normalizeQiDecisionLayers(input.layers);
  const requested = Math.max(
    0,
    Number.isFinite(Number(input.quantity)) ? round4(Number(input.quantity)) : 0,
  );
  let left = requested;
  let concessionQuantity = 0;
  const serialNumbers: string[] = [];

  for (let i = nextLayers.length - 1; i >= 0 && left > 1e-9; i--) {
    const layer = nextLayers[i]!;
    if (layer.action !== input.action) continue;
    const take = Math.min(left, layer.quantity);
    if (layer.concession === true) {
      concessionQuantity = round4(concessionQuantity + take);
    }
    const codes = layer.serialNumbers ?? [];
    if (codes.length > 0) {
      const takeInt = Math.round(take);
      const slice = codes.splice(codes.length - takeInt, takeInt);
      serialNumbers.unshift(...slice);
      if (codes.length === 0) delete layer.serialNumbers;
      else layer.serialNumbers = codes;
    }
    left = round4(left - take);
    if (take + 1e-9 >= layer.quantity) {
      nextLayers.splice(i, 1);
    } else {
      layer.quantity = round4(layer.quantity - take);
    }
  }

  const uncoveredQuantity = round4(Math.max(0, left));
  return {
    nextLayers,
    coveredQuantity: round4(Math.max(0, requested - uncoveredQuantity)),
    uncoveredQuantity,
    concessionQuantity,
    serialNumbers,
  };
}
