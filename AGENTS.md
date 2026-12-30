# Agent guide — Silky ERP

## Project intent

Silky ERP is a **greenfield** ERP inspired by Ever Gauzy architecture. Do **not** copy Gauzy source code into this repo.

Confirmed choices:

- Path **1B**: architecture-inspired rewrite
- Frontend: **React / Next.js**
- Phase 1: organization/RBAC, trading multi-step approval (`ApprovalRequest` + optional amount/role/user steps with ANY/ALL for PO/SO/transfer/returns/WO/subcontract/leave/OT/GL journal/sales+purchase invoices/credit+debit notes), HR lite (employees + baseSalary/pieceRate/commissionRate + SI/HF rates + attendance + punch import/device push GENERIC·ATTLOG·HIK_JSON + work-shift master lite + employee defaultShiftId + per-day shift roster + shift-report late/early/missing (payrollDeductAnomalies default off, effective-dated rule history, holidays + half-day proration → minute-rate gross deduct) + leave/OT via shared approval + natural-year leave balances FULL/MONTHLY accrual + year-end carryover + simple payroll with INACTIVE/termination eligibility + WO production hours + piece×DONE ops + commission% on productionPay + net after employee SI/HF + tenant payroll GL mapping + GL accrual + partial bank payout net→bank/1001), inventory (item `inspectionRequired` quality lite: inbound PENDING ATP hold → partial pass/fail with concession (remaining qty stays PENDING) → PASSED/FAILED/PARTIALLY_PASSED; item `serialTracked` serial lite: PO receive/adjust/WO·SCO FG inbound/stocktake plus register AVAILABLE → SO ship/WO·SCO component issue/adjust/stocktake minus/QI fail CONSUMED; purchase return voids AVAILABLE; sales return restores AVAILABLE; transfer relocates AVAILABLE warehouse), manufacturing lite (multi-level BOM LEAF/STOP_AT_MAKE + work centers/routings snapshotted on WO + op-report labor into WIP + PENDING ops gate FG complete + capacity APS lite FORWARD/BACKWARD+split + objective/optimizeBest heuristic + WC changeoverMinutes + FG→FG/`*` changeover matrix + kit-status/kit-lock/unlock/issue.requireKit + work-order issue/unissue/complete/WIP GL at firm PO price + subcontract lite (issue/unissue→WIP, receive FG+fee, linked DRAFT PO for AP only) + FG unitCost + ship COGS + optional SO-line peg + dueDate + manual/demand-driven MRP→DRAFT PO/DRAFT WO with WH-scoped open PO), purchase (PO receive optional landed cost allocated into received items' moving-average `unitCost`; PO/AP unchanged), sales, lite AR/AP + GL/tax deepen (finance module; create on sales/purchase panels; invoice/credit/debit/manual journal submit→approve; finance console aging/COA/journals/tax/periods soft-close + month-end P&L to 3103/year-end 3103→3104/cash-flow direct+indirect + cash-flow account mappings/doc FX lite + month-end FX revaluation (1122/2202 + foreign cash↔6603)/foreign cash dual-currency lines+balances/bank recon with multi-format CSV/TSV import + bidirectional partial match)
- Package manager: **pnpm**
- DB: Neon PostgreSQL + SQLite for fast local boot

## Read first

- `DESIGN.md` — visual contract (SAP-inspired); **read before creating or changing UI**
- `docs/ARCHITECTURE.md`
- `docs/BUSINESS_FLOWS.md` — end-to-end Mermaid status / cross-domain flows ([EN](docs/BUSINESS_FLOWS_EN.md))
- `docs/CODING_STANDARDS.md`
- `docs/NAMING_CONVENTIONS.md`
- `docs/UI_GUIDELINES.md`
- `docs/DEV_NOTES.md` — index; chapters under `docs/dev-notes/` (dependency floors / overrides / dual-DB pitfalls in §2–§4)
- `docs/DEPLOYMENT.md` — Docker compose; **nginx:1.30.9-alpine-slim** security pin
- `.cursor/rules/*`

## Hard rules

- Never commit secrets; never write real `DATABASE_URL` credentials into docs, samples, or chat responses.
- Prefer editing existing modules under `apps/api/src/modules/*` over inventing parallel structures. Trading / HR / manufacturing keep **facade + sub-services** under subdomain folders; Controllers / cross-module DI inject facades only. Do not re-grow god services or mega console clients — see `docs/CODING_STANDARDS.md`「可维护性」.
- Shared types go in `@silky/contracts`; env loading in `@silky/config`; entities in `@silky/database`; shared UI/API copy keys in `@silky/i18n` (Accept-Language, default `zh-CN`).
- Tenant isolation is mandatory on tenant-scoped data.
- UI follows `DESIGN.md` + Silky tokens in `@silky/ui` — avoid purple-gradient / generic AI aesthetics. Complex consoles use `*-panel.tsx` splits; keep route shells thin.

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

Phase 1 console covers org/RBAC, home ops dashboard, master soft-delete+restore (inventory partial-unique allows recreate same sku/code; item `inspectionRequired` quality lite hold→partial pass/fail (concession; remaining stays PENDING)→PASSED/FAILED/PARTIALLY_PASSED; item `serialTracked` serial lite receive/WO·SCO/stocktake plus→AVAILABLE / ship/WO·SCO issue/stocktake minus/QI fail→CONSUMED / PR void / SR restore / WO·SCO unissue·cancel restore + transfer relocates), approvals console (PO/SO/transfer/returns/WO/subcontract/leave/OT/GL journal/sales+purchase invoice/credit+debit note multi-step submit→approve + amount/role/user-matrix flow config), HR employees (baseSalary/pieceRate/commissionRate/SI-HF) + work-shift master/default shift/per-day roster/shift compare report (BUSINESS_TIMEZONE; overnight punch collection; payrollDeductAnomalies → gross deduct) + manual attendance + punch devices/token ingest (GENERIC·ATTLOG·HIK_JSON; ATTLOG naive = business-TZ wall clock) + leave balances (FULL/MONTHLY accrue + carryover) + leave/OT via shared approval + monthly payroll runs (payroll GL mapping UI; post→mapped expense/wages/social incl. piece/commission/SI-HF → partial net payout→bank/1001→PARTIALLY_PAID/PAID), manufacturing multi-level BOM (LEAF/STOP_AT_MAKE) + work centers/routings (WO op snapshot/report; all DONE before FG complete; capacity load+FORWARD/BACKWARD cross-day split APS lite + objective/optimizeBest heuristic; WC changeoverMinutes + FG→FG/`*` changeover matrix) + work orders (optional dueDate; kit-status + kit-lock/unlock + issue.requireKit; submit→approve→issue/unissue→complete, optional SO-line peg locked in-tx, WIP GL at firm PO price) + subcontract lite (submit→approve→issue/unissue→receive; linked DRAFT PO AP-only) + manual/demand-driven MRP→DRAFT PO/DRAFT WO (WH-scoped open PO; pegged then unpegged FG cover), warehouse bins (DEFAULT) + Lot master (`CLOSED` blocks moves) + lot codes on stock levels, PO/SO search + reverse receive/ship (FIFO or explicit bin/lot), returns, quotes→SO, purchase RFQ→PO, DRAFT SO shortage→linked PO, stocktake by bin+lot, stock transfer orders (submit→approve issue→in-transit→receive) + instant transfer, reorder suggestions (subtract open PO) → DRAFT PO, stock level filters / reserved ATP, adjust `reason`, sales price lists + customer credit limit on SO approve, lite AR/AP invoices (submit→approve→ISSUED) plus credit/debit notes on sales/purchase panels (optional tax rate; inclusive split), and finance console aging + tax rates + COA + journals (`entryDate`/submit→approve→POSTED/reverse) + month-end P&L to 3103 + year-end 3103→3104 + cash-flow direct+indirect + cash-flow category master + doc FX lite + FX revaluation (AR/AP + foreign cash) + foreign cash dual-currency balances + monthly soft period close + bank recon (multi-format CSV/TSV + bidirectional partial match) + open-doc payments. Details: `docs/DEV_NOTES.md` / `README.md`.
