import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial payroll payout: cumulative paid_amount, optional bank_account_id,
 * payout_event_seq for unique GL sourceIds.
 */
export class PayrollPartialPayout1734000000000 implements MigrationInterface {
  name = 'PayrollPartialPayout1734000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "paid_amount" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "bank_account_id" varchar(36) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "payout_event_seq" int NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "payout_event_seq"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "bank_account_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "paid_amount"
    `);
  }
}
