import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Capacity schedule calendar: PENDING WO ops may carry a planned scheduled_date.
 */
export class WorkOrderOpScheduledDate1733990000000
  implements MigrationInterface
{
  name = 'WorkOrderOpScheduledDate1733990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "scheduled_date" varchar(10) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_operations" DROP COLUMN IF EXISTS "scheduled_date"
    `);
  }
}
