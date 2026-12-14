import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Work-center FG→FG changeover matrix (from/to item; `*` = any).
 */
export class ChangeoverMatrix1734240000000 implements MigrationInterface {
  name = 'ChangeoverMatrix1734240000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "work_center_changeover_rules" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "work_center_id" varchar(36) NOT NULL,
        "from_item_id" varchar(36) NOT NULL,
        "to_item_id" varchar(36) NOT NULL,
        "minutes" decimal(18,4) NOT NULL DEFAULT 0,
        CONSTRAINT "PK_work_center_changeover_rules" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_wc_changeover_rules_alive"
      ON "work_center_changeover_rules"
        ("tenant_id", "work_center_id", "from_item_id", "to_item_id")
      WHERE "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_wc_changeover_rules_tenant_wc"
      ON "work_center_changeover_rules" ("tenant_id", "work_center_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_wc_changeover_rules_tenant_wc"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_wc_changeover_rules_alive"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "work_center_changeover_rules"`,
    );
  }
}
