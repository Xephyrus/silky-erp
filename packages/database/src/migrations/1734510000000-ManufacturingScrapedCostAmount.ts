import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Snapshot cumulative scrap WIP write-off on WO so unscrap can restore WIP
 * proportionally. Existing rows stay 0 (legacy — reverse blocked).
 */
export class ManufacturingScrapedCostAmount1734510000000 implements MigrationInterface {
  name = 'ManufacturingScrapedCostAmount1734510000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "scraped_cost_amount" numeric(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "scraped_cost_amount"
    `);
  }
}
