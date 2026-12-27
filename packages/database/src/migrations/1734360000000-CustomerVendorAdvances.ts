import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Customer advances (2203) / vendor advances (1123) + application rows.
 */
export class CustomerVendorAdvances1734360000000 implements MigrationInterface {
  name = 'CustomerVendorAdvances1734360000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_advances" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "number" varchar(64) NOT NULL,
        "customer_id" varchar(36) NOT NULL,
        "sales_order_id" varchar(36),
        "status" varchar(32) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_amount" decimal(18,4) NOT NULL DEFAULT 0,
        "currency" varchar(3) NOT NULL DEFAULT 'CNY',
        "exchange_rate" decimal(18,8) NOT NULL DEFAULT 1,
        "bank_account_id" varchar(36),
        "notes" varchar(500),
        "posted_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_customer_advances" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_customer_advances_tenant_number"
      ON "customer_advances" ("tenant_id", "number")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_advance_applications" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "advance_id" varchar(36) NOT NULL,
        "sales_invoice_id" varchar(36) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_customer_advance_applications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_customer_advance_applications_advance"
          FOREIGN KEY ("advance_id") REFERENCES "customer_advances"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vendor_advances" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "number" varchar(64) NOT NULL,
        "vendor_id" varchar(36) NOT NULL,
        "purchase_order_id" varchar(36),
        "status" varchar(32) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_amount" decimal(18,4) NOT NULL DEFAULT 0,
        "currency" varchar(3) NOT NULL DEFAULT 'CNY',
        "exchange_rate" decimal(18,8) NOT NULL DEFAULT 1,
        "bank_account_id" varchar(36),
        "notes" varchar(500),
        "posted_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_vendor_advances" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_vendor_advances_tenant_number"
      ON "vendor_advances" ("tenant_id", "number")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vendor_advance_applications" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "advance_id" varchar(36) NOT NULL,
        "purchase_invoice_id" varchar(36) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_vendor_advance_applications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_vendor_advance_applications_advance"
          FOREIGN KEY ("advance_id") REFERENCES "vendor_advances"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "vendor_advance_applications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "vendor_advances"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "customer_advance_applications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "customer_advances"`);
  }
}
