import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Work-shift master + employee default_shift_id.
 */
export class WorkShifts1734120000000 implements MigrationInterface {
  name = 'WorkShifts1734120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "work_shifts" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "code" varchar(64) NOT NULL,
        "name" varchar(200) NOT NULL,
        "start_time" varchar(5) NOT NULL,
        "end_time" varchar(5) NOT NULL,
        "break_minutes" integer NOT NULL DEFAULT 0,
        "late_grace_minutes" integer NOT NULL DEFAULT 0,
        "early_leave_grace_minutes" integer NOT NULL DEFAULT 0,
        "work_weekdays" integer NOT NULL DEFAULT 31,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_work_shifts" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_work_shifts_tenant_code"
      ON "work_shifts" ("tenant_id", "code")
    `);
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "default_shift_id" varchar(36)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "default_shift_id"
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_work_shifts_tenant_code"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "work_shifts"`);
  }
}
