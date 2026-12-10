import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Baseline schema for empty Postgres databases.
 * Materializes current entity metadata once; later DDL must be incremental
 * migrations (do not re-run synchronize for production schema changes).
 */
export class InitialSchema1733654400000 implements MigrationInterface {
  name = 'InitialSchema1733654400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options as { schema?: string };
    const schema = options.schema ?? 'public';
    const existing = (await queryRunner.getTables()).filter(
      (table) => table.schema === schema && table.name !== 'typeorm_migrations',
    );
    if (existing.length > 0) {
      throw new Error(
        'InitialSchema requires an empty database; refusing to synchronize over existing tables',
      );
    }
    await queryRunner.connection.synchronize();
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tables = await queryRunner.getTables();
    for (const table of tables) {
      if (table.name === 'typeorm_migrations') {
        continue;
      }
      await queryRunner.dropTable(table, true, true, true);
    }
  }
}
