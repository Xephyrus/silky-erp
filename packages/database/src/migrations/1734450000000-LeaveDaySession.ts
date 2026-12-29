import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Half-day leave morning/afternoon session on leave_requests.
 * Existing rows backfill to FULL (legacy proportional half-day behavior).
 */
export class LeaveDaySession1734450000000 implements MigrationInterface {
  name = 'LeaveDaySession1734450000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "leave_requests"
      ADD COLUMN IF NOT EXISTS "day_session" varchar(8) NOT NULL DEFAULT 'FULL'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "leave_requests"
      DROP COLUMN IF EXISTS "day_session"
    `);
  }
}
