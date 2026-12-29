import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenant-wide holiday calendar used to exclude public holidays from shift
 * anomaly / payroll comparison.
 */
export class HrHolidays1734430000000 implements MigrationInterface {
  name = 'HrHolidays1734430000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "hr_holidays" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "holiday_date" varchar(10) NOT NULL,
        "name" varchar(120) NOT NULL,
        CONSTRAINT "PK_hr_holidays" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_hr_holidays_tenant_date"
      ON "hr_holidays" ("tenant_id", "holiday_date")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "hr_holidays"`);
  }
}
