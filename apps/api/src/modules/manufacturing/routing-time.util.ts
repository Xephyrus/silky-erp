/** Round minutes to 4 decimals. */
export function roundMinutes(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Planned operation minutes for a WO qty:
 * setupMinutes + runMinutesPerUnit * plannedQuantity.
 */
export function plannedOperationMinutes(input: {
  setupMinutes: number;
  runMinutesPerUnit: number;
  plannedQuantity: number;
}): number {
  const setup = Math.max(0, Number(input.setupMinutes) || 0);
  const run = Math.max(0, Number(input.runMinutesPerUnit) || 0);
  const qty = Math.max(0, Number(input.plannedQuantity) || 0);
  return roundMinutes(setup + run * qty);
}
