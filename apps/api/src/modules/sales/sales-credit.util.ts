/** Pure helpers for sales credit-limit checks. */

function round4(value: number): number {
  if (!Number.isFinite(value)) return value;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function computeOrderTotal(
  lines: Array<{ quantity: string | number; unitPrice: string | number }>,
): number {
  return round4(
    lines.reduce(
      (sum, line) =>
        round4(sum + round4(Number(line.quantity) * Number(line.unitPrice))),
      0,
    ),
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
  // A credit note can legitimately make net AR negative, but that customer
  // credit must not increase the available credit limit.
  const effectiveOpenAr = Math.max(0, openAr);
  const effectiveOpenSo = Math.max(0, openSo);
  return effectiveOpenAr + effectiveOpenSo + orderTotal > creditLimit + 1e-9;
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
      openAr: Math.max(0, input.openAr),
      openSo: Math.max(0, input.openSo),
      orderTotal: input.orderTotal,
      creditLimit: input.creditLimit,
    },
  };
}
