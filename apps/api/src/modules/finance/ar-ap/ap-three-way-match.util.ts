import { BadRequestException } from '@nestjs/common';
import { moneyProduct, round4 } from '../gl/gl-math.util.js';

export type ApMatchPoLine = {
  purchaseOrderLineId: string;
  receivedQuantity: number;
  /** PO unit price already converted into invoice document currency. */
  unitPriceDoc: number;
};

export type ApMatchInvoiceLine = {
  purchaseOrderLineId: string;
  quantity: number;
  unitPrice: number;
  /**
   * Optional persisted amount override (historical issued backfill anchors
   * Σ(amount) to the header total; may differ from qty×unitPrice by ≤1e-4).
   */
  amount?: number;
};

export type ApThreeWayMatchOptions = {
  qtyTolerancePct: number;
  priceTolerancePct: number;
};

function requireNonNegativePct(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new BadRequestException({
      message: 'purchase.invoice.toleranceInvalid',
      args: { field },
    });
  }
  return round4(value);
}

/** Convert PO base-currency unit price into invoice document currency. */
export function poUnitPriceToDoc(
  poUnitPriceBase: number,
  currency: string,
  baseCurrency: string,
  exchangeRate: number,
): number {
  const price = round4(Number(poUnitPriceBase));
  if (currency === baseCurrency) return price;
  const rate = Number(exchangeRate);
  if (!(rate > 0)) {
    throw new BadRequestException('finance.fx.invalidRate');
  }
  return round4(price / rate);
}

export function seedApInvoiceLinesFromPo(input: {
  poLines: Array<{
    id: string;
    receivedQuantity: number;
    unitPrice: number;
  }>;
  alreadyInvoicedByPoLineId: Map<string, number>;
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
}): ApMatchInvoiceLine[] {
  const out: ApMatchInvoiceLine[] = [];
  for (const poLine of input.poLines) {
    const received = round4(Number(poLine.receivedQuantity));
    const already = round4(input.alreadyInvoicedByPoLineId.get(poLine.id) ?? 0);
    const remaining = round4(Math.max(0, received - already));
    if (remaining < 1e-9) continue;
    const unitPrice = poUnitPriceToDoc(
      Number(poLine.unitPrice),
      input.currency,
      input.baseCurrency,
      input.exchangeRate,
    );
    out.push({
      purchaseOrderLineId: poLine.id,
      quantity: remaining,
      unitPrice,
    });
  }
  return out;
}

/**
 * Resolve billed lines for a draft that may predate the invoice-line table.
 * Existing rows always win; only a legacy invoice with zero rows is lazily
 * seeded from the PO's still-uninvoiced received quantity.
 */
export function resolveLegacyInvoiceLines(input: {
  existingLines: ApMatchInvoiceLine[];
  poLines: Array<{
    id: string;
    receivedQuantity: number;
    unitPrice: number;
  }>;
  alreadyInvoicedByPoLineId: Map<string, number>;
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
}): ApMatchInvoiceLine[] {
  if (input.existingLines.length > 0) return input.existingLines;
  return seedApInvoiceLinesFromPo({
    poLines: input.poLines,
    alreadyInvoicedByPoLineId: input.alreadyInvoicedByPoLineId,
    currency: input.currency,
    baseCurrency: input.baseCurrency,
    exchangeRate: input.exchangeRate,
  });
}

/**
 * Hard-block three-way match: billed qty vs received (+ qty tol) and unit price
 * vs PO (+ price tol). Already-invoiced qty excludes the current invoice.
 */
