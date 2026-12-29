import { roundUnitCost as round4 } from '../inventory/unit-cost.util.js';

export type LandedCostAllocationBasis = 'VALUE' | 'QUANTITY';

export type LandedCostLineInput = {
  key: string;
  quantity: number;
  /** Receipt line value in base/document currency (quantity × PO unitPrice). */
  value: number;
};

export type LandedCostAllocation = {
  key: string;
  freight: number;
  other: number;
  total: number;
};

const COST_SCALE = 10000;

function allocateAmount(total: number, weights: number[]): number[] {
  const totalUnits = Math.round(Math.max(0, Number(total) || 0) * COST_SCALE);
  if (totalUnits <= 0 || weights.length === 0) {
    return weights.map(() => 0);
  }
  const totalWeight = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (!(totalWeight > 0)) {
    return weights.map(() => 0);
  }
  const exact = weights.map((weight) => (totalUnits * Math.max(0, weight)) / totalWeight);
  const units = exact.map((value) => Math.floor(value));
  let remaining = totalUnits - units.reduce((sum, value) => sum + value, 0);
  if (remaining > 0) {
    const order = exact
      .map((value, index) => ({
        index,
        remaining: value - units[index]!,
        weight: Math.max(0, weights[index]!),
      }))
      .sort((a, b) => {
        if (b.remaining !== a.remaining) return b.remaining - a.remaining;
        if (b.weight !== a.weight) return b.weight - a.weight;
        return a.index - b.index;
      });
    for (let i = 0; i < order.length && remaining > 0; i += 1) {
      units[order[i]!.index] += 1;
      remaining -= 1;
    }
  }
  return units.map((value) => round4(value / COST_SCALE));
}

/**
 * Split freight and other charges across receipt lines. Value allocation uses
 * line value; when all values are zero it falls back to quantity. Integer
 * 1e-4 units with largest-remainder distribution keep the sum exact.
 */
export function allocateLandedCost(input: {
  lines: LandedCostLineInput[];
  freightAmount: number;
  otherCostAmount: number;
  allocationBasis?: LandedCostAllocationBasis;
}): LandedCostAllocation[] {
  const lines = input.lines;
  if (lines.length === 0) return [];
  const byQuantity = input.allocationBasis === 'QUANTITY';
  const totalValue = lines.reduce((sum, line) => sum + Math.max(0, Number(line.value) || 0), 0);
  const valueWeights = lines.map((line) => Math.max(0, Number(line.value) || 0));
  const quantityWeights = lines.map((line) => Math.max(0, Number(line.quantity) || 0));
  const weights = byQuantity || !(totalValue > 1e-9) ? quantityWeights : valueWeights;
  const freight = allocateAmount(Number(input.freightAmount) || 0, weights);
  const other = allocateAmount(Number(input.otherCostAmount) || 0, weights);
  return lines.map((line, index) => ({
    key: line.key,
    freight: freight[index]!,
    other: other[index]!,
    total: round4(freight[index]! + other[index]!),
  }));
}
