import { loadEnv } from '@silky/config';

/**
 * Portable column types for sql.js (local) and Postgres (Neon).
 * loadEnv runs here so decorator metadata sees DB_TYPE from .env
 * even when entity modules are imported before bootstrap().
 */
function resolveDbType(): 'sqlite' | 'postgres' {
  try {
    return loadEnv().DB_TYPE;
  } catch {
    return process.env.DB_TYPE === 'postgres' ? 'postgres' : 'sqlite';
  }
}

export function dateTimeType(): 'timestamptz' | 'datetime' {
  return resolveDbType() === 'postgres' ? 'timestamptz' : 'datetime';
}
