import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Approval step ANY/ALL (或签/会签) + multi-role snapshot + vote rows.
 */
export class ApprovalStepDecisionMode1734010000000
  implements MigrationInterface
{
  name = 'ApprovalStepDecisionMode1734010000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps"
      ADD COLUMN IF NOT EXISTS "approver_role_ids" varchar(2000) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps"
      ADD COLUMN IF NOT EXISTS "decision_mode" varchar(16) NOT NULL DEFAULT 'ANY'
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "required_role_ids" varchar(2000) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "decision_mode" varchar(16) NOT NULL DEFAULT 'ANY'
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "approval_decisions" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "request_id" varchar(36) NOT NULL,
        "user_id" varchar(36) NOT NULL,
        "role_id" varchar(36),
        "decided_at" TIMESTAMPTZ NOT NULL,
        "decision_note" varchar(500),
        CONSTRAINT "PK_approval_decisions" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_approval_decisions_request"
      ON "approval_decisions" ("tenant_id", "request_id")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_approval_decisions_user_role"
      ON "approval_decisions" ("tenant_id", "request_id", "user_id", "role_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "approval_decisions"`);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "decision_mode"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "required_role_ids"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps" DROP COLUMN IF EXISTS "decision_mode"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps" DROP COLUMN IF EXISTS "approver_role_ids"
    `);
  }
}
