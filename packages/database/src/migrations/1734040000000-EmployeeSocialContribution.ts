import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Employee SI/HF rates + contribution base; payroll line withholdings / net pay.
 */
export class EmployeeSocialContribution1734040000000
  implements MigrationInterface
{
  name = 'EmployeeSocialContribution1734040000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "contribution_base" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "si_employee_rate" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "si_employer_rate" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "hf_employee_rate" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "hf_employer_rate" numeric(18,4) NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "employee_si" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "employer_si" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "employee_hf" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "employer_hf" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "net_pay" numeric(18,4) NOT NULL DEFAULT 0
    `);
    // Backfill net_pay for existing rows (no SI/HF → net = gross).
    await queryRunner.query(`
      UPDATE "payroll_lines"
      SET "net_pay" = "gross_pay"
      WHERE "net_pay" = 0 AND "gross_pay" <> 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "net_pay"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "employer_hf"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "employee_hf"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "employer_si"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "employee_si"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "hf_employer_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "hf_employee_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "si_employer_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "si_employee_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "contribution_base"
    `);
  }
}
