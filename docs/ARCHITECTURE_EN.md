# Silky ERP Architecture

> [中文](./ARCHITECTURE.md) · English

Inspired by [Ever Gauzy](https://github.com/ever-co/ever-gauzy) patterns (multi-tenant, CQRS, modular API), implemented as a **greenfield** codebase. Do **not** copy Gauzy source; AGPL does not apply to original Silky code.

## Goals

- Multi-tenant ERP for organization / RBAC, inventory, purchase, and sales (phase 1)
- Fast local boot with SQLite; shared Neon PostgreSQL for team / staging / production
- Strict separation of contracts, domain, API, and UI

## Stack

| Layer | Choice |
| --- | --- |
| Monorepo | pnpm workspaces + Nx |
| Runtime | Node.js 24.x |
| API | NestJS + CQRS (reserved) |
| ORM | TypeORM |
| DB | Neon PostgreSQL (primary) + sql.js/SQLite (local fast start, no native build) |
| API runtime (dev) | Node + `@swc-node/register` (legacy decorators for Nest/TypeORM) |
| Web | Next.js (App Router) + React + TypeScript |
| UI kit | Tailwind CSS + shadcn/ui primitives under `@silky/ui` |
| Auth | JWT + refresh; role / permission guards |
| Tenancy | Shared schema + `tenantId` on tenant-bound rows |

## Repository layout

```text
silky-erp/
├── apps/
│   ├── api/                 # NestJS HTTP API
│   └── web/                 # Next.js admin SPA shell
├── packages/
│   ├── contracts/           # Shared DTO / API types (@silky/contracts)
│   ├── common/              # Enums, errors, pure utils (@silky/common)
│   ├── config/              # Env schema & loaders (@silky/config)
│   ├── database/            # Entities, migrations, DataSource (@silky/database)
│   └── ui/                  # Shared React components / tokens (@silky/ui)
├── docs/                    # Architecture & norms (Chinese default, *_EN.md English)
├── .cursor/rules/           # Agent-enforced project rules
├── .env.example             # Public env template only
└── AGENTS.md
```

## Logical layers

```mermaid
flowchart TB
  subgraph clients [ClientLayer]
    Web[apps/web]
  end
  subgraph api [ApiLayer]
    Controllers[Controllers]
    Guards[AuthTenantGuards]
    CQRS[CommandsQueries]
    Services[DomainServices]
  end
  subgraph data [DataLayer]
    Entities[TypeORMEntities]
    Neon[(NeonPostgreSQL)]
    Sqlite[(SQLiteLocal)]
  end
  Web -->|REST_JSON| Controllers
  Controllers --> Guards --> CQRS --> Services --> Entities
  Entities --> Neon
  Entities --> Sqlite
```

## Multi-tenancy

- Model: **shared schema** with mandatory `tenantId` (Gauzy-style `TenantBaseEntity` idea).
- Resolve tenant from authenticated session / JWT claims — never trust a raw client `tenantId` alone.
- Every tenant-scoped repository query must filter by `RequestContext.tenantId`.
- Cross-tenant access is a hard failure (403), not silent empty results.

## API module map (phase 1)

| Module | Responsibility |
| --- | --- |
| `identity` | Users, credentials, JWT issue/refresh |
| `organization` | Tenants, orgs + departments (same tree `type`: `ORGANIZATION` / `DEPARTMENT`) |
| `rbac` | Role CRUD, permission catalog/overwrite, user–role binding (system-role guards) |
| `inventory` | Item/warehouse/bin/lot master (soft-delete + restore; creating a warehouse seeds DEFAULT bin), levels sliced by item+warehouse+bin+lot (on-hand / reserved / available), reorder suggestions (reorder point − open PO), stocktake, manual adjust (required `reason`), transfer orders (DRAFT→issue→receive) + instant transfer wrapper, movement ledger |
| `purchase` | Vendors (soft-delete + restore), purchase RFQs (convert → DRAFT PO), PO search (optional `salesOrderId`), submit / receive / unreceive / cancel, purchase returns |
| `sales` | Customers (soft-delete + restore), price lists, SO search, DRAFT shortage → linked PO, confirm (ATP reserve + credit limit) / ship / unship / cancel, quotes, sales returns |
| `finance` | Lite AR/AP: sales invoices + payments, purchase invoices + payments; return credit/debit notes + refunds; AR/AP aging by issuedAt (credit/debit note open amounts signed negative into net); Phase-lite GL/tax prototype (COA + double-entry journals + tax rates; inclusive invoice split to net/tax; auto-post on issue/pay; finance console accounts/journals/balances; create invoices still on sales/purchase panels) |
| `hr` | Phase-lite HR: employee master (org link, optional user link, soft-delete/restore) + manual attendance day records (unique per employee+date; PRESENT/ABSENT/HALF_DAY/REMOTE); no leave, punch clocks, or payroll |
| `dashboard` | Ops summary: open PO/SO counts, reorder suggestion count, AR/AP open totals (read-only) |

The four trading domains use a **facade + sub-services** pattern: Controllers / cross-module DI inject only `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService`; logic lives in peer sub-services (e.g. `StockEngineService`, `SalesOrderService`, `ArDocumentService`, `PurchaseOrderService`). Smaller `hr` / GL pieces stay as focused services beside the finance facade.

Later modules plug in as Nest modules under the same patterns.

## Phase 1 domain notes (summary)

- Master soft-delete uses TypeORM `softRemove` / `recover`; `isActive` means enabled, not deleted; `?deletedOnly=true` lists removed rows.
- Every stock change writes `stock_movements`; manual adjust / stocktake post set `reason` or `referenceType=stocktake` (receive/ship/reverse usually leave `reason` `null`; transfer orders may copy doc `reason`, `referenceType=stock_transfer`).
- Stock level unique key: `tenantId + itemId + warehouseId + binId + lotCode` (empty `lotCode` = unlotted). Non-empty lots have a Lot master keyed by `(tenantId, itemId, code)`; inbound ensures the master; **`CLOSED` lots cannot be used for inbound/outbound/FIFO/reserve**. Inbound defaults to DEFAULT bin; outbound without a slice depletes FIFO by `createdAt` across bins/lots (skipping CLOSED); reservations allocate the same way.
- Formal transfer orders: `DRAFT→ISSUED→PARTIALLY_RECEIVED|RECEIVED`; issue FIFO from source into system `IN_TRANSIT` warehouse (same lots), receive from transit into destination DEFAULT; DRAFT does not reserve; transit warehouse cannot be used for SO/PO fulfillment; `POST /stock-transfers` remains an instant wrapper (via transit inside the transaction).
- Reorder suggestions: active items with `reorderPoint` where `available + open PO unreceived` is below reorder point; default tenant-wide ATP (excluding in-transit WH) plus `SUBMITTED`/`PARTIALLY_RECEIVED` open qty; `suggestedQuantity = reorderPoint - projectedAvailable`; Web can create a DRAFT PO from selected rows.
- SO confirm reserves by warehouse (FIFO onto slices); available = on-hand − reserved; ship releases reservation then outbound (optional bin+lot, else FIFO).
- PO/SO support per-line partial receive/ship; reverse flows reduce received/shipped qty and post opposite movements; independent returns do not change source received/shipped qty.
- Sales quotes convert to DRAFT SO; purchase RFQs convert to DRAFT PO; DRAFT SO can generate linked DRAFT POs from warehouse ATP shortage (one SO → many POs; receive before confirm); sales invoices can be issued in segments for the un-invoiced shipped amount (one draft per SO at a time), while purchase bills / credit / debit notes allow one active document per source; credit/debit notes allow one active document per return; payments and refunds do not touch stock or rewrite invoice totals.
- Read-mostly reference lists use an in-process TTL cache with tenant-prefix invalidation on writes; auth/user/role lists use projected queries, `/auth/me` returns JWT claims, the web client dedupes GETs, purchase/sales pagination requests only the current page, and Neon uses a `-pooler` host warmed during boot.
- Permission changes require refresh / re-login to update JWT claims (no force re-issue in this phase).

## Request flow

1. Guard: JWT → user, roles, tenant
2. Pipe: DTO validation (`class-validator` / Zod at edges)
3. Command or Query handler (CQRS)
4. Domain service + TypeORM repository
5. Map to `@silky/contracts` response shapes

## Database modes

| Mode | When | Driver |
| --- | --- | --- |
| `sqlite` | Default local `pnpm dev:api` for fast cold start | `sql.js` (WASM SQLite) |
| `postgres` | Neon / staging / production | `pg` + SSL |

Switch with `DB_TYPE=sqlite|postgres`. Connection secrets live only in `.env` (never committed).

## Configuration & secrets

- Load via `@silky/config` with validated env schema.
- `.env.example` documents keys with placeholders.
- Real Neon URLs / passwords stay in local `.env` / CI secrets.
- Rotate any credential that was ever pasted into chat or tickets.

## Non-goals (phase 1)

- Electron / desktop timer apps
- Full Gauzy feature parity
- MikroORM dual-ORM layer
- Schema-per-tenant or DB-per-tenant
