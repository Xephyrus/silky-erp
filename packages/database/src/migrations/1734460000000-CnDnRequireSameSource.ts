import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenant flag: when true, CN→SI / DN→PI apply requires matching SO/PO
 * when both sides have an order id. Default false keeps allow+UI-warn.
 */
export class CnDnRequireSameSource1734460000000 implements MigrationInterface {
  name = 'CnDnRequireSameSource1734460000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
      ADD COLUMN IF NOT EXISTS "cn_dn_require_same_source" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
      DROP COLUMN IF EXISTS "cn_dn_require_same_source"
    `);
  }
}
