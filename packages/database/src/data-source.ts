import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { loadEnv, type SilkyEnv } from '@silky/config';
import { ALL_ENTITIES } from './entities/index.js';

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Local fast-start uses sql.js (WASM) so Windows machines without
 * Visual Studio C++ build tools can still boot SQLite.
 * Prefer Neon/Postgres for shared team environments (`DB_TYPE=postgres`).
 */
function resolveWorkspaceRoot(cwd = process.cwd()): string {
  return cwd.replace(/[\\/]apps[\\/][^\\/]+$/, '') || cwd;
}

function postgresMigrationGlobs(): string[] {
  return [join(PACKAGE_DIR, 'migrations', '*.{ts,js}')];
}

function buildSqliteOptions(env: SilkyEnv): DataSourceOptions {
  const location = resolve(resolveWorkspaceRoot(), env.SQLITE_PATH);
  mkdirSync(dirname(location), { recursive: true });

  return {
    type: 'sqljs',
    location,
    autoSave: true,
    entities: [...ALL_ENTITIES],
    synchronize: env.NODE_ENV !== 'production',
    logging: env.NODE_ENV === 'development',
  };
}

/**
 * Managed Postgres (Aiven / Neon) needs TLS. node-pg ≥8.16 treats
 * `sslmode=require` in the URL as verify-full, which fails on provider CAs
 * unless we strip sslmode and pass `rejectUnauthorized: false` ourselves.
 */
function postgresUrlForSslOption(url: string, useSsl: boolean): string {
  if (!useSsl) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('ssl');
    return parsed.toString();
  } catch {
    return url;
  }
}

function buildPostgresOptions(env: SilkyEnv): DataSourceOptions {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for postgres mode');
  }

  const useSsl = env.DB_SSL;

  return {
    type: 'postgres',
    url: postgresUrlForSslOption(env.DATABASE_URL, useSsl),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    entities: [...ALL_ENTITIES],
    migrations: postgresMigrationGlobs(),
    migrationsTableName: 'typeorm_migrations',
    synchronize: env.NODE_ENV !== 'production',
    logging: env.NODE_ENV === 'development',
    // node-postgres pool tuning: cross-region links need a generous
    // connect timeout and TCP keepalive.
    extra: {
      max: env.DB_POOL_MAX,
      connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    },
  };
}

export function createDataSourceOptions(env: SilkyEnv = loadEnv()): DataSourceOptions {
  return env.DB_TYPE === 'postgres' ? buildPostgresOptions(env) : buildSqliteOptions(env);
}

export function createDataSource(env: SilkyEnv = loadEnv()): DataSource {
  return new DataSource(createDataSourceOptions(env));
}
