import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional per-step approver user matrix (alongside role ANY/ALL).
 */
export class ApprovalStepApproverUsers1734060000000
  implements MigrationInterface
{
  name = 'ApprovalStepApproverUsers1734060000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps"
      ADD COLUMN IF NOT EXISTS "approver_user_ids" varchar(2000) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_requests"
      ADD COLUMN IF NOT EXISTS "required_user_ids" varchar(2000) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "approval_requests" DROP COLUMN IF EXISTS "required_user_ids"
    `);
    await queryRunner.query(`
      ALTER TABLE "approval_flow_steps" DROP COLUMN IF EXISTS "approver_user_ids"
    `);
  }
}
