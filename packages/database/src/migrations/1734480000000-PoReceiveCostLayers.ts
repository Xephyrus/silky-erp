import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persist PO receive cost layers so unreceive can roll back moving-average
 * unitCost (including landed freight/other share). Existing rows stay null
 * (legacy price-only fallback on unreceive).
 */
export class PoReceiveCostLayers1734480000000 implements MigrationInterface {
  name = 'PoReceiveCostLayers1734480000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_order_lines"
      ADD COLUMN IF NOT EXISTS "receive_cost_layers" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_order_lines"
      DROP COLUMN IF EXISTS "receive_cost_layers"
    `);
  }
}
