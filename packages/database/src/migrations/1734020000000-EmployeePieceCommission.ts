import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Piece-rate + production commission on employees and payroll lines.
 */
export class EmployeePieceCommission1734020000000
  implements MigrationInterface
{
  name = 'EmployeePieceCommission1734020000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "piece_rate" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "commission_rate" numeric(18,4) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "piece_quantity" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "piece_pay" numeric(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "commission_pay" numeric(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "commission_pay"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "piece_pay"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "piece_quantity"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "commission_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "piece_rate"
    `);
  }
}
