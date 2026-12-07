# Agent guide — Silky ERP

## Project intent

Silky ERP is a **greenfield** ERP inspired by Ever Gauzy architecture. Do **not** copy Gauzy source code into this repo.

Confirmed choices:

- Path **1B**: architecture-inspired rewrite
- Frontend: **React / Next.js**
- Phase 1: organization/RBAC, HR lite (employees + manual attendance), inventory, purchase, sales, lite AR/AP + GL/tax prototype (finance module; create on sales/purchase panels; finance console aging/COA/journals/tax)
- Package manager: **pnpm**
- DB: Neon PostgreSQL + SQLite for fast local boot

## Read first

- `docs/ARCHITECTURE.md`
- `docs/CODING_STANDARDS.md`
- `docs/NAMING_CONVENTIONS.md`
- `docs/UI_GUIDELINES.md`
- `docs/DEV_NOTES.md` — dependency security floors, pnpm overrides, dual-DB pitfalls
- `docs/DEPLOYMENT.md` — Docker compose; **nginx:1.30.8-alpine** security pin
- `.cursor/rules/*`

## Hard rules

- Never commit secrets; never write real `DATABASE_URL` credentials into docs, samples, or chat responses.
- Prefer editing existing modules under `apps/api/src/modules/*` over inventing parallel structures. Trading domains keep **facade + sub-services**; Controllers / cross-module DI inject facades only.
- Shared types go in `@silky/contracts`; env loading in `@silky/config`; entities in `@silky/database`.
- Tenant isolation is mandatory on tenant-scoped data.
- UI follows Silky tokens in `@silky/ui` — avoid purple-gradient / generic AI aesthetics.

## Commands

```bash
pnpm install
pnpm dev:api          # Nest + TypeORM via SWC (not plain tsx)
pnpm dev:web
pnpm typecheck
pnpm test             # Vitest pure helpers in @silky/api
pnpm smoke:business   # API must be running (prefer DB_TYPE=sqlite on 127.0.0.1:3333)
```

Default `DB_TYPE=sqlite` (sql.js). For Neon, set `DB_TYPE=postgres` and `DATABASE_URL` in local `.env` only.

Phase 1 console covers org/RBAC, home ops dashboard, master soft-delete+restore, HR employees + manual attendance days, warehouse bins (DEFAULT) + Lot master (`CLOSED` blocks moves) + lot codes on stock levels, PO/SO search + reverse receive/ship (FIFO or explicit bin/lot), returns, quotes→SO, purchase RFQ→PO, DRAFT SO shortage→linked PO, stocktake by bin+lot, stock transfer orders (issue→in-transit→receive) + instant transfer, reorder suggestions (subtract open PO) → DRAFT PO, stock level filters / reserved ATP, adjust `reason`, sales price lists + customer credit limit on confirm, lite AR/AP invoices plus credit/debit notes on sales/purchase panels (optional tax rate; inclusive split), and finance console aging + tax rates + COA + journals + account balances + open-doc payments. Details: `docs/DEV_NOTES.md` / `README.md`.
