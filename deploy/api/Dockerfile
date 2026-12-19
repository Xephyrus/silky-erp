# Silky API — slim image: only @silky/api workspace graph (no Next/nx/ui)
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Copy out of content store so the final stage can drop /pnpm entirely.
ENV PNPM_PACKAGE_IMPORT_METHOD=copy
RUN corepack enable && corepack prepare pnpm@12.23.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/common/package.json packages/common/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/i18n/package.json packages/i18n/
# Lockfile importers only — not pulled into the api filter graph.
COPY apps/web/package.json apps/web/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter "@silky/api..." --prod \
  && rm -rf /pnpm/store /root/.local/share/pnpm/store /tmp/* \
  # Postgres image never needs sql.js (WASM ~14MB+).
  && find /app -type d -name 'sql.js' -prune -exec rm -rf {} + 2>/dev/null || true \
  && find /app -type d -name 'sql.js@*' -prune -exec rm -rf {} + 2>/dev/null || true

FROM deps AS app
COPY tsconfig.base.json tsconfig.json ./
COPY apps/api apps/api
COPY packages/common packages/common
COPY packages/config packages/config
COPY packages/contracts packages/contracts
COPY packages/database packages/database
COPY packages/i18n packages/i18n
COPY scripts/api-entrypoint.sh /app/scripts/api-entrypoint.sh
RUN chmod +x /app/scripts/api-entrypoint.sh \
  && find /app -type f \( -name '*.map' -o -name '*.md' -o -name 'LICENSE*' \) -delete 2>/dev/null || true \
  && rm -rf /pnpm/store /tmp/*

# Fresh base: no pnpm, no store, no build toolchain — just Node + app tree.
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3333
ENV API_PREFIX=/api/v1
COPY --from=app /app /app
EXPOSE 3333
# Entrypoint: migrations via typeorm CLI, then Nest (SWC register).
CMD ["/app/scripts/api-entrypoint.sh"]
