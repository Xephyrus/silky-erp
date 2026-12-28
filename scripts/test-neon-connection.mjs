import { resolve, dirname } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildPgClientOptions } from './lib/pg-client-options.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const require = createRequire(resolve(root, 'packages/database/package.json'));
const { Client } = require('pg');

function loadEnvFile(path) {
  const env = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

const envPath = resolve(root, '.env');
if (!existsSync(envPath)) {
  console.log(JSON.stringify({ ok: false, error: '.env not found' }, null, 2));
  process.exit(1);
}

const fileEnv = loadEnvFile(envPath);
const url = fileEnv.DATABASE_URL || process.env.DATABASE_URL;
const dbType = fileEnv.DB_TYPE || process.env.DB_TYPE || 'sqlite';
const dbSsl = (fileEnv.DB_SSL || process.env.DB_SSL || 'true') !== 'false';

if (!url) {
  console.log(JSON.stringify({ ok: false, error: 'DATABASE_URL missing in .env' }, null, 2));
  process.exit(1);
}

let host = '';
try {
  host = new URL(url).hostname;
} catch {
  console.log(JSON.stringify({ ok: false, error: 'DATABASE_URL parse failed' }, null, 2));
  process.exit(1);
}

const client = new Client(
  buildPgClientOptions(url, { ssl: dbSsl, connectionTimeoutMillis: 15_000 }),
);

const started = Date.now();
try {
  await client.connect();
  const result = await client.query(
    'select current_database() as db, current_user as db_user, version() as version',
  );
  const row = result.rows[0];
  console.log(
    JSON.stringify(
      {
        ok: true,
        host,
        database: row.db,
        user: row.db_user,
        latencyMs: Date.now() - started,
        version: String(row.version).split(',')[0],
        dbTypeInEnv: dbType,
        note:
          dbType === 'postgres'
            ? 'App will use this Postgres when API starts (Neon/Aiven/etc.)'
            : 'Postgres reachable, but DB_TYPE is still sqlite — set DB_TYPE=postgres to use it in the app',
      },
      null,
      2,
    ),
  );
  await client.end();
  process.exit(0);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        host,
        latencyMs: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
        dbTypeInEnv: dbType,
      },
      null,
      2,
    ),
  );
  try {
    await client.end();
  } catch {
    // ignore
  }
  process.exit(1);
}
