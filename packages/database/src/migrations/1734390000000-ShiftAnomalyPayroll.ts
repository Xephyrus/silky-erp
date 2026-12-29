import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Shift anomalies → payroll: per-shift deduct flag + payroll line anomaly columns.
 * Existing shifts are migrated with the deduction disabled so incomplete
 * punch history cannot silently reduce already-configured payroll. The
 * service/UI still default newly created shifts to enabled.
 */
export class ShiftAnomalyPayroll1734390000000 implements MigrationInterface {
  name = 'ShiftAnomalyPayroll1734390000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_shifts"
      ADD COLUMN IF NOT EXISTS "payroll_deduct_anomalies" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "shift_anomaly_minutes" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines"
      ADD COLUMN IF NOT EXISTS "shift_anomaly_deduction" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "shift_anomaly_deduction"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_lines" DROP COLUMN IF EXISTS "shift_anomaly_minutes"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_shifts" DROP COLUMN IF EXISTS "payroll_deduct_anomalies"
    `);
  }
}
