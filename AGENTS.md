# Agent guide — Silky ERP

## Project intent

Silky ERP is a **greenfield** ERP inspired by Ever Gauzy architecture. Do **not** copy Gauzy source code into this repo.

Confirmed choices:

- Path **1B**: architecture-inspired rewrite
- Frontend: **React / Next.js**
- Phase 1: organization/RBAC, trading multi-step approval (`ApprovalRequest` + optional amount/role steps for PO/SO/transfer/returns/WO/leave/OT), HR lite (employees + baseSalary + attendance + leave/OT via shared approval + natural-year leave balances + simple payroll with INACTIVE/termination eligibility + GL accrual on post + bank payout 2211→1001), inventory, manufacturing lite (multi-level BOM LEAF/STOP_AT_MAKE + work centers/routings snapshotted on WO + op-report labor into WIP + PENDING ops gate FG complete + work-order issue/complete/WIP GL at firm PO price + FG unitCost + ship COGS + optional SO-line peg + manual/demand-driven MRP→DRAFT PO with WH-scoped open PO), purchase, sales, lite AR/AP + GL/tax deepen (finance module; create on sales/purchase panels; finance console aging/COA/journals/tax/periods soft-close + month-end/year-end P&L to 3103/cash-flow lite/bank recon with CSV file-or-paste import + bidirectional partial match)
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
- Shared types go in `@silky/contracts`; env loading in `@silky/config`; entities in `@silky/database`; shared UI/API copy keys in `@silky/i18n` (Accept-Language, default `zh-CN`).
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

Phase 1 console covers org/RBAC, home ops dashboard, master soft-delete+restore, approvals console (PO/SO/transfer/returns/WO/leave/OT multi-step submit→approve + amount/role flow config), HR employees (baseSalary) + manual attendance + leave balances + leave/OT via shared approval + monthly payroll runs (post→GL accrual Dr 6602/Cr 2211 → payout Dr 2211/Cr 1001→PAID), manufacturing multi-level BOM (LEAF/STOP_AT_MAKE) + work centers/routings (WO op snapshot/report; all DONE before FG complete) + work orders (submit→approve→issue→complete, optional SO-line peg locked in-tx, WIP GL at firm PO price) + manual/demand-driven MRP→DRAFT PO (WH-scoped open PO; pegged then unpegged FG cover), warehouse bins (DEFAULT) + Lot master (`CLOSED` blocks moves) + lot codes on stock levels, PO/SO search + reverse receive/ship (FIFO or explicit bin/lot), returns, quotes→SO, purchase RFQ→PO, DRAFT SO shortage→linked PO, stocktake by bin+lot, stock transfer orders (submit→approve issue→in-transit→receive) + instant transfer, reorder suggestions (subtract open PO) → DRAFT PO, stock level filters / reserved ATP, adjust `reason`, sales price lists + customer credit limit on SO approve, lite AR/AP invoices plus credit/debit notes on sales/purchase panels (optional tax rate; inclusive split), and finance console aging + tax rates + COA + journals (`entryDate`/reverse) + month-end/year-end P&L close + cash-flow lite + account balances + monthly soft period close + bank recon (CSV file/paste + bidirectional partial match) + open-doc payments. Details: `docs/DEV_NOTES.md` / `README.md`.
