import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Leave policy accrual mode + carryover cap; balance carried-in + accrued month.
 */
export class LeaveAccrualCarryover1734030000000 implements MigrationInterface {
  name = 'LeaveAccrualCarryover1734030000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "leave_policies"
      ADD COLUMN IF NOT EXISTS "accrual_mode" varchar(16) NOT NULL DEFAULT 'FULL'
    `);
    await queryRunner.query(`
      ALTER TABLE "leave_policies"
      ADD COLUMN IF NOT EXISTS "carryover_max_days" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "leave_balances"
      ADD COLUMN IF NOT EXISTS "carried_in_days" numeric(18,4) NOT NULL DEFAULT 0
    `);
    // Existing FULL grants are already complete → default 12
    await queryRunner.query(`
      ALTER TABLE "leave_balances"
      ADD COLUMN IF NOT EXISTS "accrued_through_month" int NOT NULL DEFAULT 12
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "leave_balances" DROP COLUMN IF EXISTS "accrued_through_month"
    `);
    await queryRunner.query(`
      ALTER TABLE "leave_balances" DROP COLUMN IF EXISTS "carried_in_days"
    `);
    await queryRunner.query(`
      ALTER TABLE "leave_policies" DROP COLUMN IF EXISTS "carryover_max_days"
    `);
    await queryRunner.query(`
      ALTER TABLE "leave_policies" DROP COLUMN IF EXISTS "accrual_mode"
    `);
  }
}
