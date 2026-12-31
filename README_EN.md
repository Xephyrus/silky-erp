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

Phase 1 modules: **organization / RBAC**, **approvals** (trading/leave/OT/manual GL journal/sales+purchase invoice/credit+debit note multi-step approval with optional amount/role/user-matrix steps and ANY/ALL), **HR lite** (employee base/piece/commission + SI/HF + work-shift master/default shift/per-day roster + shift-report in `BUSINESS_TIMEZONE` with overnight punch collection + punch import/device push GENERIC·ATTLOG·HIK_JSON (ATTLOG naive times = business-TZ wall clock) + manual attendance + leave/OT via shared approval + natural-year leave FULL/MONTHLY + year-end carryover + simple payroll with net after SI/HF and partial bank payout), **inventory** (soft-delete partial-unique allows recreate same sku/code; item `inspectionRequired` quality lite: inbound hold→partial pass/fail with concession (remaining qty stays pending); `serialTracked` serial lite: receive/WO·SCO inbound/stocktake plus register→ship/stocktake minus/QI fail consume; PR voids; SR restores; transfer relocates), **manufacturing lite** (multi-level BOM LEAF/STOP_AT_MAKE + work centers/routings + capacity APS FORWARD/BACKWARD + `objective`/`optimizeBest` + changeover matrix + kit-status/kit-lock + issue/backflush/complete/scrap + subcontract lite (issue→WIP, receive FG+fee, linked DRAFT PO for AP only) + WIP GL 1403/1405 + FG unitCost/ship COGS + SO-line peg + MRP→DRAFT PO), **purchase**, **sales**, **lite AR/AP** plus a **GL/tax prototype**, with a home **ops dashboard**.

## Stack & versions

| Layer           | Technology                          | Version            |
| --------------- | ----------------------------------- | ------------------ |
| Runtime         | Node.js                             | 24.x               |
| Package manager | pnpm workspaces                     | 12.23.0            |
| API             | NestJS                              | 11.x               |
| ORM             | TypeORM                             | 0.3.31             |
| Database        | PostgreSQL / SQLite (sql.js)        | 18 / 1.17.x        |
| Web             | Next.js                             | 15.x               |
| UI              | React + Tailwind CSS                | 19.x / 4.x         |
| Language        | TypeScript                          | 5.8.x              |
| Validation      | class-validator / class-transformer | 0.14.x / 0.5.x     |
| Auth            | Passport + JWT                      | 0.7.x / 4.x        |
| i18n            | `@silky/i18n` (zh-CN / en-US)       | workspace          |
| Reverse proxy   | nginx                               | 1.30.9-alpine-slim |

## Docs

