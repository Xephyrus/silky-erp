import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Actual minutes + employee on WO op report for WIP labor and payroll production hours.
 */
export class WorkOrderOpActualLabor1733980000000 implements MigrationInterface {
  name = 'WorkOrderOpActualLabor1733980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "actual_minutes" decimal(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "employee_id" varchar(36) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "completed_at" varchar(10) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "production_hours" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "production_pay" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "production_pay"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "production_hours"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations" DROP COLUMN IF EXISTS "completed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations" DROP COLUMN IF EXISTS "employee_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations" DROP COLUMN IF EXISTS "actual_minutes"
    `);
  }
}
