/**
 * TypeORM CLI DataSource (Postgres only).
 * Usage: pnpm migration:run / migration:revert / migration:generate
 */
import { resetEnvCache, loadEnv } from '@silky/config';
import { createDataSource } from './data-source.js';

process.env.DB_TYPE = 'postgres';
resetEnvCache();

const env = loadEnv({ override: true });
if (env.DB_TYPE !== 'postgres') {
  throw new Error('CLI migrations require DB_TYPE=postgres');
}

export default createDataSource(env);
