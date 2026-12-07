# Silky ERP

![CI](https://github.com/Xephyrus/silky-erp/actions/workflows/ci.yml/badge.svg)

> [中文](./README.md) · English

Multi-tenant ERP inspired by [Ever Gauzy](https://github.com/ever-co/ever-gauzy) architecture, implemented as a **greenfield** monorepo (not a fork; do not copy Gauzy source).

Phase 1 modules: **organization / RBAC**, **HR lite** (employees + manual attendance), **inventory**, **purchase**, **sales**, **lite AR/AP** (create on sales/purchase panels; finance console for aging) plus a **GL/tax prototype** (COA + journals + tax rates), with a home **ops dashboard**.

## Stack

- pnpm workspaces
- NestJS API (`apps/api`)
- Next.js + React (`apps/web`)
- TypeORM + Neon PostgreSQL / SQLite
- Shared packages under `@silky/*`

## Docs

| Chinese (default) | English |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | [ARCHITECTURE_EN.md](docs/ARCHITECTURE_EN.md) |
| [Coding standards](docs/CODING_STANDARDS.md) | [CODING_STANDARDS_EN.md](docs/CODING_STANDARDS_EN.md) |
| [Naming conventions](docs/NAMING_CONVENTIONS.md) | [NAMING_CONVENTIONS_EN.md](docs/NAMING_CONVENTIONS_EN.md) |
| [UI guidelines](docs/UI_GUIDELINES.md) | [UI_GUIDELINES_EN.md](docs/UI_GUIDELINES_EN.md) |
| [Secrets & env](docs/SECRETS.md) | [SECRETS_EN.md](docs/SECRETS_EN.md) |
| [Dev notes](docs/DEV_NOTES.md) | [DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md) |
| [Docker deployment](docs/DEPLOYMENT.md) | [DEPLOYMENT_EN.md](docs/DEPLOYMENT_EN.md) |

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
# Prefer the Neon -pooler host to reuse connections and reduce cross-region handshakes
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DB?sslmode=require
```

Never commit `.env` or paste credentials into chat/docs.

## Develop

```bash
# API  http://localhost:3333/api/v1  (SWC register — required for TypeORM decorators)
pnpm dev:api

# Web  http://localhost:3000/login → inventory / purchase / sales / finance / HR / organization
pnpm dev:web
```

Health check: `GET http://localhost:3333/api/v1/health`. Before login, the web app
polls `GET http://localhost:3333/api/v1/health/ready` until the database is available.

```bash
pnpm typecheck          # workspace typecheck
pnpm test               # API critical pure-helper unit tests (Vitest)
pnpm smoke:business     # business smoke (API must already listen on 127.0.0.1:3333)
```

### Admin UI

- The console uses a fixed-viewport shell: the sidebar scrolls independently and the main content has its own scroll area.
- The login page and console share light/dark theme state, persisted in browser `localStorage`; supported browsers reveal the new theme from the toggle's click position.
- Scrollbar colors follow the active theme. Semantic theme variables live in `packages/ui/src/styles/globals.css`.
- Stable loading placeholders and skeletons reduce page jumps while multiple API requests resolve.

### Performance & request dedupe

- Use the Neon `-pooler` host; node-postgres is configured with connect timeout, pool size, and TCP keepalive.
- A boot-time database ping warms the connection; development defaults to a 4-minute Neon keepalive to mitigate free-plan scale-to-zero. It consumes compute quota and can be disabled with `DB_KEEPALIVE_MINUTES=0`.
- Read-mostly lists (items, warehouses, customers, vendors, price lists, tax rates, GL accounts, roles, permissions, users, organizations) use an in-process TTL cache (5 minutes by default) with tenant-prefix invalidation on writes; permissions/roles/users/organizations are warmed during boot.
- `/auth/me` returns signed JWT claims without a DB query; `/users` and `/roles` use projected queries instead of hydrating 100+ permission relations.
- The web client dedupes GETs for 2 seconds and clears that cache after writes; purchase/sales pagination requests only the current page instead of refetching every panel list.
- Tuning knobs: `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_KEEPALIVE_MINUTES`, `CACHE_TTL_MS` (see `.env.example`).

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

## Phase 1 capabilities

| Domain | Capabilities |
| --- | --- |
| Org / RBAC | Org tree (org/dept), role CRUD + permission overwrite, user provision/disable/org+role binding; system-role guards |
| Master data | Item / warehouse / vendor / customer: CRUD, soft-delete, restore, `deletedOnly`; item category + safety/reorder; partner contact/address; codes unique with deleted; ref guards |
| Purchase | RFQ → DRAFT PO; multi-line PO; list search; DRAFT edit/delete; submit / receive / unreceive / cancel; independent purchase returns (optional PO link; cumulative quantity is capped by the source PO line's received quantity and uses its unit price; does not change received qty); AP bills after receive; debit notes after return |
| Sales | Multi-line SO; list search; DRAFT edit/delete; shortage purchase → linked DRAFT PO; confirm (warehouse reserve / ATP) / ship / unship / cancel; quotes convert to DRAFT SO; independent sales returns (optional SO link; cumulative quantity is capped by the source SO line's shipped quantity and uses its unit price; does not change shipped qty); AR invoices after ship; credit notes after return; price lists (customer bind / default resolve) + customer credit limit (confirmation checks open AR and uninvoiced order exposure in a transaction) |
| Inventory | Warehouse bins (DEFAULT on create) + Lot master (item+code, ensure on inbound; `CLOSED` blocks further stock moves) and level lot codes; levels by item+warehouse+bin+lot (on-hand / reserved / available); reorder suggestions (reorder point − available − open PO → DRAFT PO); stocktake by slice; manual adjust (**required `reason`**); formal transfers via system in-transit WH then dest DEFAULT; ship optional slice else FIFO; movement ledger |
| Finance (lite + GL prototype) | Sales/purchase invoices / credit / debit notes: `DRAFT→ISSUED→PARTIALLY_PAID→PAID`; sales invoices can be issued in segments for the un-invoiced shipped amount (one draft per SO at a time), while purchase bills / credit / debit notes keep one active document per source; payments and refunds do not touch stock or rewrite invoice totals; inclusive totals optional tax-rate split to net/tax; auto-post on issue/pay; finance console AR/AP aging, tax rates, COA, journals, and account balances |
| HR (lite) | Employee master: org link, optional login user, `ACTIVE/INACTIVE`, soft-delete/restore; attendance day records unique per employee+date (`PRESENT/ABSENT/HALF_DAY/REMOTE`), manual entry; console **HR** panel |

Order lifecycle / stock:

- PO: RFQ `POST /purchase-rfqs` → send/accept → convert (DRAFT PO); or create PO (DRAFT) → `POST .../submit` → `POST .../receive` (optional `.../unreceive`); returns via `POST /purchase-returns/.../return`; bills via `POST /purchase-invoices` → issue → payments; debit notes via `POST /purchase-debit-notes` → issue → payments
- SO: create (DRAFT) → (optional `POST .../purchase-orders` for shortage, then receive) → `POST .../confirm` `{ warehouseId }` (reserve) → `POST .../ship` (optional `.../unship`); returns via `POST /sales-returns/.../receive`; invoices via `POST /sales-invoices` → issue → payments; credit notes via `POST /sales-credit-notes` → issue → payments
- `POST /api/v1/stock-adjustments` (signed qty + required `reason`)
- `GET/POST /api/v1/stock-transfer-orders` (formal transfer docs; issue/receive/cancel)
- `POST /api/v1/stock-transfers` (instant transfer wrapper)
- `GET /api/v1/stock-reorder-suggestions` (reorder suggestions; optional `warehouseId`)
- `GET /api/v1/stock-levels?itemId&warehouseId`, `GET /api/v1/stock-movements?...`

See [docs/DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md) for API memo, domain service split, and pitfalls.

## Workspace layout

```text
apps/api          NestJS API (domain facades + sub-services; Vitest)
apps/web          Next.js admin UI (inventory/purchase/sales/finance/HR/org)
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

Reverse proxy is pinned to **`nginx:1.30.8-alpine`** (CVE-2026-132779+). Details: [docs/DEPLOYMENT_EN.md](docs/DEPLOYMENT_EN.md).

CI: `.github/workflows/ci.yml` (typecheck, npmjs audit, web build, Docker image builds + nginx version assert).

## Security notes

- Secrets only in `.env` / `.env.docker` / CI secret stores
- Rotate any credential that was exposed outside secret stores
- Tenant context must come from authenticated session (JWT), not `x-tenant-id`
- Do not use floating nginx tags (`latest` / `alpine` / `stable`)
