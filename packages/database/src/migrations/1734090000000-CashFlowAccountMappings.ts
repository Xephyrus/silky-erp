import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenant cash-flow classification master (GL account → section / WC role).
 */
export class CashFlowAccountMappings1734090000000
  implements MigrationInterface
{
  name = 'CashFlowAccountMappings1734090000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cash_flow_account_mappings" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "account_id" varchar(36) NOT NULL,
        "section" varchar(32) NOT NULL,
        "wc_role" varchar(16) NOT NULL DEFAULT 'none',
        "is_system" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_cash_flow_account_mappings" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cash_flow_account_mappings_tenant_account"
      ON "cash_flow_account_mappings" ("tenant_id", "account_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_cash_flow_account_mappings_tenant_account"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "cash_flow_account_mappings"`,
    );
  }
}
