import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertApThreeWayMatch,
  poUnitPriceToDoc,
  reconstructIssuedApInvoiceLines,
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

describe('reconstructIssuedApInvoiceLines', () => {
  it('rebuilds a single-line issued bill anchored to the header total', () => {
    const lines = reconstructIssuedApInvoiceLines({
      poLines: [{ id: 'L1', receivedQuantity: 10, unitPrice: 100 }],
      alreadyInvoicedByPoLineId: new Map(),
      headerTotalAmount: 1000,
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    expect(lines).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 10, unitPrice: 100, amount: 1000 },
    ]);
    expect(sumInvoiceLineAmounts(lines)).toBe(1000);
  });

  it('allocates multi-line amounts by remaining value share and anchors the last line', () => {
    const lines = reconstructIssuedApInvoiceLines({
      poLines: [
        { id: 'L1', receivedQuantity: 10, unitPrice: 100 },
        { id: 'L2', receivedQuantity: 5, unitPrice: 40 },
      ],
      alreadyInvoicedByPoLineId: new Map(),
      headerTotalAmount: 1200,
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    // L1 value 1000, L2 value 200 → 5:1 of 1200 → 1000 + 200
    expect(lines).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 10, unitPrice: 100, amount: 1000 },
      { purchaseOrderLineId: 'L2', quantity: 5, unitPrice: 40, amount: 200 },
    ]);
    expect(sumInvoiceLineAmounts(lines)).toBe(1200);
  });

  it('respects already-invoiced qty on other bills when sizing capacity', () => {
    const lines = reconstructIssuedApInvoiceLines({
      poLines: [
        { id: 'L1', receivedQuantity: 10, unitPrice: 100 },
        { id: 'L2', receivedQuantity: 5, unitPrice: 40 },
      ],
      alreadyInvoicedByPoLineId: new Map([['L1', 4]]),
      headerTotalAmount: 800,
      currency: 'CNY',
      baseCurrency: 'CNY',
      exchangeRate: 1,
    });
    // Remaining: L1 6×100=600, L2 5×40=200 → header 800
    expect(lines).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 6, unitPrice: 100, amount: 600 },
      { purchaseOrderLineId: 'L2', quantity: 5, unitPrice: 40, amount: 200 },
    ]);
    expect(sumInvoiceLineAmounts(lines)).toBe(800);
  });

  it('returns [] when header exceeds remaining PO value capacity', () => {
    expect(
      reconstructIssuedApInvoiceLines({
        poLines: [{ id: 'L1', receivedQuantity: 2, unitPrice: 100 }],
        alreadyInvoicedByPoLineId: new Map(),
        headerTotalAmount: 500,
        currency: 'CNY',
        baseCurrency: 'CNY',
        exchangeRate: 1,
      }),
    ).toEqual([]);
  });

  it('returns [] when nothing remains to allocate', () => {
    expect(
      reconstructIssuedApInvoiceLines({
        poLines: [{ id: 'L1', receivedQuantity: 10, unitPrice: 100 }],
        alreadyInvoicedByPoLineId: new Map([['L1', 10]]),
        headerTotalAmount: 100,
        currency: 'CNY',
        baseCurrency: 'CNY',
        exchangeRate: 1,
      }),
    ).toEqual([]);
  });

  it('converts PO unit prices into document currency before allocating', () => {
    const lines = reconstructIssuedApInvoiceLines({
      poLines: [{ id: 'L1', receivedQuantity: 10, unitPrice: 100 }],
      alreadyInvoicedByPoLineId: new Map(),
      headerTotalAmount: 200,
      currency: 'USD',
      baseCurrency: 'CNY',
      exchangeRate: 5,
    });
    expect(lines).toEqual([
      { purchaseOrderLineId: 'L1', quantity: 10, unitPrice: 20, amount: 200 },
    ]);
  });
});
