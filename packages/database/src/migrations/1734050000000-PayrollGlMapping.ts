import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenant payroll GL account mapping (expense / wages payable / social payable).
 */
export class PayrollGlMapping1734050000000 implements MigrationInterface {
  name = 'PayrollGlMapping1734050000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payroll_gl_mappings" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "expense_account_id" varchar(36) NOT NULL,
        "wages_payable_account_id" varchar(36) NOT NULL,
        "social_payable_account_id" varchar(36) NOT NULL,
        CONSTRAINT "PK_payroll_gl_mappings" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payroll_gl_mappings_tenant"
      ON "payroll_gl_mappings" ("tenant_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_payroll_gl_mappings_tenant"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "payroll_gl_mappings"`);
  }
}
