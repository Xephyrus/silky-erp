import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase-lite subcontract orders + PO link for processing-fee AP (no double inbound).
 */
export class SubcontractOrders1734260000000 implements MigrationInterface {
  name = 'SubcontractOrders1734260000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_orders"
      ADD COLUMN IF NOT EXISTS "subcontract_order_id" varchar(36)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "subcontract_orders" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "number" varchar(64) NOT NULL,
        "vendor_id" varchar(36) NOT NULL,
        "warehouse_id" varchar(36) NOT NULL,
        "item_id" varchar(36) NOT NULL,
        "bom_id" varchar(36) NOT NULL,
        "status" varchar(32) NOT NULL,
        "planned_quantity" decimal(18,4) NOT NULL,
        "completed_quantity" decimal(18,4) NOT NULL DEFAULT 0,
        "processing_unit_price" decimal(18,4) NOT NULL DEFAULT 0,
        "wip_amount" decimal(18,4) NOT NULL DEFAULT 0,
        "gl_event_seq" int NOT NULL DEFAULT 0,
        "purchase_order_id" varchar(36),
        "notes" varchar(200),
        "due_date" varchar(10),
        CONSTRAINT "PK_subcontract_orders" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_subcontract_orders_tenant_number"
      ON "subcontract_orders" ("tenant_id", "number")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_subcontract_orders_tenant_po"
      ON "subcontract_orders" ("tenant_id", "purchase_order_id")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "subcontract_order_lines" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "subcontract_order_id" varchar(36) NOT NULL,
        "component_item_id" varchar(36) NOT NULL,
        "required_quantity" decimal(18,4) NOT NULL,
        "issued_quantity" decimal(18,4) NOT NULL DEFAULT 0,
        CONSTRAINT "PK_subcontract_order_lines" PRIMARY KEY ("id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "subcontract_order_lines"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "subcontract_orders"`);
    await queryRunner.query(`
      ALTER TABLE "purchase_orders"
      DROP COLUMN IF EXISTS "subcontract_order_id"
    `);
  }
}
