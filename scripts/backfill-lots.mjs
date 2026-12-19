/**
 * Backfill lot masters from distinct non-empty stock_levels.lot_code.
 * Works for postgres (DATABASE_URL) or can be run while API sync is on.
 *
 * Usage:
 *   node scripts/backfill-lots.mjs
 */
import { randomUUID } from 'node:crypto';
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

const client = new Client(buildPgClientOptions(url, { connectionTimeoutMillis: 20_000 }));

await client.connect();

try {
  const lotsTable = await client.query(
    `select 1 from information_schema.tables
     where table_schema = 'public' and table_name = 'lots'`,
  );
  if (lotsTable.rowCount === 0) {
    console.log(
      JSON.stringify(
        { ok: false, error: 'lots table missing — start API once to synchronize schema' },
        null,
        2,
      ),
    );
    process.exit(1);
  }

  const distinct = await client.query(
    `select distinct tenant_id, item_id, lot_code
     from stock_levels
     where lot_code is not null and trim(lot_code) <> ''`,
  );

  let inserted = 0;
  let skipped = 0;
  for (const row of distinct.rows) {
    const code = String(row.lot_code).trim();
    if (!code) {
      skipped += 1;
      continue;
    }
    const existing = await client.query(
      `select id from lots
       where tenant_id = $1 and item_id = $2 and code = $3
       limit 1`,
      [row.tenant_id, row.item_id, code],
    );
    if (existing.rowCount > 0) {
      skipped += 1;
      continue;
    }
    const now = new Date().toISOString();
    await client.query(
      `insert into lots
        (id, tenant_id, code, item_id, expiry_date, status, notes, created_at, updated_at, deleted_at)
       values ($1,$2,$3,$4,null,'ACTIVE',null,$5,$5,null)`,
      [randomUUID(), row.tenant_id, code, row.item_id, now],
    );
    inserted += 1;
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        candidates: distinct.rowCount,
        inserted,
        skipped,
      },
      null,
      2,
    ),
  );
} finally {
  await client.end();
}
