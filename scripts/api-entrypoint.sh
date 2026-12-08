#!/usr/bin/env sh
set -eu

cd /app

if [ "${DB_TYPE:-postgres}" = "postgres" ]; then
  echo "[api-entrypoint] Running Postgres migrations…"
  pnpm --filter @silky/database migration:run
fi

echo "[api-entrypoint] Starting Silky API…"
cd /app/apps/api
exec node --import @swc-node/register/esm-register src/main.ts
