import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persist variance serial codes on stocktake lines for post register/consume.
 */
export class StocktakeSerialNumbers1734310000000 implements MigrationInterface {
  name = 'StocktakeSerialNumbers1734310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "stocktake_lines"
      ADD COLUMN IF NOT EXISTS "serial_numbers_json" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "stocktake_lines"
      DROP COLUMN IF EXISTS "serial_numbers_json"
    `);
  }
}
