import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daily capacity minutes on work centers for Phase-lite load reporting.
 */
export class WorkCenterCapacityMinutes1733970000000
  implements MigrationInterface
{
  name = 'WorkCenterCapacityMinutes1733970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_centers"
      ADD COLUMN IF NOT EXISTS "capacity_minutes_per_day" decimal(18,4) NOT NULL DEFAULT 480
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_centers" DROP COLUMN IF EXISTS "capacity_minutes_per_day"
    `);
  }
}