export function assertApThreeWayMatch(
  invoiceLines: ApMatchInvoiceLine[],
  poLines: ApMatchPoLine[],
  alreadyInvoicedByPoLineId: Map<string, number>,
  options: ApThreeWayMatchOptions,
): void {
  const qtyTol = requireNonNegativePct(options.qtyTolerancePct, 'apMatchQtyTolerancePct');
  const priceTol = requireNonNegativePct(options.priceTolerancePct, 'apMatchPriceTolerancePct');

  if (!Array.isArray(invoiceLines) || invoiceLines.length === 0) {
    throw new BadRequestException('purchase.invoice.linesRequired');
  }

  const poById = new Map(poLines.map((row) => [row.purchaseOrderLineId, row]));
  const seen = new Set<string>();

  for (const line of invoiceLines) {
    const poLineId = String(line.purchaseOrderLineId ?? '').trim();
    if (!poLineId) {
      throw new BadRequestException('purchase.invoice.linePoLineRequired');
    }
    if (seen.has(poLineId)) {
      throw new BadRequestException('purchase.invoice.duplicatePoLine');
    }
    seen.add(poLineId);

    const poLine = poById.get(poLineId);
    if (!poLine) {
      throw new BadRequestException('purchase.invoice.poLineNotOnOrder');
    }

    const qty = round4(Number(line.quantity));
    const unitPrice = round4(Number(line.unitPrice));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('purchase.invoice.lineQtyMustBePositive');
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new BadRequestException('purchase.invoice.lineUnitPriceInvalid');
    }

    const already = round4(alreadyInvoicedByPoLineId.get(poLineId) ?? 0);
    const received = round4(Number(poLine.receivedQuantity));
    const maxBillable = round4(received * (1 + qtyTol / 100));
    if (already + qty - maxBillable > 1e-9) {
      throw new BadRequestException({
        message: 'purchase.invoice.matchQtyExceeded',
        args: {
          billed: qty,
          already,
          received,
          max: maxBillable,
        },
      });
    }

    const poPrice = round4(Number(poLine.unitPriceDoc));
    if (Math.abs(poPrice) < 1e-9) {
      if (Math.abs(unitPrice) > 1e-9) {
        throw new BadRequestException({
          message: 'purchase.invoice.matchPriceExceeded',
          args: { billed: unitPrice, po: poPrice, tolerance: priceTol },
        });
      }
    } else {
      const variancePct = round4((Math.abs(unitPrice - poPrice) / Math.abs(poPrice)) * 100);
      if (variancePct - priceTol > 1e-9) {
        throw new BadRequestException({
          message: 'purchase.invoice.matchPriceExceeded',
          args: { billed: unitPrice, po: poPrice, tolerance: priceTol },
        });
      }
    }
  }
}

export function sumInvoiceLineAmounts(lines: ApMatchInvoiceLine[]): number {
  return round4(
    lines.reduce((sum, line) => {
      const amount =
        line.amount != null && Number.isFinite(Number(line.amount))
          ? round4(Number(line.amount))
          : moneyProduct(Number(line.quantity), Number(line.unitPrice));
      return round4(sum + amount);
    }, 0),
  );
}

/**
 * Rebuild issued-family purchase invoice lines anchored to the header
 * `totalAmount` (document currency). Allocates within PO remaining capacity
 * (received − already invoiced) by remaining line-value share; last line
 * absorbs the residual so Σ(amount) = header. Returns [] when allocation is
 * impossible (no capacity, zero-value pool, or header above remaining value).
 * Does not run three-way match.
 */
export function reconstructIssuedApInvoiceLines(input: {
  poLines: Array<{
    id: string;
    receivedQuantity: number;
    unitPrice: number;
  }>;
  alreadyInvoicedByPoLineId: Map<string, number>;
  headerTotalAmount: number;
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
}): ApMatchInvoiceLine[] {
  const header = round4(Number(input.headerTotalAmount));
  if (!(header > 0)) return [];

  type Candidate = {
    purchaseOrderLineId: string;
    remaining: number;
    unitPrice: number;
    value: number;
  };
  const candidates: Candidate[] = [];
  for (const poLine of input.poLines) {
    const received = round4(Number(poLine.receivedQuantity));
    const already = round4(input.alreadyInvoicedByPoLineId.get(poLine.id) ?? 0);
    const remaining = round4(Math.max(0, received - already));
    if (remaining < 1e-9) continue;
    let unitPrice: number;
    try {
      unitPrice = poUnitPriceToDoc(
        Number(poLine.unitPrice),
        input.currency,
        input.baseCurrency,
        input.exchangeRate,
      );
    } catch {
      return [];
    }
    candidates.push({
      purchaseOrderLineId: poLine.id,
      remaining,
      unitPrice,
      value: moneyProduct(remaining, unitPrice),
    });
  }
  if (candidates.length === 0) return [];

  const totalValue = round4(candidates.reduce((sum, row) => round4(sum + row.value), 0));
  if (totalValue < 1e-9) return [];
  // Header must fit inside remaining PO value capacity.
  if (header - totalValue > 1e-9) return [];

  const out: ApMatchInvoiceLine[] = [];
  let allocated = 0;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]!;
    const isLast = i === candidates.length - 1;
    const targetAmount = isLast
      ? round4(header - allocated)
      : round4(header * (cand.value / totalValue));

    if (cand.unitPrice < 1e-9) {
      if (Math.abs(targetAmount) > 1e-9) return [];
      continue;
    }

    const qty = round4(targetAmount / cand.unitPrice);
    if (qty > cand.remaining + 1e-9) return [];
    if (qty < 1e-9) {
      if (Math.abs(targetAmount) > 1e-9) return [];
      continue;
    }

    out.push({
      purchaseOrderLineId: cand.purchaseOrderLineId,
      quantity: qty,
      unitPrice: cand.unitPrice,
      amount: targetAmount,
    });
    allocated = round4(allocated + targetAmount);
  }

  if (out.length === 0) return [];
  if (Math.abs(sumInvoiceLineAmounts(out) - header) > 1e-9) return [];
  return out;
}
