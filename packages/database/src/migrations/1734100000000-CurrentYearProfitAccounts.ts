import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Rename 3103 to 本年利润; 3104 未分配利润 is seeded by ensureDefaultAccounts.
 */
export class CurrentYearProfitAccounts1734100000000
  implements MigrationInterface
{
  name = 'CurrentYearProfitAccounts1734100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "gl_accounts"
      SET "name" = '本年利润'
      WHERE "code" = '3103'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "gl_accounts"
      SET "name" = '未分配利润'
      WHERE "code" = '3103'
    `);
  }
}
