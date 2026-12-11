/** Round minutes / money to 4 decimals. */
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

/**
 * Standard labor amount to capitalize into WIP on operation report:
 * (plannedMinutes / 60) × laborRatePerHour.
 */
export function laborCostAmount(input: {
  plannedMinutes: number;
  laborRatePerHour: number;
}): number {
  const minutes = Math.max(0, Number(input.plannedMinutes) || 0);
  const rate = Math.max(0, Number(input.laborRatePerHour) || 0);
  if (!(minutes > 0) || !(rate > 0)) {
    return 0;
  }
  return roundMinutes((minutes / 60) * rate);
}

/** Count PENDING routing snapshots (FG complete is blocked while > 0). */
export function countPendingOperations(
  operations: Array<{ status: string }>,
): number {
  return operations.filter((op) => op.status === 'PENDING').length;
}
