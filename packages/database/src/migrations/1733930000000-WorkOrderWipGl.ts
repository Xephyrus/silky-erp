import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * WIP GL lite: track capitalized issue balance and journal event sequence.
 */
export class WorkOrderWipGl1733930000000 implements MigrationInterface {
  name = 'WorkOrderWipGl1733930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "wip_amount" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "gl_event_seq" integer NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP COLUMN IF EXISTS "gl_event_seq"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders" DROP COLUMN IF EXISTS "wip_amount"
    `);
  }
}
