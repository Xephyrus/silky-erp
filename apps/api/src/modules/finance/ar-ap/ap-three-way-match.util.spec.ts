import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertApThreeWayMatch,
  poUnitPriceToDoc,
  resolveLegacyInvoiceLines,
  seedApInvoiceLinesFromPo,
  sumInvoiceLineAmounts,
} from './ap-three-way-match.util.js';

describe('poUnitPriceToDoc / seed / sum', () => {
  it('converts base PO price into document currency', () => {
    expect(poUnitPriceToDoc(100, 'CNY', 'CNY', 1)).toBe(100);
    expect(poUnitPriceToDoc(100, 'USD', 'CNY', 5)).toBe(20);
  });

  it('seeds remaining receivable qty at PO doc price', () => {
    const lines = seedApInvoiceLinesFromPo({
      poLines: [
        { id: 'L1', receivedQuantity: 10, unitPrice: 100 },
        { id: 'L2', receivedQuantity: 5, unitPrice: 40 },
      ],
      alreadyInvoicedByPoLineId: new Map([['L1', 4]]),
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    expect(lines).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 6, unitPrice: 100 },
      { purchaseOrderLineId: 'L2', quantity: 5, unitPrice: 40 },
    ]);
    expect(sumInvoiceLineAmounts(lines)).toBe(800);
  });

  it('seeds lines for a legacy draft whose invoice-line rows are missing', () => {
    const resolved = resolveLegacyInvoiceLines({
      existingLines: [],
      poLines: [
        { id: 'L1', receivedQuantity: 10, unitPrice: 100 },
        { id: 'L2', receivedQuantity: 5, unitPrice: 40 },
      ],
      alreadyInvoicedByPoLineId: new Map([['L1', 4]]),
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    expect(resolved).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 6, unitPrice: 100 },
      { purchaseOrderLineId: 'L2', quantity: 5, unitPrice: 40 },
    ]);
  });

  it('keeps existing invoice lines untouched for non-legacy drafts', () => {
    const resolved = resolveLegacyInvoiceLines({
      existingLines: [{ purchaseOrderLineId: 'L1', quantity: 2, unitPrice: 99 }],
      poLines: [{ id: 'L1', receivedQuantity: 10, unitPrice: 100 }],
      alreadyInvoicedByPoLineId: new Map(),
      currency: 'USD',
      baseCurrency: 'CNY',
      exchangeRate: 5,
    });
    expect(resolved).toEqual([{ purchaseOrderLineId: 'L1', quantity: 2, unitPrice: 99 }]);
  });

  it('returns no lines when a legacy draft has nothing left to bill', () => {
    const resolved = resolveLegacyInvoiceLines({
      existingLines: [],
      poLines: [{ id: 'L1', receivedQuantity: 10, unitPrice: 100 }],
      alreadyInvoicedByPoLineId: new Map([['L1', 10]]),
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    expect(resolved).toEqual([]);
  });
});

describe('assertApThreeWayMatch', () => {
  const poLines = [
    {
      purchaseOrderLineId: 'L1',
      receivedQuantity: 10,
      unitPriceDoc: 100,
    },
  ];

  it('passes within qty and price tolerances', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 10, unitPrice: 101 }],
        poLines,
        new Map(),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).not.toThrow();
  });

  it('blocks qty above received when qty tolerance is 0', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 10.01, unitPrice: 100 }],
        poLines,
        new Map(),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).toThrow(BadRequestException);
  });

  it('allows qty over-receive within qty tolerance', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 10.5, unitPrice: 100 }],
        poLines,
        new Map(),
        { qtyTolerancePct: 5, priceTolerancePct: 0 },
      ),
    ).not.toThrow();
  });

  it('blocks price variance above tolerance', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 1, unitPrice: 103 }],
        poLines,
        new Map(),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).toThrow(BadRequestException);
  });

  it('requires zero billed price when PO price is zero', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L0', quantity: 1, unitPrice: 1 }],
        [
          {
            purchaseOrderLineId: 'L0',
            receivedQuantity: 1,
            unitPriceDoc: 0,
          },
        ],
        new Map(),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L0', quantity: 1, unitPrice: 0 }],
        [
          {
            purchaseOrderLineId: 'L0',
            receivedQuantity: 1,
            unitPriceDoc: 0,
          },
        ],
        new Map(),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).not.toThrow();
  });

  it('counts already-invoiced qty toward the received cap', () => {
    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 4, unitPrice: 100 }],
        poLines,
        new Map([['L1', 7]]),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      assertApThreeWayMatch(
        [{ purchaseOrderLineId: 'L1', quantity: 3, unitPrice: 100 }],
        poLines,
        new Map([['L1', 7]]),
        { qtyTolerancePct: 0, priceTolerancePct: 2 },
      ),
    ).not.toThrow();
  });
});
