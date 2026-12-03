# Silky ERP

Multi-tenant ERP inspired by [Ever Gauzy](https://github.com/ever-co/ever-gauzy) architecture, implemented as a **greenfield** monorepo (not a fork).

Phase 1 modules: **organization / RBAC**, **inventory**, **purchase**, **sales**.

## Stack

- pnpm + Nx-friendly workspace
- NestJS API (`apps/api`)
- Next.js + React (`apps/web`)
- TypeORM + Neon PostgreSQL / SQLite
- Shared packages under `@silky/*`

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Coding standards](docs/CODING_STANDARDS.md)
- [Naming conventions](docs/NAMING_CONVENTIONS.md)
- [UI guidelines](docs/UI_GUIDELINES.md)
- [Secrets & env](docs/SECRETS.md)
- [Dev notes（依赖安全 / 踩坑 / 发版检查）](docs/DEV_NOTES.md)
- [Docker 部署（nginx 1.30.8-alpine 安全钉扎）](docs/DEPLOYMENT.md)

## Prerequisites

- Windows 10+
- Node.js 24.x
- pnpm 9+ (repo pins `packageManager`)

## Setup

```bash
pnpm install
cp .env.example .env
```

Default DB mode is **SQLite** for fast local startup. To use Neon PostgreSQL, set in `.env`:

```env
DB_TYPE=postgres
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DB?sslmode=require
```

Never commit `.env` or paste credentials into chat/docs.

## Develop

```bash
# API  http://localhost:3333/api/v1  (SWC register — required for TypeORM decorators)
pnpm dev:api

# Web  http://localhost:3000/login → 库存 / 采购收货 / 销售出货
pnpm dev:web
```

Health check: `GET http://localhost:3333/api/v1/health`

Typecheck: `pnpm typecheck`

## Auth (JWT)

Demo seed (created on API boot if missing):

- tenant slug: `demo`
- admin: `admin@silky.local` / `admin123456` (full permissions)
- viewer: `viewer@silky.local` / `admin123456` (read-only; write APIs return 403)

```bash
# Login
curl -s http://localhost:3333/api/v1/auth/login \
  -H "content-type: application/json" \
  -d "{\"email\":\"admin@silky.local\",\"password\":\"admin123456\",\"tenantSlug\":\"demo\"}"

# Use Bearer token on protected routes (no x-tenant-id)
curl -s http://localhost:3333/api/v1/items -H "authorization: Bearer <token>"
```

Order lifecycle / stock:

- PO: create (DRAFT) → `POST .../submit` → `POST .../receive`
- SO: create (DRAFT) → `POST .../confirm` → `POST .../ship`
- `POST /api/v1/stock-adjustments` `{ "itemId", "warehouseId", "quantity" }` (signed)
- `POST /api/v1/stock-transfers` `{ "itemId", "fromWarehouseId", "toWarehouseId", "quantity" }`


## Workspace layout

```text
apps/api          NestJS API
apps/web          Next.js admin UI
packages/common   enums, errors, constants
packages/contracts shared DTO / API types
packages/config   env loading (zod)
packages/database TypeORM entities + dual DataSource
packages/ui       design tokens + primitives
```

## Docker

```bash
cp .env.docker.example .env.docker   # fill secrets locally — never commit
docker compose --env-file .env.docker up --build
# http://localhost:8080  → nginx → web + /api/*
```

Reverse proxy is pinned to **`nginx:1.30.8-alpine`** (CVE-2026-132779+). Details: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

CI: `.github/workflows/ci.yml` (typecheck, npmjs audit, web build, Docker image builds + nginx version assert).

## Security notes

- Secrets only in `.env` / `.env.docker` / CI secret stores
- Rotate any credential that was exposed outside secret stores
- Tenant context must come from authenticated session (JWT), not `x-tenant-id`
- Do not use floating nginx tags (`latest` / `alpine` / `stable`)
