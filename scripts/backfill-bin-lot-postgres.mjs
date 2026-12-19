/**
 * One-shot Postgres backfill before TypeORM synchronize can add NOT NULL bin/lot columns.
 *
 * Usage (API stopped):
 *   node scripts/backfill-bin-lot-postgres.mjs
 *
 * Then restart API with DB_TYPE=postgres.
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

async function columnExists(client, table, column) {
  const res = await client.query(
    `select 1 from information_schema.columns
     where table_schema = 'public' and table_name = $1 and column_name = $2`,
    [table, column],
  );
  return res.rowCount > 0;
}

async function tableExists(client, table) {
  const res = await client.query(
    `select 1 from information_schema.tables
     where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return res.rowCount > 0;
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

const steps = [];

try {
  await client.query('BEGIN');

  if (!(await tableExists(client, 'stock_levels'))) {
    await client.query('COMMIT');
    console.log(
      JSON.stringify(
        {
          ok: true,
          skipped: true,
          reason: 'stock_levels missing — start API to synchronize empty schema',
        },
        null,
        2,
      ),
    );
    await client.end();
    process.exit(0);
  }

  // warehouse_bins table (minimal; TypeORM sync will align remaining columns)
  if (!(await tableExists(client, 'warehouse_bins'))) {
    await client.query(`
      create table warehouse_bins (
        id varchar(36) primary key,
        tenant_id varchar(36) not null,
        warehouse_id varchar(36) not null,
        code varchar(64) not null,
        name varchar(200) not null,
        is_default boolean not null default false,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        deleted_at timestamptz null
      )
    `);
    await client.query(`
      create unique index uq_warehouse_bins_tenant_wh_code
        on warehouse_bins (tenant_id, warehouse_id, code)
    `);
    steps.push('created warehouse_bins');
  }

  // Ensure DEFAULT bin per warehouse
  const warehouses = await client.query(
    `select id, tenant_id from warehouses where deleted_at is null`,
  );
  let binsCreated = 0;
  for (const wh of warehouses.rows) {
    const existing = await client.query(
      `select id from warehouse_bins
       where tenant_id = $1 and warehouse_id = $2 and is_default = true and deleted_at is null
       limit 1`,
      [wh.tenant_id, wh.id],
    );
    if (existing.rowCount > 0) continue;
    await client.query(
      `insert into warehouse_bins
        (id, tenant_id, warehouse_id, code, name, is_default, created_at, updated_at)
       values ($1, $2, $3, 'DEFAULT', 'Default', true, now(), now())`,
      [randomUUID(), wh.tenant_id, wh.id],
    );
    binsCreated += 1;
  }
  steps.push(`defaultBinsCreated=${binsCreated}`);

  // stock_levels: add nullable cols → backfill → NOT NULL
  if (!(await columnExists(client, 'stock_levels', 'bin_id'))) {
    await client.query(`alter table stock_levels add column bin_id varchar(36) null`);
    steps.push('stock_levels.bin_id added nullable');
  }
  if (!(await columnExists(client, 'stock_levels', 'lot_code'))) {
    await client.query(
      `alter table stock_levels add column lot_code varchar(64) not null default ''`,
    );
    steps.push('stock_levels.lot_code added');
  }

  const nullLevels = await client.query(
    `select count(*)::int as n from stock_levels where bin_id is null`,
  );
  if (nullLevels.rows[0].n > 0) {
    await client.query(`
      update stock_levels sl
      set bin_id = b.id
      from warehouse_bins b
      where sl.bin_id is null
        and b.warehouse_id = sl.warehouse_id
        and b.tenant_id = sl.tenant_id
        and b.is_default = true
        and b.deleted_at is null
    `);
    const stillNull = await client.query(
      `select count(*)::int as n from stock_levels where bin_id is null`,
    );
    if (stillNull.rows[0].n > 0) {
      throw new Error(
        `stock_levels still has ${stillNull.rows[0].n} rows without bin_id (missing DEFAULT bin?)`,
      );
    }
    steps.push(`stock_levels.bin_id backfilled=${nullLevels.rows[0].n}`);
  }

  await client.query(`alter table stock_levels alter column bin_id set not null`);
  await client.query(`alter table stock_levels alter column lot_code set default ''`);
  await client.query(`alter table stock_levels alter column lot_code set not null`);
  steps.push('stock_levels bin_id/lot_code NOT NULL');

  // Drop legacy unique index if present so TypeORM can recreate (tenant,item,wh,bin,lot)
  const oldIdx = await client.query(`
    select indexname from pg_indexes
    where schemaname = 'public' and tablename = 'stock_levels'
      and indexdef ilike '%unique%'
      and indexdef ilike '%item_id%'
      and indexdef ilike '%warehouse_id%'
      and indexdef not ilike '%bin_id%'
  `);
  for (const row of oldIdx.rows) {
    await client.query(`drop index if exists "${row.indexname}"`);
    steps.push(`dropped legacy index ${row.indexname}`);
  }

  // stock_movements
  if (await tableExists(client, 'stock_movements')) {
    if (!(await columnExists(client, 'stock_movements', 'bin_id'))) {
      await client.query(`alter table stock_movements add column bin_id varchar(36) null`);
      steps.push('stock_movements.bin_id added nullable');
    }
    if (!(await columnExists(client, 'stock_movements', 'lot_code'))) {
      await client.query(
        `alter table stock_movements add column lot_code varchar(64) not null default ''`,
      );
      steps.push('stock_movements.lot_code added');
    }
    await client.query(`
      update stock_movements sm
      set bin_id = b.id
      from warehouse_bins b
      where sm.bin_id is null
        and b.warehouse_id = sm.warehouse_id
        and b.tenant_id = sm.tenant_id
        and b.is_default = true
        and b.deleted_at is null
    `);
    const movNull = await client.query(
      `select count(*)::int as n from stock_movements where bin_id is null`,
    );
    if (movNull.rows[0].n > 0) {
      throw new Error(`stock_movements still has ${movNull.rows[0].n} null bin_id`);
    }
    await client.query(`alter table stock_movements alter column bin_id set not null`);
    await client.query(`alter table stock_movements alter column lot_code set not null`);
    steps.push('stock_movements bin_id/lot_code NOT NULL');
  }

  // stocktake_lines
  if (await tableExists(client, 'stocktake_lines')) {
    if (!(await columnExists(client, 'stocktake_lines', 'bin_id'))) {
      await client.query(`alter table stocktake_lines add column bin_id varchar(36) null`);
      steps.push('stocktake_lines.bin_id added nullable');
    }
    if (!(await columnExists(client, 'stocktake_lines', 'lot_code'))) {
      await client.query(
        `alter table stocktake_lines add column lot_code varchar(64) not null default ''`,
      );
      steps.push('stocktake_lines.lot_code added');
    }
    await client.query(`
      update stocktake_lines stl
      set bin_id = b.id
      from stocktakes st
      join warehouse_bins b
        on b.warehouse_id = st.warehouse_id
       and b.tenant_id = st.tenant_id
       and b.is_default = true
       and b.deleted_at is null
      where stl.bin_id is null
        and st.id = stl.stocktake_id
        and st.tenant_id = stl.tenant_id
    `);
    const stNull = await client.query(
      `select count(*)::int as n from stocktake_lines where bin_id is null`,
    );
    if (stNull.rows[0].n > 0) {
      throw new Error(`stocktake_lines still has ${stNull.rows[0].n} null bin_id`);
    }
    await client.query(`alter table stocktake_lines alter column bin_id set not null`);
    await client.query(`alter table stocktake_lines alter column lot_code set not null`);
    steps.push('stocktake_lines bin_id/lot_code NOT NULL');
  }

  await client.query('COMMIT');
  console.log(
    JSON.stringify(
      {
        ok: true,
        steps,
        next: 'Restart API with DB_TYPE=postgres (synchronize should succeed)',
      },
      null,
      2,
    ),
  );
} catch (error) {
  await client.query('ROLLBACK');
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        steps,
        fallback: 'Or wipe schema: node scripts/reinit-postgres.mjs then restart API',
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
