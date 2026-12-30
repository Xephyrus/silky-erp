import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Snapshot cumulative FG release amount on WO/SCO so uncomplete/unreceive can
 * reverse WIP proportionally. Existing rows stay 0 (legacy — reverse blocked).
 */
export class ManufacturingCompletedCostAmount1734500000000 implements MigrationInterface {
  name = 'ManufacturingCompletedCostAmount1734500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "completed_cost_amount" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "subcontract_orders"
      ADD COLUMN IF NOT EXISTS "completed_cost_amount" numeric(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "subcontract_orders"
      DROP COLUMN IF EXISTS "completed_cost_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "completed_cost_amount"
    `);
  }
}
