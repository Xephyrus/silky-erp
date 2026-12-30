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

/**
 * Reverse a moving-average blend after removing `removeQty` at total `removeAmount`.
 * Caller passes on-hand **after** the stock reverse. When on-hand is depleted, cost is 0.
 * If `removeAmount` exceeds book value, result clamps to 0.
 */
export function unblendUnitCost(input: {
  onHandAfter: number;
  removeQty: number;
  currentUnitCost: number;
  removeAmount: number;
}): number {
  const onHandAfter = Math.max(0, Number(input.onHandAfter) || 0);
  if (!(onHandAfter > 0)) {
    return 0;
  }
  const removeQty = Math.max(0, Number(input.removeQty) || 0);
  const currentUnitCost = Math.max(0, Number(input.currentUnitCost) || 0);
  const removeAmount = Math.max(0, Number(input.removeAmount) || 0);
  const onHandBefore = roundUnitCost(onHandAfter + removeQty);
  const bookValue = roundUnitCost(onHandBefore * currentUnitCost);
  const nextValue = roundUnitCost(bookValue - removeAmount);
  if (!(nextValue > 0)) {
    return 0;
  }
  return roundUnitCost(nextValue / onHandAfter);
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
