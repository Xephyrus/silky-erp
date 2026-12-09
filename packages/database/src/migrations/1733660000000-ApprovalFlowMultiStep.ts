import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Multi-step approval flows + amount/role fields on approval_requests.
 */
export class ApprovalFlowMultiStep1733660000000 implements MigrationInterface {
  name = 'ApprovalFlowMultiStep1733660000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "approval_flows" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "document_type" varchar(32) NOT NULL,
        "name" varchar(120) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_approval_flows" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_approval_flows_tenant_type"
      ON "approval_flows" ("tenant_id", "document_type")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "approval_flow_steps" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "flow_id" varchar(36) NOT NULL,
        "step_order" int NOT NULL,
        "amount_min" numeric(18,4),
        "approver_role_id" varchar(36),
        CONSTRAINT "PK_approval_flow_steps" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_approval_flow_steps_flow_order"
      ON "approval_flow_steps" ("tenant_id", "flow_id", "step_order")
    `);

    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "flow_id" varchar(36)
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "step_order" int NOT NULL DEFAULT 1
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "step_count" int NOT NULL DEFAULT 1
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "document_amount" numeric(18,4)
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "approver_role_id" varchar(36)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "approver_role_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "document_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "step_count"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "step_order"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "flow_id"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "approval_flow_steps"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "approval_flows"`);
  }
}
