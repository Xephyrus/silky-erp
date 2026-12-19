/**
 * Measure real round-trip latency to DATABASE_URL (Neon Postgres).
 * Never prints connection secrets — host + timing stats only.
 *
 * Usage:
 *   node scripts/bench-neon-latency.mjs
 *   node scripts/bench-neon-latency.mjs --rounds=20
 *   pnpm smoke:neon:latency
 */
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

function parseRounds(argv) {
  const flag = argv.find((arg) => arg.startsWith('--rounds='));
  if (!flag) return 15;
  const n = Number(flag.slice('--rounds='.length));
  if (!Number.isFinite(n) || n < 3 || n > 200) {
    throw new Error('--rounds must be an integer between 3 and 200');
  }
  return Math.floor(n);
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function summarize(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, n) => acc + n, 0);
  return {
    count: sorted.length,
    minMs: sorted[0],
    avgMs: Number((sum / sorted.length).toFixed(1)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    maxMs: sorted[sorted.length - 1],
  };
}

function inferRegionHint(host) {
  const match = String(host).match(
    /\.(ap|eu|us|sa|af|me)-([a-z]+-\d+)\./i,
  );
  if (match) {
    return `${match[1].toLowerCase()}-${match[2].toLowerCase()}`;
  }
  if (/\.neon\.tech$/i.test(host)) return 'neon (region unknown from host)';
  return null;
}

const envPath = resolve(root, '.env');
if (!existsSync(envPath)) {
  console.log(JSON.stringify({ ok: false, error: '.env not found' }, null, 2));
  process.exit(1);
}

let rounds;
try {
  rounds = parseRounds(process.argv.slice(2));
} catch (error) {
  console.log(
    JSON.stringify(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      null,
      2,
    ),
  );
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

const client = new Client(buildPgClientOptions(url, { ssl: dbSsl, connectionTimeoutMillis: 20_000 }));

const wallStarted = Date.now();
try {
  const connectStarted = Date.now();
  await client.connect();
  const connectMs = Date.now() - connectStarted;

  const info = await client.query(
    'select current_database() as db, inet_server_addr() as server_addr, version() as version',
  );
  const row = info.rows[0];

  // Discard one warm-up query so connect/TLS setup does not skew RTT samples.
  await client.query('select 1');

  const samples = [];
  for (let i = 0; i < rounds; i += 1) {
    const t0 = Date.now();
    await client.query('select 1');
    samples.push(Date.now() - t0);
  }

  await client.end();

  const rtt = summarize(samples);
  console.log(
    JSON.stringify(
      {
        ok: true,
        host,
        regionHint: inferRegionHint(host),
        database: row.db,
        serverAddr: row.server_addr ?? null,
        version: String(row.version).split(',')[0],
        dbTypeInEnv: dbType,
        connectMs,
        select1: rtt,
        wallMs: Date.now() - wallStarted,
        note:
          dbType === 'postgres'
            ? 'RTT samples are warm SELECT 1 after connect; connectMs includes TLS + auth'
            : 'Neon reachable, but DB_TYPE is still sqlite — set DB_TYPE=postgres for the API',
      },
      null,
      2,
    ),
  );
  process.exit(0);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        host,
        regionHint: inferRegionHint(host),
        wallMs: Date.now() - wallStarted,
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
