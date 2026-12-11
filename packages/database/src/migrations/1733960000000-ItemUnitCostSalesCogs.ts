import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Item unit cost for ship-time COGS; SO glEventSeq for ship/unship journals.
 */
export class ItemUnitCostSalesCogs1733960000000 implements MigrationInterface {
  name = 'ItemUnitCostSalesCogs1733960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items"
      ADD COLUMN IF NOT EXISTS "unit_cost" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_orders"
      ADD COLUMN IF NOT EXISTS "gl_event_seq" integer NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_orders" DROP COLUMN IF EXISTS "gl_event_seq"
    `);
    await queryRunner.query(`
      ALTER TABLE "items" DROP COLUMN IF EXISTS "unit_cost"
    `);
  }
}
