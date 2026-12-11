import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional WO↔SO pegging for MRP demand dedupe.
 */
export class WorkOrderSalesPeg1733920000000 implements MigrationInterface {
  name = 'WorkOrderSalesPeg1733920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "sales_order_id" varchar(36) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "sales_order_line_id" varchar(36) NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_work_orders_tenant_so_line"
      ON "work_orders" ("tenant_id", "sales_order_line_id")
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "work_orders"
          ADD CONSTRAINT "FK_work_orders_sales_order"
          FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id")
          ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "work_orders"
          ADD CONSTRAINT "FK_work_orders_sales_order_line"
          FOREIGN KEY ("sales_order_line_id") REFERENCES "sales_order_lines"("id")
          ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP CONSTRAINT IF EXISTS "FK_work_orders_sales_order_line"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP CONSTRAINT IF EXISTS "FK_work_orders_sales_order"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_work_orders_tenant_so_line"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP COLUMN IF EXISTS "sales_order_line_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP COLUMN IF EXISTS "sales_order_id"
    `);
  }
}
