import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Preserve legacy single-role approvers after introducing role/user matrices.
 * Existing PENDING requests and flow steps only carried `approver_role_id`;
 * without backfilling the new JSON columns they become unrestricted.
 */
export class ApprovalLegacyRoleBackfill1734120000000
  implements MigrationInterface
{
  name = 'ApprovalLegacyRoleBackfill1734120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "approval_requests"
      SET "required_role_ids" = json_build_array("approver_role_id")::text
      WHERE "required_role_ids" IS NULL
        AND "approver_role_id" IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE "approval_flow_steps"
      SET "approver_role_ids" = json_build_array("approver_role_id")::text
      WHERE "approver_role_ids" IS NULL
        AND "approver_role_id" IS NOT NULL
    `);
  }

  public async down(): Promise<void> {
    // Data backfill is intentionally not reversed: clearing it would silently
    // remove approval restrictions again.
  }
}
