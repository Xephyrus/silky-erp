/** Round money / qty to 4 decimals (collapse IEEE float noise). */
export function roundUnitCost(n: number): number {
  if (!Number.isFinite(n)) return n;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/**
 * Weighted-average unit cost after receiving `addQty` at total `addAmount`.
 * When priorQty <= 0, result is addAmount/addQty (or 0).
 */
export function blendUnitCost(input: {
  priorQty: number;
  priorUnitCost: number;
  addQty: number;
  addAmount: number;
}): number {
  const addQty = Number(input.addQty);
  const addAmount = Math.max(0, Number(input.addAmount) || 0);
  if (!(addQty > 0) || !Number.isFinite(addQty)) {
    return roundUnitCost(Math.max(0, Number(input.priorUnitCost) || 0));
  }
  const priorQty = Math.max(0, Number(input.priorQty) || 0);
  const priorUnitCost = Math.max(0, Number(input.priorUnitCost) || 0);
  if (!(priorQty > 0)) {
    return roundUnitCost(addAmount / addQty);
  }
  const priorValue = priorQty * priorUnitCost;
  return roundUnitCost((priorValue + addAmount) / (priorQty + addQty));
}

/** COGS amount for a ship line; 0 when unit cost or qty is non-positive. */
export function lineCogsAmount(quantity: number, unitCost: number): number {
  const qty = Number(quantity);
  const cost = Number(unitCost);
  if (!(qty > 0) || !(cost > 0) || !Number.isFinite(qty) || !Number.isFinite(cost)) {
    return 0;
  }
  return roundUnitCost(qty * cost);
}
