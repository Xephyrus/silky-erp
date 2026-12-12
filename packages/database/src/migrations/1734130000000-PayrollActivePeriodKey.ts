import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The payroll entity has carried active_period_key since the soft-unique
 * period guard was introduced, but no incremental migration added it. Existing
 * databases upgraded with migration:run would otherwise fail every payroll
 * query that selects this column.
 */
export class PayrollActivePeriodKey1734130000000
  implements MigrationInterface
{
  name = 'PayrollActivePeriodKey1734130000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payroll_runs"
      ADD COLUMN IF NOT EXISTS "active_period_key" varchar(16) NULL
    `);
    await queryRunner.query(`
      WITH ranked AS (
        SELECT "id",
               row_number() OVER (
                 PARTITION BY "tenant_id", "year", "month"
                 ORDER BY "created_at" DESC, "id" DESC
               ) AS rn
        FROM "payroll_runs"
        WHERE "status" <> 'CANCELLED'
      )
      UPDATE "payroll_runs" p
      SET "active_period_key" = p."year"::text || '-' || lpad(p."month"::text, 2, '0')
      FROM ranked r
      WHERE p."id" = r."id" AND r.rn = 1
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payroll_runs_tenant_active_period"
      ON "payroll_runs" ("tenant_id", "active_period_key")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_payroll_runs_tenant_active_period"
    `);
    await queryRunner.query(`
      ALTER TABLE "payroll_runs" DROP COLUMN IF EXISTS "active_period_key"
    `);
  }
}
