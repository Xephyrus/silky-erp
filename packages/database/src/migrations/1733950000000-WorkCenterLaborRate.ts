import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Standard labor rate on work centers; snapshotted onto WO operations for WIP labor GL.
 */
export class WorkCenterLaborRate1733950000000 implements MigrationInterface {
  name = 'WorkCenterLaborRate1733950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_centers"
      ADD COLUMN IF NOT EXISTS "labor_rate_per_hour" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "labor_rate_per_hour" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_operations" DROP COLUMN IF EXISTS "labor_rate_per_hour"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_centers" DROP COLUMN IF EXISTS "labor_rate_per_hour"
    `);
  }
}
