/** Sum line qty × unitPrice for approval amount thresholds (4dp). */
export function sumLineAmount(
  lines: Array<{ quantity: string | number; unitPrice: string | number }>,
): number {
  let total = 0;
  for (const line of lines) {
    const lineAmount =
      Math.round(
        (Number(line.quantity) * Number(line.unitPrice) + Number.EPSILON) *
          10000,
      ) / 10000;
    total =
      Math.round((total + lineAmount + Number.EPSILON) * 10000) / 10000;
  }
  return total;
}
