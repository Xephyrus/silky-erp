import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AP three-way match lite: purchase invoice lines + tenant qty/price tolerances.
 */
export class ApThreeWayMatch1734380000000 implements MigrationInterface {
  name = 'ApThreeWayMatch1734380000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
      ADD COLUMN IF NOT EXISTS "ap_match_qty_tolerance_pct" decimal(8,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "tenants"
      ADD COLUMN IF NOT EXISTS "ap_match_price_tolerance_pct" decimal(8,4) NOT NULL DEFAULT 2
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "purchase_invoice_lines" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "purchase_invoice_id" varchar(36) NOT NULL,
        "purchase_order_line_id" varchar(36) NOT NULL,
        "quantity" decimal(18,4) NOT NULL,
        "unit_price" decimal(18,4) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        CONSTRAINT "PK_purchase_invoice_lines" PRIMARY KEY ("id"),
        CONSTRAINT "FK_purchase_invoice_lines_invoice"
          FOREIGN KEY ("purchase_invoice_id") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pil_tenant_invoice_po_line"
      ON "purchase_invoice_lines" ("tenant_id", "purchase_invoice_id", "purchase_order_line_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pil_tenant_invoice"
      ON "purchase_invoice_lines" ("tenant_id", "purchase_invoice_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "purchase_invoice_lines"`);
    await queryRunner.query(`
      ALTER TABLE "tenants" DROP COLUMN IF EXISTS "ap_match_price_tolerance_pct"
    `);
    await queryRunner.query(`
      ALTER TABLE "tenants" DROP COLUMN IF EXISTS "ap_match_qty_tolerance_pct"
    `);
  }
}
