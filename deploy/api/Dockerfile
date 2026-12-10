# Silky API — NestJS + TypeORM (SWC runtime for legacy decorators)
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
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
COPY packages/ui/package.json packages/ui/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM deps AS runtime
COPY tsconfig.base.json tsconfig.json ./
COPY apps/api apps/api
COPY packages/common packages/common
COPY packages/config packages/config
COPY packages/contracts packages/contracts
COPY packages/database packages/database
COPY packages/i18n packages/i18n

ENV NODE_ENV=production
ENV PORT=3333
ENV API_PREFIX=/api/v1
EXPOSE 3333

COPY scripts/api-entrypoint.sh /app/scripts/api-entrypoint.sh
RUN chmod +x /app/scripts/api-entrypoint.sh

# SWC register required — plain node/tsx cannot emit Nest/TypeORM legacy decorators.
# Entrypoint runs Postgres migrations before starting the API.
CMD ["/app/scripts/api-entrypoint.sh"]
