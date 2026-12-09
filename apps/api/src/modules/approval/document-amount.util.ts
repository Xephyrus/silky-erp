/** Sum line qty × unitPrice for approval amount thresholds. */
export function sumLineAmount(
  lines: Array<{ quantity: string | number; unitPrice: string | number }>,
): number {
  let total = 0;
  for (const line of lines) {
    total += Number(line.quantity) * Number(line.unitPrice);
  }
  return Math.round(total * 10000) / 10000;
}
