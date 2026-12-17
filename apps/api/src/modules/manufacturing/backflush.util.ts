/**
 * Additional issue qty needed so issued covers proportional accounted FG.
 * needed = required * accountedAfter / planned; shortfall = max(0, needed - issued).
 * `accountedAfter` = completed + scraped after the action (or completed-only when no scrap).
 */
export function backflushIssueQuantity(input: {
  requiredQuantity: number;
  issuedQuantity: number;
  plannedQuantity: number;
  /** @deprecated Prefer accountedAfter. */
  completedAfter?: number;
  accountedAfter?: number;
}): number {
  const { requiredQuantity, issuedQuantity, plannedQuantity } = input;
  const accountedAfter = Number(
    input.accountedAfter ?? input.completedAfter ?? 0,
  );
  if (!(plannedQuantity > 0) || !(accountedAfter > 0)) {
    return 0;
  }
  const needed =
    Math.round(
      ((requiredQuantity * accountedAfter) / plannedQuantity) * 10000,
    ) / 10000;
  const shortfall = Math.round((needed - issuedQuantity) * 10000) / 10000;
  return shortfall > 1e-9 ? shortfall : 0;
}
