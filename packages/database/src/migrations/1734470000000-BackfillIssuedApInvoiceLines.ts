import { randomUUID } from 'node:crypto';
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backfill `purchase_invoice_lines` for lineless issued-family AP bills
 * (ISSUED / PARTIALLY_PAID / PAID) left empty after `173438`. Anchors line
 * amounts to the header `total_amount` within PO remaining capacity; does not
 * rewrite headers or GL. Mirrors `reconstructIssuedApInvoiceLines` in the API.
 * SQLite relies on lazy ensure + synchronize instead of this migration.
 */

function round4(value: number): number {
  if (!Number.isFinite(value)) return value;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

function moneyProduct(a: number, b: number): number {
  return round4(Number(a) * Number(b));
}

function poUnitPriceToDoc(
  poUnitPriceBase: number,
  currency: string,
  baseCurrency: string,
  exchangeRate: number,
): number | null {
  const price = round4(Number(poUnitPriceBase));
  if (currency === baseCurrency) return price;
  const rate = Number(exchangeRate);
  if (!(rate > 0)) return null;
  return round4(price / rate);
}

type MatchLine = {
  purchaseOrderLineId: string;
  quantity: number;
  unitPrice: number;
  amount: number;
};

function reconstructIssuedApInvoiceLines(input: {
  poLines: Array<{ id: string; receivedQuantity: number; unitPrice: number }>;
  alreadyInvoicedByPoLineId: Map<string, number>;
  headerTotalAmount: number;
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
}): MatchLine[] {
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
    const unitPrice = poUnitPriceToDoc(
      Number(poLine.unitPrice),
      input.currency,
      input.baseCurrency,
      input.exchangeRate,
    );
    if (unitPrice == null) return [];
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
  if (header - totalValue > 1e-9) return [];

  const out: MatchLine[] = [];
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
  const sum = round4(out.reduce((s, line) => round4(s + line.amount), 0));
  if (Math.abs(sum - header) > 1e-9) return [];
  return out;
}

type InvoiceRow = {
  id: string;
  tenant_id: string;
  purchase_order_id: string;
  total_amount: string;
  currency: string;
  exchange_rate: string;
  number: string;
  created_at: Date;
};

export class BackfillIssuedApInvoiceLines1734470000000 implements MigrationInterface {
  name = 'BackfillIssuedApInvoiceLines1734470000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const invoices: InvoiceRow[] = await queryRunner.query(`
      SELECT
        pi."id",
        pi."tenant_id",
        pi."purchase_order_id",
        pi."total_amount",
        pi."currency",
        pi."exchange_rate",
        pi."number",
        pi."created_at"
      FROM "purchase_invoices" pi
      WHERE pi."deleted_at" IS NULL
        AND pi."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
        AND NOT EXISTS (
          SELECT 1
          FROM "purchase_invoice_lines" pil
          WHERE pil."purchase_invoice_id" = pi."id"
            AND pil."tenant_id" = pi."tenant_id"
            AND pil."deleted_at" IS NULL
        )
      ORDER BY pi."tenant_id" ASC, pi."purchase_order_id" ASC, pi."created_at" ASC, pi."number" ASC
    `);

    for (const invoice of invoices) {
      const tenantRows: Array<{ base_currency: string | null }> = await queryRunner.query(
        `SELECT "base_currency" FROM "tenants" WHERE "id" = $1`,
        [invoice.tenant_id],
      );
      const baseCurrency =
        String(tenantRows[0]?.base_currency ?? 'CNY')
          .trim()
          .toUpperCase() || 'CNY';
      const currency = String(invoice.currency ?? 'CNY').trim().toUpperCase() || 'CNY';
      const exchangeRate = Number(invoice.exchange_rate ?? 1);

      const poLines: Array<{
        id: string;
        received_quantity: string;
        unit_price: string;
      }> = await queryRunner.query(
        `
          SELECT "id", "received_quantity", "unit_price"
          FROM "purchase_order_lines"
          WHERE "tenant_id" = $1
            AND "purchase_order_id" = $2
            AND "deleted_at" IS NULL
          ORDER BY "created_at" ASC
        `,
        [invoice.tenant_id, invoice.purchase_order_id],
      );

      const consumedRows: Array<{
        purchase_order_line_id: string;
        qty: string;
      }> = await queryRunner.query(
        `
          SELECT pil."purchase_order_line_id", SUM(pil."quantity"::numeric)::text AS qty
          FROM "purchase_invoice_lines" pil
          INNER JOIN "purchase_invoices" pi
            ON pi."id" = pil."purchase_invoice_id"
           AND pi."tenant_id" = pil."tenant_id"
          WHERE pil."tenant_id" = $1
            AND pi."purchase_order_id" = $2
            AND pi."id" <> $3
            AND pi."deleted_at" IS NULL
            AND pil."deleted_at" IS NULL
            AND pi."status" IN ('PENDING_APPROVAL', 'ISSUED', 'PARTIALLY_PAID', 'PAID')
          GROUP BY pil."purchase_order_line_id"
        `,
        [invoice.tenant_id, invoice.purchase_order_id, invoice.id],
      );
      const alreadyInvoiced = new Map<string, number>();
      for (const row of consumedRows) {
        alreadyInvoiced.set(row.purchase_order_line_id, round4(Number(row.qty)));
      }

      const matchLines = reconstructIssuedApInvoiceLines({
        poLines: poLines.map((line) => ({
          id: line.id,
          receivedQuantity: Number(line.received_quantity),
          unitPrice: Number(line.unit_price),
        })),
        alreadyInvoicedByPoLineId: alreadyInvoiced,
        headerTotalAmount: Number(invoice.total_amount),
        currency,
        baseCurrency,
        exchangeRate,
      });
      if (matchLines.length === 0) continue;

      const now = new Date();
      for (const line of matchLines) {
        await queryRunner.query(
          `
            INSERT INTO "purchase_invoice_lines" (
              "id",
              "tenant_id",
              "created_at",
              "updated_at",
              "deleted_at",
              "purchase_invoice_id",
              "purchase_order_line_id",
              "quantity",
              "unit_price",
              "amount"
            ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9)
          `,
          [
            randomUUID(),
            invoice.tenant_id,
            now,
            now,
            invoice.id,
            line.purchaseOrderLineId,
            String(round4(line.quantity)),
            String(round4(line.unitPrice)),
            String(round4(line.amount)),
          ],
        );
      }
    }
  }

  public async down(): Promise<void> {
    // Historical line inserts are not reversed: deleting them would reopen the
    // display / consumed-qty gap this migration closed.
  }
}