| Chinese (default)                                               | English                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------- |
| [Visual contract DESIGN.md](./DESIGN.md)                        | same file (ZH/EN sections)                                |
| [Architecture](docs/ARCHITECTURE.md)                            | [ARCHITECTURE_EN.md](docs/ARCHITECTURE_EN.md)             |
| [Business flows (Mermaid)](docs/BUSINESS_FLOWS.md)              | [BUSINESS_FLOWS_EN.md](docs/BUSINESS_FLOWS_EN.md)         |
| [Coding standards](docs/CODING_STANDARDS.md)                    | [CODING_STANDARDS_EN.md](docs/CODING_STANDARDS_EN.md)     |
| [Naming conventions](docs/NAMING_CONVENTIONS.md)                | [NAMING_CONVENTIONS_EN.md](docs/NAMING_CONVENTIONS_EN.md) |
| [UI guidelines](docs/UI_GUIDELINES.md)                          | [UI_GUIDELINES_EN.md](docs/UI_GUIDELINES_EN.md)           |
| [Secrets & env](docs/SECRETS.md)                                | [SECRETS_EN.md](docs/SECRETS_EN.md)                       |
| [Dev notes](docs/DEV_NOTES.md)                                  | [DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md)                   |
| [Docker deployment](docs/DEPLOYMENT.md)                         | [DEPLOYMENT_EN.md](docs/DEPLOYMENT_EN.md)                 |
| [Ops notes: Windows → Linux lite deployment](docs/OPS_NOTES.md) | —                                                         |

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
- **Responsive shell (Tailwind defaults)**: `≥ lg` (1024) keeps the fixed 240px aside; `< lg` uses an `@silky/ui` Sheet drawer + header hamburger (shared `ConsoleNavPanel`, same permission filter). `md` (768) controls content density (padding, stacked page header, hide email in the top bar). Wide tables keep horizontal scroll — no separate mobile app or list-card dual UI. See [docs/UI_GUIDELINES_EN.md](docs/UI_GUIDELINES_EN.md).
- Inventory, manufacturing, purchase, sales, finance, and HR are split into App Router sub-routes (e.g. `/inventory/masters`, `/finance/aging`); each module index redirects to the first page the current user may access. Sidebar entries are permission-filtered and deep links are guarded; overview, organization/RBAC, and approvals remain single-page views.
- Large business sections use a data-shell + domain-panel split (sales invoices/credit notes, inventory masters/stock, purchase orders/billing, manufacturing BOM/MRP/work orders/subcontract, finance aging/journals/bank/advances). The frontend API client lives under `apps/web/src/lib/api/` (`client` plus per-domain modules) with shared GET short-cache and 401 refresh behavior.
- The home operations dashboard shows six months of purchase/sales trends, approval stats, recent orders, actionable todos, and purchase/sales/inventory/finance summaries. Summary cards and quick links respect the user's permissions.
- The login page and console share light/dark theme state, persisted in browser `localStorage`; supported browsers reveal the new theme from the toggle's click position.
- Scrollbar colors follow the active theme. Semantic theme variables live in `packages/ui/src/styles/globals.css`.
- Stable loading placeholders and skeletons reduce page jumps while multiple API requests resolve.

### Performance & request dedupe

- Use the Neon `-pooler` host; node-postgres is configured with connect timeout, pool size, and TCP keepalive.
- A boot-time database ping warms the connection; development defaults to a 4-minute Neon keepalive to mitigate free-plan scale-to-zero. It consumes compute quota and can be disabled with `DB_KEEPALIVE_MINUTES=0`.
- Read-mostly lists (items, warehouses, customers, vendors, price lists, tax rates, GL accounts, roles, permissions, users, organizations) use an in-process TTL cache (5 minutes by default, **keyed by page** `p{page}:s{pageSize}`) with tenant-prefix invalidation on writes; boot warms permissions, common role/user pages (20 and 100), and the full organization list.
- `/auth/me` returns signed JWT claims without a DB query; `/users` and `/roles` page first, then project-join roles/permissions instead of hydrating 100+ permission relations.
- **Read-path list pagination**: hot trading/master lists return `{ data, meta }` (`page`/`pageSize`, default 20, max 100)—purchase/sales/inventory/manufacturing/HR/finance (including aging lines, journals, bank statements, GL balances) plus users/roles/price lists/tax rates/GL accounts/bank accounts/work shifts/punch devices/leave policies. Console tables page; dropdowns often dual-load (table 20 / options 100). Organization tree and the permission catalog stay unbounded (tree composition / checkbox UIs).
- The web client dedupes GETs for 2 seconds and clears that cache after writes; panel pagers request only the current page—full refresh is for first load and post-write sync.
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

