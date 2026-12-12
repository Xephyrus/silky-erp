# Silky ERP

[![CI](https://github.com/Xephyrus/silky-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/Xephyrus/silky-erp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)

> [中文](./README.md) · English

Multi-tenant ERP inspired by [Ever Gauzy](https://github.com/ever-co/ever-gauzy) architecture, implemented as a **greenfield** monorepo (not a fork; do not copy Gauzy source).

Phase 1 modules: **organization / RBAC**, **approvals** (trading/leave/OT/manual GL journal/sales+purchase invoice multi-step approval with optional amount/role/user-matrix steps and ANY/ALL), **HR lite** (employee base/piece/commission + SI/HF rates + manual attendance + leave/OT via shared approval + natural-year leave balances FULL/MONTHLY accrual + year-end carryover + simple monthly payroll with net after SI/HF, GL Dr 6602/Cr 2211+2241 on post then partial net payout 2211→bank/1001), **inventory**, **manufacturing lite** (multi-level BOM LEAF/STOP_AT_MAKE + work centers/routings with WO op snapshot/report gating FG complete + issue/backflush/complete + WIP GL 1403/1405 at firm PO price + FG unitCost/ship COGS + SO-line peg + manual/demand-driven MRP with intermediate level-netting→DRAFT PO), **purchase**, **sales**, **lite AR/AP** (create on sales/purchase panels; submit→approve to issue; finance console for aging) plus a **GL/tax prototype** (COA + manual journals submit→approve to post + tax rates + period soft-close / month-end & year-end), with a home **ops dashboard**.

## Stack & versions

| Layer | Technology | Version |
| --- | --- | --- |
| Runtime | Node.js | 24.x |
| Package manager | pnpm workspaces | 12.23.0 |
| API | NestJS | 11.x |
| ORM | TypeORM | 0.3.31 |
| Database | PostgreSQL / SQLite (sql.js) | 18 / 1.17.x |
| Web | Next.js | 15.x |
| UI | React + Tailwind CSS | 19.x / 4.x |
| Language | TypeScript | 5.8.x |
| Validation | class-validator / class-transformer | 0.14.x / 0.5.x |
| Auth | Passport + JWT | 0.7.x / 4.x |
| i18n | `@silky/i18n` (zh-CN / en-US) | workspace |
| Reverse proxy | nginx | 1.30.8-alpine |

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

### Local PostgreSQL (optional)

Besides SQLite / Neon, you can use a local PostgreSQL instance:

```env
DB_TYPE=postgres
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/silky_erp
DB_SSL=false
```

Create the database first (for example `CREATE DATABASE silky_erp;`). Non-production uses TypeORM `synchronize` to create the schema and seed data; production should run `pnpm migration:run` first. Local PostgreSQL does not enable the Neon keepalive and does not emit the pooler warning.

## Develop

```bash
# API  http://localhost:3333/api/v1  (SWC register — required for TypeORM decorators)
pnpm dev:api

# Web  http://localhost:3000/login → inventory / manufacturing / purchase / sales / finance / HR / approvals / organization
pnpm dev:web
```

Health check: `GET http://localhost:3333/api/v1/health`. Before login, the web app
polls `GET http://localhost:3333/api/v1/health/ready` until the database is available.

```bash
pnpm typecheck          # workspace typecheck
pnpm test               # API critical pure-helper unit tests (Vitest)
pnpm smoke:business     # business smoke (API must already listen on 127.0.0.1:3333)
pnpm migration:run      # apply Postgres migrations; Docker runs this automatically
```

Local SQLite development uses TypeORM synchronize. For Postgres, set `DB_TYPE=postgres` and `DATABASE_URL` before running migrations.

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

With local default `SEED_DEMO=true` (non-production), the API creates a demo seed if missing:

- tenant slug: `demo`
- admin: `admin@silky.local` / `admin123456` (full permissions; **not for production**)
- viewer: `viewer@silky.local` / `admin123456` (read-only; write APIs return 403)

Production: set `SEED_DEMO=false` and use `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` for a one-shot admin; the Docker entrypoint runs `pnpm migration:run` first.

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
| Purchase | RFQ → DRAFT PO; multi-line PO; list search; DRAFT edit/delete; submit for approval → receive after approve / unreceive / cancel; independent purchase returns (optional PO link; cumulative quantity is capped by the source PO line's received quantity and uses its unit price; does not change received qty); AP bills after receive; debit notes after return |
| Sales | Multi-line SO; list search; DRAFT edit/delete; shortage purchase → linked DRAFT PO; submit for approval (warehouse) → reserve on approve / ship / unship / cancel; quotes convert to DRAFT SO; independent sales returns (optional SO link; cumulative quantity is capped by the source SO line's shipped quantity and uses its unit price; does not change shipped qty); AR invoices after ship; credit notes after return; price lists (customer bind / default resolve) + customer credit limit (SO approve checks open AR and uninvoiced order exposure in a transaction) |
| Inventory | Warehouse bins (DEFAULT on create) + Lot master (item+code, ensure on inbound; `CLOSED` blocks further stock moves) and level lot codes; levels by item+warehouse+bin+lot (on-hand / reserved / available); reorder suggestions (reorder point − available − open PO → DRAFT PO); stocktake by slice; manual adjust (**required `reason`**); formal transfers submit→approve then via system in-transit WH to dest DEFAULT; ship optional slice else FIFO; movement ledger |
| Approvals | Shared `ApprovalRequest` plus optional multi-step flows per document type (amount threshold / approver role / explicit users; ANY or-sign · ALL countersign); hooks PO/SO/transfer/returns/WO/leave/OT/manual GL journals/sales+purchase invoices; console **Approvals** inbox + flow config; final step activates docs; reject/cancel returns to DRAFT |
| Manufacturing (lite) | Multi-level BOM (components may be subassemblies; at most one active BOM per FG; `explosionMode` default LEAF flatten, optional STOP_AT_MAKE for stocked intermediates); work centers (daily capacity) + routings (active FG routing snapshotted onto WOs; reportable; FG complete requires all operations DONE; capacity load + greedy schedule calendar); work orders `DRAFT→PENDING_APPROVAL→RELEASED→IN_PROGRESS→COMPLETED` (optional SO-line peg; complete may `backflush`; issue/complete posts WIP `1403` / FG `1405` at last firm PO unit price); MRP (manual or warehouse open WO/SO demand; LEAF intermediate level-netting; open PO incl. DRAFT as supply for that WH only→DRAFT PO, skipping make-parts); cancel when no issue/complete; stock via `InventoryService` with `referenceType=work_order`; console **Manufacturing** panel |
| Finance (lite + GL deepen) | Sales/purchase invoices: `DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_PAID→PAID` (submit→approve to issue); credit / debit notes still direct-issue: `DRAFT→ISSUED→…`; sales invoices can be issued in segments for the un-invoiced shipped amount (one draft per SO at a time), while purchase bills / credit / debit notes keep one active document per source; payments and refunds do not touch stock or rewrite invoice totals; inclusive totals optional tax-rate split to net/tax; auto-post on approve-issue/pay; manual journal `entryDate` + submit→approve→post + reverse; monthly soft period close (blocks submit/post; reopen allowed; no P&L journal); month-end close REVENUE/EXPENSE→3103 current-year profit, year-end transfer to 3104 retained; cash-flow direct + indirect methods (account category master); doc FX lite (base currency + currency/rate, GL convert-to-base) + month-end FX revaluation (1122/2202 + foreign cash↔6603) + foreign cash dual-currency lines/balances; bank accounts + bidirectional partial statement matching (multi-format CSV/TSV file or paste); finance console AR/AP aging, tax rates, COA, journals/month-end/year-end/cash-flow/balances, periods, and bank |
| HR (lite) | Employee master: org link, optional login user, `baseSalary`/`pieceRate`/`commissionRate`, `ACTIVE/INACTIVE` (deactivate auto-fills terminationDate), soft-delete/restore; attendance day records unique per employee+date, manual entry; punch ingest stub (CSV/JSON→`punch_events`→PRESENT when no day row); natural-year leave balances (policy FULL/MONTHLY + carryover; `accrue`/`carryover`); leave/OT via shared approval; monthly payroll (gross with base/OT/prod/piece/commission − unpaid; employee SI/HF → net; `post` Dr 6602=gross+employer / Cr 2211=net / Cr 2241=employee+employer; `payout` clears open net); console **HR** panel |

Order lifecycle / stock:

- PO: RFQ `POST /purchase-rfqs` → send/accept → convert (DRAFT PO); or create PO (DRAFT) → `POST .../submit` → `POST /approval-requests/:id/approve` → `POST .../receive` (optional `.../unreceive`); returns submit→approve→`.../return`; bills via `POST /purchase-invoices` → submit → approve → payments; debit notes via `POST /purchase-debit-notes` → issue → payments
- SO: create (DRAFT) → (optional `POST .../purchase-orders` for shortage, then receive) → `POST .../submit` `{ warehouseId }` → approve (reserve) → `POST .../ship` (optional `.../unship`); returns submit→approve→`.../receive`; invoices via `POST /sales-invoices` → submit → approve → payments; credit notes via `POST /sales-credit-notes` → issue → payments
- Manufacturing: work centers `POST /work-centers`; routings `POST /routings`; BOM `POST /boms` → work order `POST /work-orders` (optional SO peg) → `POST .../submit` → approve → (optional `POST .../operations/:opId/complete`) → `POST .../issue` → `POST .../complete` (optional `backflush`; optional `.../cancel`); MRP `POST /mrp/net-requirements` or `POST /mrp/demand-net-requirements` → `POST /mrp/purchase-orders`
- Approvals: `GET /approval-requests` → `POST .../approve|reject|cancel`; `GET/PUT /approval-flows/:documentType`
- Finance: periods `POST /accounting-periods/ensure-year` → `close`/`reopen`; manual journals `POST /gl/journals` (with `entryDate`) → `submit` → approve → `reverse`; month-end `POST /gl/month-end-close`; year-end `POST /gl/year-end-close`; FX revaluation `GET /gl/fx-exposure` → `POST /gl/fx-revaluation`; cash-flow `GET /gl/cash-flow?method=direct|indirect` + category master `GET/POST/PUT/DELETE /gl/cash-flow-mappings`; bank `POST /bank-accounts` → `POST /bank-statements` → `import` (multi-format CSV/TSV, `format=auto|signed|debit_credit`) → `match` (optional bidirectional partial `amount`) → `complete`
- HR: employees (`baseSalary`/`pieceRate`/`commissionRate`) → leave policies/balances → leave/OT `submit` → `/approval-requests/:id/approve` (or domain thin wrap; entitlement types consume on final approve) → WO op report with `employeeId` → `POST /payroll-runs` → `recalculate`/`post` (accrual includes piece/commission) → `payout` (partial + bank account; Dr 2211/Cr bank or 1001→PARTIALLY_PAID/PAID; posted months block cancel of approved docs)
- `POST /api/v1/stock-adjustments` (signed qty + required `reason`)
- `GET/POST /api/v1/stock-transfer-orders` (formal transfer docs; submit→approve issue / receive / cancel)
- `POST /api/v1/stock-transfers` (instant transfer wrapper)
- `GET /api/v1/stock-reorder-suggestions` (reorder suggestions; optional `warehouseId`)
- `GET /api/v1/stock-levels?itemId&warehouseId`, `GET /api/v1/stock-movements?...`

See [docs/DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md) for API memo, domain service split, and pitfalls.

## Workspace layout

```text
apps/api          NestJS API (domain facades + sub-services; Vitest)
apps/web          Next.js admin UI (inventory/manufacturing/purchase/sales/finance/HR/approvals/org)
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

CI: `.github/workflows/ci.yml` (typecheck, test, npmjs audit, web build, Docker image builds + nginx version assert).

## License

This project is released under the [MIT License](./LICENSE), Copyright (c) 2026 Silky ERP contributors.

You may use, modify, distribute, and commercially use this project, provided that the copyright and permission notices are retained in copies or substantial portions of the software. The software is provided "as is", without warranty of any kind.

## Security notes

- Secrets only in `.env` / `.env.docker` / CI secret stores
- Rotate any credential that was exposed outside secret stores
- Tenant context must come from authenticated session (JWT), not `x-tenant-id`
- Do not use floating nginx tags (`latest` / `alpine` / `stable`)
