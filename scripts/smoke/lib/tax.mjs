/** Inclusive total → tax/net at 4dp (matches GlService.splitInclusiveTax). */
export function splitInclusiveTax(totalAmount, rate) {
  const total = Math.round(Number(totalAmount) * 10000) / 10000;
  if (!rate || rate <= 0 || total <= 0) {
    return { taxAmount: 0, netAmount: total };
  }
  const taxAmount = Math.round(((total * rate) / (1 + rate)) * 10000) / 10000;
  const netAmount = Math.round((total - taxAmount) * 10000) / 10000;
  return { taxAmount, netAmount };
}
