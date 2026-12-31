import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Version payroll_run accrual GL source IDs so unpost → repost posts a fresh accrual.
 * Legacy rows keep 0; the initial posting also stays 0 and uses the bare payroll run id.
 */
export class PayrollAccrualEventSeq1734540000000 implements MigrationInterface {
  name = 'PayrollAccrualEventSeq1734540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "accrual_event_seq" integer NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      DROP COLUMN IF EXISTS "accrual_event_seq"
    `);
  }
}
