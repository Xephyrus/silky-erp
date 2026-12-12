import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Request-level idempotency keys for work-order issue/complete retries. */
export class WorkOrderActionRequests1734180000000
  implements MigrationInterface
{
  name = 'WorkOrderActionRequests1734180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "work_order_action_requests" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "work_order_id" varchar(36) NOT NULL,
        "action" varchar(16) NOT NULL,
        "request_key" varchar(120) NOT NULL,
        CONSTRAINT "PK_work_order_action_requests" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_work_order_action_requests_key"
      ON "work_order_action_requests"
      ("tenant_id", "work_order_id", "action", "request_key")
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_work_order_action_requests_order'
        ) THEN
          ALTER TABLE "work_order_action_requests"
          ADD CONSTRAINT "FK_work_order_action_requests_order"
          FOREIGN KEY ("work_order_id") REFERENCES "work_orders" ("id")
          ON DELETE CASCADE;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_action_requests"
      DROP CONSTRAINT IF EXISTS "FK_work_order_action_requests_order"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_work_order_action_requests_key"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "work_order_action_requests"
    `);
  }
}
