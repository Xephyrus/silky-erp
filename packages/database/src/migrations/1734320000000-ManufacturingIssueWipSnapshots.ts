import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Manufacturing kit-lock intent + material WIP cost snapshots.
 *
 * Existing rows default to false / 0 / no cost layers. A row with issued
 * quantity but no layers is treated as legacy and keeps the current-price
 * fallback only for that unsnapshotted remainder.
 */
export class ManufacturingIssueWipSnapshots1734320000000
  implements MigrationInterface
{
  name = 'ManufacturingIssueWipSnapshots1734320000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "kit_locked" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      ADD COLUMN IF NOT EXISTS "issued_wip_amount" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      ADD COLUMN IF NOT EXISTS "issued_wip_layers" text
    `);
    await queryRunner.query(`
      ALTER TABLE "subcontract_order_lines"
      ADD COLUMN IF NOT EXISTS "issued_wip_amount" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "subcontract_order_lines"
      ADD COLUMN IF NOT EXISTS "issued_wip_layers" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "subcontract_order_lines"
      DROP COLUMN IF EXISTS "issued_wip_layers"
    `);
    await queryRunner.query(`
      ALTER TABLE "subcontract_order_lines"
      DROP COLUMN IF EXISTS "issued_wip_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      DROP COLUMN IF EXISTS "issued_wip_layers"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      DROP COLUMN IF EXISTS "issued_wip_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "kit_locked"
    `);
  }
}
