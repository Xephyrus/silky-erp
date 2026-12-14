import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-day employee shift roster overrides (complex roster lite).
 */
export class ShiftRoster1734220000000 implements MigrationInterface {
  name = 'ShiftRoster1734220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shift_roster_entries" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "employee_id" varchar(36) NOT NULL,
        "work_date" varchar(10) NOT NULL,
        "shift_id" varchar(36),
        CONSTRAINT "PK_shift_roster_entries" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shift_roster_tenant_emp_date"
      ON "shift_roster_entries" ("tenant_id", "employee_id", "work_date")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_shift_roster_tenant_date"
      ON "shift_roster_entries" ("tenant_id", "work_date")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shift_roster_tenant_date"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shift_roster_tenant_emp_date"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "shift_roster_entries"`);
  }
}
