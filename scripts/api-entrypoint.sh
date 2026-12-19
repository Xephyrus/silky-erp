#!/usr/bin/env sh
set -eu

cd /app

if [ "${DB_TYPE:-postgres}" = "postgres" ]; then
  echo "[api-entrypoint] Running Postgres migrations…"
  # Resolve typeorm CLI from @silky/database (workspace dep); avoid pnpm at runtime.
  TYPEORM_CLI="$(
    cd /app/packages/database || exit 1
    node --input-type=commonjs -e "console.log(require.resolve('typeorm/cli.js'))"
  )"
  # pnpm links @swc-node/register into the @silky/api workspace, so resolve
  # --import from /app/apps/api rather than the image root.
  cd /app/apps/api
  node --import @swc-node/register/esm-register \
    "$TYPEORM_CLI" \
    migration:run \
    -d /app/packages/database/src/data-source.cli.ts
fi

echo "[api-entrypoint] Starting Silky API…"
cd /app/apps/api
exec node --import @swc-node/register/esm-register src/main.ts
