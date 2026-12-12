import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Snapshot COGS on the sales-order line so unship reverses the original cost,
 * not the item's current (possibly revalued) unit cost.
 */
export class SalesOrderLineCogsAmount1734150000000
  implements MigrationInterface
{
  name = 'SalesOrderLineCogsAmount1734150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_order_lines"
      ADD COLUMN IF NOT EXISTS "cogs_amount" numeric(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_order_lines" DROP COLUMN IF EXISTS "cogs_amount"
    `);
  }
}
