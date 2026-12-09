import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Payroll run bank payout: paid_at + payout_notes (status PAID is varchar).
 */
export class PayrollRunPayout1733740000000 implements MigrationInterface {
  name = 'PayrollRunPayout1733740000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "paid_at" TIMESTAMPTZ NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "payout_notes" varchar(500) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "payout_notes"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "paid_at"
    `);
  }
}