| Domain                     | Capabilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Org / RBAC                 | Org tree (org/dept), role CRUD + permission overwrite, user provision/disable/org+role binding; system-role guards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Master data                | Item / warehouse / vendor / customer: CRUD, soft-delete, restore, `deletedOnly`; item category + safety/reorder; partner contact/address; **live-row** sku/WH/bin/lot uniqueness (soft-deleted codes may be recreated; restore colliding live row → 400); ref guards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Purchase                   | RFQ → DRAFT PO; multi-line PO; list search; DRAFT edit/delete; submit for approval → receive after approve / unreceive / cancel; receive may take optional base-currency freight/other charges allocated by receipt value (default) or quantity into the received items' moving-average `unitCost` (PO prices and AP amounts unchanged; no separate persisted landed-cost ledger; unreceive rolls back `unitCost` LIFO from per-receive cost layers including landed share, legacy rows without layers fall back to PO unit price only); independent purchase returns (optional PO link; cumulative quantity is capped by the source PO line's received quantity and uses its unit price; does not change received qty); AP bills after receive; debit notes after return; return `unreturn` reverses returned qty and restores stock/serials (linked PO keeps original inbound provenance)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Sales                      | Multi-line SO; list search; DRAFT edit/delete; shortage purchase → linked DRAFT PO; submit for approval (warehouse) → reserve on approve / ship / unship / cancel; quotes convert to DRAFT SO; independent sales returns (optional SO link; cumulative quantity is capped by the source SO line's shipped quantity and uses its unit price; does not change shipped qty; sales-return `unreceive` reverses received stock/serials); AR invoices after ship; credit notes after return; price lists (customer bind / default resolve) + customer credit limit (SO approve checks open AR and uninvoiced order exposure in a transaction)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Inventory                  | Warehouse bins (DEFAULT on create) + Lot master (item+code, ensure on inbound; `CLOSED`/`QUARANTINE`/`EXPIRED` and lots past `expiryDate` block stock moves/reservations; pickable lots use FEFO then FIFO) and level lot codes; levels by item+warehouse+bin+lot (on-hand / reserved / available); optional item `inspectionRequired` → **quality lite** (PENDING ATP hold after PO receive / WO complete / subcontract receive; decisions can be partial by quantity, pass releases / fail scraps and the undecided qty stays PENDING; concession counted separately; fully decided → PASSED/FAILED/PARTIALLY_PASSED; serials decided code by code with all held codes retained); optional `serialTracked` → **serial lite** (PO receive/positive adjust/WO·SCO FG inbound/stocktake plus → AVAILABLE; SO ship/negative adjust/stocktake minus/QI fail → CONSUMED; purchase return voids codes; SO-linked sales return restores AVAILABLE from that SO outbound; transfer relocates AVAILABLE warehouse; QI supports decision-layer `undo-pass`/`undo-fail`; stocktake supports `unpost` back to COUNTED; formal transfers support `unreceive`→`unissue` restoring original bin/lot serials; console has quality/serial pages); reorder suggestions (reorder point − available − open PO → DRAFT PO); stocktake by slice; manual adjust (**required `reason`**); formal transfers submit→approve then via system in-transit WH to dest DEFAULT; ship optional slice else FEFO/FIFO; movement ledger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Approvals                  | Shared `ApprovalRequest` plus optional multi-step flows per document type (amount threshold / approver role / explicit users; ANY or-sign · ALL countersign); hooks PO/SO/transfer/returns/WO/subcontract/leave/OT/manual GL journals/sales+purchase invoices/credit+debit notes; console **Approvals** inbox + flow config; final step activates docs; reject/cancel returns to DRAFT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Manufacturing (lite)       | Multi-level BOM (LEAF / STOP_AT_MAKE); work centers (daily capacity + `changeoverMinutes` + FG→FG/`*` matrix) + routings (WO op snapshot/report; FG complete requires all DONE; capacity APS FORWARD/BACKWARD + `objective`/`optimizeBest`; BACKWARD changeover lookup is chronological earlier→later; soft-deleted WC ops excluded from pack); work orders with optional `dueDate`/SO peg; `kit-status` shares free ATP across same-component lines + `kit-lock`/`kit-unlock` + `issue.requireKit`; COMPLETED clears leftover reservations; issue/complete posts WIP `1403`/`1405`; scrap writes off WIP `Dr 6401/Cr 1403` (`scrapedQuantity`, no FG inbound); **subcontract lite** (`subcontract_orders`: approve→linked DRAFT PO; issue OUTBOUND→WIP; receive FG+fee capitalize; linked PO blocks normal receive, AP invoice OK); MRP → DRAFT PO / make-parts → DRAFT WO; manufacturing is split into BOM, resources, routing, MRP, work-order, and subcontract routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Finance (lite + GL deepen) | Sales/purchase invoices / credit / debit notes: `DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_PAID→PAID` (submit→approve to issue); customer/vendor net-N `paymentTermsDays` stamps SI/PI `dueDate` on issue; aging buckets by days past due (console supports a historical as-of date; invoice create/draft edit can override `dueDate`); customer/vendor advances (2203/1123, post on create, apply to open SI/PI); sales invoices can be issued in segments for the un-invoiced shipped amount (one DRAFT/PENDING per SO at a time; receipts may select a bank, default debit 1001), while purchase bills segment on un-invoiced received qty (one DRAFT/PENDING per PO; payments may select a bank, default credit 1001); credit/debit notes keep one active document per return (CN refunds / DN settlements may select a bank, default 1001; note application posts historical FX differences to 6603 and can be reversed with GL reversal); payments and refunds do not touch stock or rewrite invoice totals; inclusive totals optional tax-rate split to net/tax; auto-post on approve-issue/pay; manual journal `entryDate` + submit→approve→post + reverse; monthly soft period close (blocks submit/post; reopen allowed; no P&L journal); month-end close REVENUE/EXPENSE→3103 current-year profit, year-end transfer to 3104 retained; cash-flow direct + indirect methods (account category master); doc FX lite (base currency + currency/rate, GL convert-to-base) + month-end FX revaluation (1122/2202 + foreign cash↔6603) + foreign cash dual-currency lines/balances; bank accounts + bidirectional partial statement matching (multi-format CSV/TSV file or paste); finance console AR/AP aging, advances, tax rates, COA, journals/month-end/year-end/cash-flow/balances, periods, and bank |
| HR (lite)                  | Employee master with optional `defaultShiftId`; work-shift master (new shifts default non-deducting; effective-dated penalty rule history) + holiday master (`hr_holidays`) + **per-day roster** (roster wins; explicit OFF; delete blocked while default/roster references remain) + shift-report (`BUSINESS_TIMEZONE` windows; overnight punch collection → late/early/missing; `payrollDeductAnomalies` (new shifts default off; enabling confirmed) deducts minutes from payroll gross; full leave days and registered holidays skipped; half-day leave `daySession=AM|PM` waives AM-late/PM-early only up to half expected minutes (excess remains billable) and bills missing punches at half expected (`FULL` proportional half-days still only prorate missing punches); compare clipped to employment dates and completed business days and resolves the rule version per work date); manual attendance; punch import + device push (GENERIC/ATTLOG/HIK_JSON; **ATTLOG naive = business-TZ wall clock**; save failures go to `errors`, not fake `skipped`); leave balances + leave/OT approval; monthly payroll with SI/HF net and partial payout (LIFO `payouts/:seq/reverse`; `unpost` can be followed by `post` with a fresh accrual journal); HR workflows are split into employee, attendance, shift, leave, and payroll routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Order lifecycle / stock:

- PO: RFQ `POST /purchase-rfqs` → send/accept → convert (DRAFT PO); or create PO (DRAFT) → `POST .../submit` → `POST /approval-requests/:id/approve` → `POST .../receive` (optional `.../unreceive`); returns submit→approve→`.../return` (optional `.../unreturn`); bills via `POST /purchase-invoices` → submit → approve → payments; debit notes via `POST /purchase-debit-notes` → submit → approve → payments
- SO: create (DRAFT) → (optional `POST .../purchase-orders` for shortage, then receive) → `POST .../submit` `{ warehouseId }` → approve (reserve) → `POST .../ship` (optional `.../unship`); returns submit→approve→`.../receive` (optional `.../unreceive`); invoices via `POST /sales-invoices` → submit → approve → payments; credit notes via `POST /sales-credit-notes` → submit → approve → payments
- Manufacturing: work centers `POST /work-centers` (optional changeover rules); routings `POST /routings`; BOM `POST /boms` → work order `POST /work-orders` (optional SO peg) → `POST .../submit` → approve → (optional `POST .../kit-lock`, `POST /capacity/schedule`) → (optional op report) → `POST .../issue` (optional `requireKit`) → `POST .../complete` (optional `backflush`) or `POST .../scrap` (optional `backflush`; WIP→expense, no FG inbound; optional `.../cancel`); subcontract `POST /subcontract-orders` → submit → approve (linked DRAFT PO) → `issue` → `receive` (optional `backflush`; linked PO blocks normal receive; AP invoice OK); MRP `POST /mrp/net-requirements` or `POST /mrp/demand-net-requirements` → `POST /mrp/purchase-orders` (buy) / `POST /mrp/work-orders` (make)
- Manufacturing serial/backflush rules: `serialTracked` components on WO/SCO `issue` require matching `serialNumbers`; stock is deducted from the exact bin/lot slice of the selected serials, and cancel restores those slices and serials. Work orders issued before serial-outbound records existed remain cancellable. Boolean inputs such as `backflush` / `requireKit` accept booleans or literal `"true"` / `"false"` strings and reject other values with 400 (`"false"` never triggers backflush); backflush rejects serial-tracked components. An issued SCO can be cancelled before receive: return stock, restore serials, reverse WIP, and cancel the linked DRAFT PO.
- Unissue and WIP cost snapshots: WO/SCO `unissue` reverses material WIP LIFO from per-issue `issuedWipLayers` cost batches, including explicit zero-cost layers. A zero-cost issue does not consume WIP when the purchase price later rises, and distinct-cost batches map to the quantities returned. Only legacy unsnapshotted quantities fall back to the current firm PO price. WO `kitLocked` keeps the kit-lock intent and re-reserves returned slices after unissue. Production columns are created by migration `1734320000000-ManufacturingIssueWipSnapshots`. WO complete/scrap and SCO receive also store per-event cost layers (`completedCostLayers`/`scrapedCostLayers`, migration `1734520000000-ManufacturingCostEventLayers`); `uncomplete`/`unscrap`/`unreceive` reverse layers LIFO, explicit zero-cost events are reversible, and legacy or beyond-coverage quantities are rejected.
- Approvals: `GET /approval-requests` → `POST .../approve|reject|cancel`; `GET/PUT /approval-flows/:documentType`
- Finance: periods `POST /accounting-periods/ensure-year` → `close`/`reopen`; manual journals `POST /gl/journals` (with `entryDate`) → `submit` → approve → `reverse`; month-end `POST /gl/month-end-close`; year-end `POST /gl/year-end-close`; FX revaluation `GET /gl/fx-exposure` → `POST /gl/fx-revaluation`; cash-flow `GET /gl/cash-flow?method=direct|indirect` + category master `GET/POST/PUT/DELETE /gl/cash-flow-mappings`; bank `POST /bank-accounts` → `POST /bank-statements` → `import` (multi-format CSV/TSV, `format=auto|signed|debit_credit`) → `match` (optional bidirectional partial `amount`) → `complete`
- HR: work shifts `POST /work-shifts` → employee `defaultShiftId` → (optional `PUT /shift-roster`) → punch import or `POST /punch-devices` + `device-ingest` → `GET /attendance/shift-report`; employees → leave policies/balances → leave/OT `submit` → `/approval-requests/:id/approve` → WO op report with `employeeId` → `POST /payroll-runs` → `recalculate`/`post` → `payout` → (optional `payouts/:seq/reverse` LIFO) → (optional `unpost`; `post` again posts a fresh accrual)
- `POST /api/v1/stock-adjustments` (signed qty + required `reason`; serial-tracked needs equal-length codes)
- `GET/POST /api/v1/stocktakes` (stocktake; serial lines need codes for |variance|; post writes ADJUSTMENT; `.../unpost` reverses to COUNTED)
- `GET /api/v1/quality-inspections`, `POST .../pass|fail|undo-pass|undo-fail` (quality lite; partial quantity decisions and concession acceptance; fail scraps and consumes only the serials selected for that decision; undo reverses decision layers LIFO)
- `GET /api/v1/serial-numbers` (read-only serial ledger)
- `GET/POST /api/v1/stock-transfer-orders` (formal transfer docs; submit→approve issue / receive / unreceive / unissue / cancel; tracked lines relocate codes and restore original bin/lot on reverse)
- `POST /api/v1/stock-transfers` (instant transfer wrapper)
- `GET /api/v1/stock-reorder-suggestions` (reorder suggestions; optional `warehouseId`)
- `GET /api/v1/stock-levels?itemId&warehouseId`, `GET /api/v1/stock-movements?...`

See [docs/DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md) (chapters under `docs/dev-notes-en/`) for API memo, domain service split, and pitfalls.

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

Admin routes live under `apps/web/src/app/(console)/`: inventory, manufacturing, purchase, sales, finance, and HR each have a module index and focused child routes, with domain components reused from `apps/web/src/features/<domain>/`. Sidebar entries and deep-link guards use session permissions. Shared page components live in `apps/web/src/components`; reusable primitives and theme tokens live in `packages/ui`.

## Docker

```bash
cp .env.docker.example .env.docker   # fill secrets locally — never commit
docker compose --env-file .env.docker up --build
# http://localhost:8080  → nginx → web + /api/*
```

Reverse proxy is pinned to **`nginx:1.30.9-alpine-slim`** (CVE-2026-137663+ / prior 1.30.8 fixes). Details: [docs/DEPLOYMENT_EN.md](docs/DEPLOYMENT_EN.md).

CI: `.github/workflows/ci.yml` (typecheck, test, npmjs audit, web build, Docker image builds + nginx version assert).

### Deployment and operations

- **Self-hosted Docker**: `api` + `web` + `nginx`; only nginx port 80 is public — never expose 3333/3000 directly.
- **Aliyun lite 2C2G**: build `*:lite` images locally/CI and upload them; `scripts/aliyun-lite-upload.ps1` supports `-SkipImageUpload -SkipLoadImages` for text-only config updates. See [Aliyun lite deployment](docs/DEPLOYMENT_ALIYUN_LITE.md).
- **Netlify frontend + Aliyun backend**: `netlify.toml` proxies same-origin `/api/*` to Aliyun nginx port 80, so the HTTPS browser only talks to `/api/v1` on its own origin. No need to expose 3333/3000 or rebuild the backend image. Login readiness checks at most 3 times (no infinite polling).
- **Reusable ops/troubleshooting notes**: [OPS_NOTES.md](docs/OPS_NOTES.md) (Windows→Linux line endings/paths, Compose `$` interpolation, unhealthy containers, seed/bootstrap, Netlify proxy).

## License

This project is released under the [MIT License](./LICENSE), Copyright (c) 2026 Silky ERP contributors.

You may use, modify, distribute, and commercially use this project, provided that the copyright and permission notices are retained in copies or substantial portions of the software. The software is provided "as is", without warranty of any kind.

## Security notes

- Secrets only in `.env` / `.env.docker` / CI secret stores
- Rotate any credential that was exposed outside secret stores
- Tenant context must come from authenticated session (JWT), not `x-tenant-id`
- Do not use floating nginx tags (`latest` / `alpine` / `stable`)
