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
if (!url) {
  console.log(JSON.stringify({ ok: false, error: 'DATABASE_URL missing' }, null, 2));
  process.exit(1);
}

let host = '';
try {
  host = new URL(url).hostname;
} catch {
  console.log(JSON.stringify({ ok: false, error: 'DATABASE_URL parse failed' }, null, 2));
  process.exit(1);
}

const client = new Client(buildPgClientOptions(url, { connectionTimeoutMillis: 20_000 }));

await client.connect();
const before = await client.query(
  "select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
);
await client.query('DROP SCHEMA public CASCADE');
await client.query('CREATE SCHEMA public');
await client.query('GRANT ALL ON SCHEMA public TO public');
await client.query('GRANT ALL ON SCHEMA public TO CURRENT_USER');
const after = await client.query(
  "select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
);
await client.end();

console.log(
  JSON.stringify(
    {
      ok: true,
      host,
      tablesBefore: before.rows[0].n,
      tablesAfter: after.rows[0].n,
      next: 'Start API with DB_TYPE=postgres to synchronize schema and seed demo data',
    },
    null,
    2,
  ),
);
