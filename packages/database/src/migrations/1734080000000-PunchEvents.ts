import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Raw punch-clock events for generic attendance import (device stub).
 */
export class PunchEvents1734080000000 implements MigrationInterface {
  name = 'PunchEvents1734080000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "punch_events" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "employee_id" varchar(36) NOT NULL,
        "punched_at" TIMESTAMPTZ NOT NULL,
        "work_date" varchar(10) NOT NULL,
        "source" varchar(32) NOT NULL DEFAULT 'IMPORT',
        "external_key" varchar(120),
        CONSTRAINT "PK_punch_events" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_punch_events_tenant_external"
      ON "punch_events" ("tenant_id", "external_key")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_punch_events_tenant_emp_date"
      ON "punch_events" ("tenant_id", "employee_id", "work_date")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_punch_events_tenant_emp_date"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_punch_events_tenant_external"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "punch_events"`);
  }
}
