import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * GL source ids are not always a bare UUID: ship/unship/payout/labor events
 * append `#<seq>` and FX/close catch-up uses `#<n>`/`#<timestamp>`. The old
 * varchar(36) made those inserts fail once COGS/payout posting was exercised.
 */
export class GlJournalSourceIdLength1734160000000
  implements MigrationInterface
{
  name = 'GlJournalSourceIdLength1734160000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "gl_journals"
      ALTER COLUMN "source_id" TYPE varchar(128)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "gl_journals"
      ALTER COLUMN "source_id" TYPE varchar(36)
    `);
  }
}
