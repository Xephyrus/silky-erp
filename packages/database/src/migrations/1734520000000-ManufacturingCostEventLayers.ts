import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-event WIP release cost layers for exact LIFO reversal of WO
 * complete/scrap and subcontract receive. Aggregated amounts from 173450/
 * 173451 remain for reporting; legacy rows keep null layers (not reversible).
 * Explicit zero-cost events are stored as layers with quantity > 0.
 */
export class ManufacturingCostEventLayers1734520000000 implements MigrationInterface {
  name = 'ManufacturingCostEventLayers1734520000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "completed_cost_layers" text
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "scraped_cost_layers" text
    `);
    await queryRunner.query(`
      ALTER TABLE "subcontract_orders"
      ADD COLUMN IF NOT EXISTS "completed_cost_layers" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "subcontract_orders"
      DROP COLUMN IF EXISTS "completed_cost_layers"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "scraped_cost_layers"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "completed_cost_layers"
    `);
  }
}
