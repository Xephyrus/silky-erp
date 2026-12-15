/**
 * Amount still available to invoice/commit after already-invoiced amounts.
 *
 * Sales invoices are issued per shipment segment, so an order's shipped total
 * can be larger than what has already been invoiced. Subtract only what has
 * been issued (never drafts) and clamp tiny floating-point drift to zero.
 */
export function computeUninvoicedAmount(
  totalAmount: number,
  invoicedAmount: number,
): number {
  if (!Number.isFinite(totalAmount) || !Number.isFinite(invoicedAmount)) {
    return 0;
  }
  const remaining =
    Math.round(
      (Number(totalAmount) - Number(invoicedAmount) + Number.EPSILON) * 10000,
    ) / 10000;
  return remaining > 1e-9 ? remaining : 0;
}
