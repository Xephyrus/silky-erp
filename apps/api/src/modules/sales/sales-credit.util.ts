/** Pure helpers for sales credit-limit checks. */

export function computeOrderTotal(
  lines: Array<{ quantity: string | number; unitPrice: string | number }>,
): number {
  return lines.reduce(
    (sum, line) => sum + Number(line.quantity) * Number(line.unitPrice),
    0,
  );
}

/**
 * Returns true when open AR + open SO exposure + this order exceed the limit.
 * Callers pass already-aggregated openAr / openSo.
 */
export function isCreditLimitExceeded(input: {
  creditLimit: number;
  openAr: number;
  openSo: number;
  orderTotal: number;
}): boolean {
  const { creditLimit, openAr, openSo, orderTotal } = input;
  if (!Number.isFinite(creditLimit)) {
    return false;
  }
  return openAr + openSo + orderTotal > creditLimit + 1e-9;
}

export function formatCreditLimitExceededMessage(input: {
  creditLimit: number;
  openAr: number;
  openSo: number;
  orderTotal: number;
}): {
  message: 'sales.order.creditLimitExceeded';
  args: {
    openAr: number;
    openSo: number;
    orderTotal: number;
    creditLimit: number;
  };
} {
  return {
    message: 'sales.order.creditLimitExceeded',
    args: {
      openAr: input.openAr,
      openSo: input.openSo,
      orderTotal: input.orderTotal,
      creditLimit: input.creditLimit,
    },
  };
}
