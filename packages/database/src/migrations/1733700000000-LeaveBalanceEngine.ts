import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Leave accrual lite: tenant policies, employee overrides, yearly balances.
 */
export class LeaveBalanceEngine1733700000000 implements MigrationInterface {
  name = 'LeaveBalanceEngine1733700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "leave_policies" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "leave_type" varchar(32) NOT NULL,
        "annual_days" numeric(18,4) NOT NULL,
        CONSTRAINT "PK_leave_policies" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_leave_policies_tenant_type"
      ON "leave_policies" ("tenant_id", "leave_type")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "leave_entitlements" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "employee_id" varchar(36) NOT NULL,
        "leave_type" varchar(32) NOT NULL,
        "annual_days" numeric(18,4) NOT NULL,
        CONSTRAINT "PK_leave_entitlements" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_leave_entitlements_tenant_emp_type"
      ON "leave_entitlements" ("tenant_id", "employee_id", "leave_type")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "leave_balances" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "employee_id" varchar(36) NOT NULL,
        "leave_type" varchar(32) NOT NULL,
        "year" int NOT NULL,
        "granted_days" numeric(18,4) NOT NULL,
        "used_days" numeric(18,4) NOT NULL DEFAULT 0,
        CONSTRAINT "PK_leave_balances" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_leave_balances_tenant_emp_type_year"
      ON "leave_balances" ("tenant_id", "employee_id", "leave_type", "year")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_leave_balances_tenant_emp_type_year"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "leave_balances"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_leave_entitlements_tenant_emp_type"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "leave_entitlements"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_leave_policies_tenant_type"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "leave_policies"`);
  }
}
