import { describe, expect, it } from 'vitest';
import {
  computeOrderTotal,
  formatCreditLimitExceededMessage,
  isCreditLimitExceeded,
} from './sales-credit.util.js';

describe('sales-credit.util', () => {
  it('computes order total from lines', () => {
    expect(
      computeOrderTotal([
        { quantity: 2, unitPrice: 19.5 },
        { quantity: '1', unitPrice: '10' },
      ]),
    ).toBe(49);
  });

  it('collapses IEEE float noise in line products', () => {
    expect(
      computeOrderTotal([{ quantity: 1.00002, unitPrice: 10 }]),
    ).toBe(10.0002);
  });

  it('blocks when open AR + open SO + order exceed limit', () => {
    expect(
      isCreditLimitExceeded({
        creditLimit: 40,
        openAr: 0,
        openSo: 39,
        orderTotal: 19.5,
      }),
    ).toBe(true);
  });

  it('allows when within limit', () => {
    expect(
      isCreditLimitExceeded({
        creditLimit: 40,
        openAr: 0,
        openSo: 0,
        orderTotal: 39,
      }),
    ).toBe(false);
  });

  it('does not let negative net AR increase the available limit', () => {
    expect(
      isCreditLimitExceeded({
        creditLimit: 10,
        openAr: -100,
        openSo: 0,
        orderTotal: 20,
      }),
    ).toBe(true);
  });

  it('formats message with open SO', () => {
    expect(
      formatCreditLimitExceededMessage({
        creditLimit: 40,
        openAr: 0,
        openSo: 39,
        orderTotal: 19.5,
      }),
    ).toEqual({
      message: 'sales.order.creditLimitExceeded',
      args: {
        openAr: 0,
        openSo: 39,
        orderTotal: 19.5,
        creditLimit: 40,
      },
    });
  });
});
