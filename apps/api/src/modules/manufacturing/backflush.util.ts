/**
 * Additional issue qty needed so issued covers proportional complete.
 * needed = required * completedAfter / planned; shortfall = max(0, needed - issued).
 */
export function backflushIssueQuantity(input: {
  requiredQuantity: number;
  issuedQuantity: number;
  plannedQuantity: number;
  completedAfter: number;
}): number {
  const {
    requiredQuantity,
    issuedQuantity,
    plannedQuantity,
    completedAfter,
  } = input;
  if (!(plannedQuantity > 0) || !(completedAfter > 0)) {
    return 0;
  }
  const needed =
    Math.round(
      ((requiredQuantity * completedAfter) / plannedQuantity) * 10000,
    ) / 10000;
  const shortfall = Math.round((needed - issuedQuantity) * 10000) / 10000;
  return shortfall > 1e-9 ? shortfall : 0;
}
