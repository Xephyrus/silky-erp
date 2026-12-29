import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Effective-dated work-shift penalty rules. Existing rows stay NULL and the
 * service lazily treats current fields as the 1970-01-01 baseline version.
 */
export class ShiftRuleHistory1734440000000 implements MigrationInterface {
  name = 'ShiftRuleHistory1734440000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_shifts"
      ADD COLUMN IF NOT EXISTS "penalty_rule_history_json" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_shifts"
      DROP COLUMN IF EXISTS "penalty_rule_history_json"
    `);
  }
}
