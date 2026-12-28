# Silky ERP Architecture

> [中文](./ARCHITECTURE.md) · English

Inspired by [Ever Gauzy](https://github.com/ever-co/ever-gauzy) patterns (multi-tenant, CQRS, modular API), implemented as a **greenfield** codebase. Do **not** copy Gauzy source; AGPL does not apply to original Silky code.

End-to-end statuses and cross-domain links: [Business flows (Mermaid)](./BUSINESS_FLOWS_EN.md).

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
│   ├── i18n/                # zh-CN/en catalogs + t()/resolveLocale (@silky/i18n)
│   ├── config/              # Env schema & loaders (@silky/config)
│   ├── database/            # Entities, Postgres migrations, DataSource (@silky/database)
│   └── ui/                  # Shared React components / tokens (@silky/ui)
├── docs/                    # Architecture & norms (Chinese default, *_EN.md English)
├── .cursor/rules/           # Agent-enforced project rules
├── .env.example             # Public env template only
└── AGENTS.md
```

## Web routes and access control

- Admin routes are organized by domain under `apps/web/src/app/(console)/`. Inventory, manufacturing, purchase, sales, finance, and HR use focused child routes; each module index redirects to the first page accessible to the current user.
- Reusable domain components live in `apps/web/src/features/<domain>/`; route pages compose the relevant business views. Cross-domain page components live in `apps/web/src/components`, while shared primitives and theme tokens live in `packages/ui`.
- `CONSOLE_NAV` declares backend permission codes for navigation entries. The sidebar filters entries by session permissions, while `ConsoleAccessGate` checks deep links and redirects unauthorized users to an accessible page. Overview, organization/RBAC, and approvals remain single-page views.
- The home operations dashboard summarizes six months of purchase/sales trends, approval status, recent orders, actionable todos, and purchase/sales/inventory/finance metrics; summary cards and quick links respect session permissions.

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
| `inventory` | Item/warehouse/bin/lot master (soft-delete + restore; creating a warehouse seeds DEFAULT bin; optional item `inspectionRequired` / `serialTracked`), levels sliced by item+warehouse+bin+lot (on-hand / reserved / available), **quality lite** (PENDING holds ATP after inbound; pass releases / fail scraps outbound), **serial lite** (receive/positive adjust/WO·SCO FG inbound/stocktake plus → AVAILABLE; ship/negative adjust/stocktake minus/QI fail → CONSUMED; purchase return voids AVAILABLE; sales return restores AVAILABLE; transfer relocates AVAILABLE warehouse), reorder suggestions (reorder point − open PO), stocktake, manual adjust (required `reason`), transfer orders (DRAFT→submit approval→issue→receive) + instant transfer wrapper, movement ledger |
| `purchase` | Vendors (soft-delete + restore), purchase RFQs (convert → DRAFT PO), PO search (optional `salesOrderId`), submit-for-approval / receive / unreceive / cancel, purchase returns |
| `sales` | Customers (soft-delete + restore), price lists, SO search, DRAFT shortage → linked PO, submit-for-approval then confirm (ATP reserve + credit limit) / ship / unship / cancel, quotes, sales returns |
| `approval` | Shared approvals: `ApprovalRequest` plus optional multi-step flows per document type (`amountMin`, approver role); one PENDING per document; final step runs activate side effects; hooks PO/SO/transfer/purchase return/sales return/work order/subcontract order/leave/OT |
| `finance` | Lite AR/AP: sales invoices + payments, purchase invoices + payments; customer/vendor `paymentTermsDays` stamps SI/PI `dueDate` on issue; customer/vendor advances (2203/1123, post on create, apply to issued SI/PI); return credit/debit notes + refunds; doc FX lite (tenant base currency + invoice/credit-debit `currency`·`exchangeRate`, issue/pay convert to base for GL) + month-end FX revaluation (open AR/AP + foreign cash↔6603); foreign cash dual-currency lines/balances; AR/AP aging by days past due (fallback issuedAt; credit/debit note open amounts signed negative into net); Phase-lite GL/tax (COA + journals + tax rates; auto-post on issue/pay; `entryDate`/reverse; monthly soft period close; month-end P&L into 3103 current-year profit, year-end transfer to 3104 retained earnings; cash-flow direct + indirect methods (account→section master); bank accounts + bidirectional partial statement matching + amount/date suggestions with one-click confirm + multi-format CSV/TSV; AP invoice-line three-way match lite (vs PO received qty/price + tenant tolerances); finance console accounts/journals/balances/periods/month-end/year-end/cash-flow/bank/advances; create invoices still on sales/purchase panels) |
| `hr` | Phase-lite HR: employee master (org link, optional user link, `baseSalary`/`pieceRate`/`commissionRate`/`contributionBase` + SI/HF rates, optional `defaultShiftId`, soft-delete/restore) + work-shift master lite (`work_shifts`: HH:mm window/grace/weekday mask) + manual attendance day records + leave/OT via shared `ApprovalRequest` (DRAFT→SUBMITTED+PENDING→APPROVED; reject/cancel-pending→DRAFT; cancel APPROVED) + natural-year leave balances (policy FULL/MONTHLY accrual + `carryoverMaxDays` year-end carryover; employee override of annual days; consume on final approve, release on cancel; UNPAID skipped) + monthly payroll (base + OT 1.5× + WO production hours 1.0× + piece×DONE ops + commission% on productionPay − unpaid leave; employee SI/HF → net; `post` uses tenant payroll GL mapping for expense/wages/social payable→POSTED; `payout` clears net via mapped wages payable→bank/1001); punch import + device registry/token push (GENERIC/ATTLOG/HIK_JSON → `punch_events` → PRESENT when no day record) + per-day shift roster (`shift_roster_entries`, preferred over defaultShiftId) + shift compare report (roster/default; BUSINESS_TIMEZONE windows; overnight punch collection → late/early/missing; no payroll auto-deduct); no SDK/biometrics or per-employee bank files |
| `manufacturing` | Phase-lite manufacturing: multi-level BOM (components may be active-BOM subassemblies; `explosionMode` default LEAF flatten, optional STOP_AT_MAKE stops on stocked make-parts) + work centers/routings (active FG routing + labor rate snapshotted onto WOs; op report actual minutes×WC rate `Dr 1403/Cr 2211`; optional employee → payroll production hours; FG complete requires all operations DONE; capacity load+FORWARD/BACKWARD cross-day split APS lite + `objective`/`optimizeBest`; WC `changeoverMinutes` + `changeover-rules` FG→FG/`*` matrix) + work orders (optional `dueDate`; `GET .../kit-status` kit check; `kit-lock`/`kit-unlock` reserve/release; `issue.requireKit` blocks issue when short; DRAFT→submit approval→release→issue outbound→complete inbound or scrap; optional `backflush` on complete/scrap; issue/complete posts WIP `1403` / FG `1405`; scrap writes off WIP `Dr 6401/Cr 1403` (`scrapedQuantity`, no FG inbound)) + **subcontract lite** (`subcontract_orders`: BOM issue→WIP; receive FG + processing fee capitalize; optional receive `backflush`; linked DRAFT PO for AP only, normal receive blocked) + MRP (manual FG demand; or warehouse demand from open WO/SO → net → DRAFT PO / make-parts → DRAFT WO; LEAF explode level-nets intermediates against available / open PO / planned WO FG remaining incl. DRAFT before cascading); stock via `InventoryService` |
| `dashboard` | Ops dashboard: open PO/SO counts, reorder suggestions, open AR/AP amounts and counts, six-month purchase/sales trends, approval status, recent orders, and permission-aware todos (read-only) |

### Facade + sub-services (maintainability hard rule)

Trading domains plus manufacturing/HR use **facade + sub-services**: Controllers / cross-module DI inject only `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService` (and HR/manufacturing facades); logic lives in peer services (e.g. `StockQueryService` / `StockEngineService`, `QualityInspectionService`, `SerialNumberService`, `SalesOrderService` + `SalesOrderFulfillmentService`, `ArInvoiceService` / `ApInvoiceService`, `PurchaseOrderFulfillmentService`). `manufacturing`: `ManufacturingService` → BOM/WC/Routing (`resources/`) + WO peers (`wo/`) + subcontract peers (`sco/`) + `MrpService`. `hr`: `HrService` → employees / punch / shifts / leave / payroll folders. `finance` also exports peer `GlService` (thin facade → Coa/Journal/DocumentPosting/CloseFx/CashFlow), `AccountingPeriodService`, `BankReconService` (thin facade → Account/Statement); sources under `ar-ap/` `gl/` `bank/` `periods/` (root keeps module + AR/AP facade); HTTP is split across sibling controllers with unchanged paths.

**Why**: avoid thousand-line god files and tangled duties so review, defect localization, and subdomain evolution stay routine. Prefer new peer services or UI panels, then export via the facade — **do not** shove logic back into the facade or a mega `*-client` / `*Console`. Pure math lives in `*.util.ts` with Vitest. Normative rules: [`CODING_STANDARDS_EN.md`](./CODING_STANDARDS_EN.md) (“Maintainability”); facade table: [`DEV_NOTES_EN.md`](./DEV_NOTES_EN.md).

Later modules plug in as Nest modules under the same patterns.

## Phase 1 domain notes (summary)

- Master soft-delete uses TypeORM `softRemove` / `recover`; `isActive` means enabled, not deleted; `?deletedOnly=true` lists removed rows. Inventory masters (item/warehouse/bin/lot) use partial unique indexes (`deleted_at IS NULL` only), so soft-deleted sku/code can be recreated.
- Every stock change writes `stock_movements`; manual adjust / stocktake post set `reason` or `referenceType=stocktake` (receive/ship/reverse usually leave `reason` `null`; transfer orders may copy doc `reason`, `referenceType=stock_transfer`).
- Stock level unique key: `tenantId + itemId + warehouseId + binId + lotCode` (empty `lotCode` = unlotted). Non-empty lots have a Lot master keyed by `(tenantId, itemId, code)`; inbound ensures the master; **`CLOSED` lots cannot be used for inbound/outbound/FIFO/reserve**. Inbound defaults to DEFAULT bin; outbound without a slice depletes FIFO by `createdAt` across bins/lots (skipping CLOSED); reservations allocate the same way. When item `inspectionRequired`, PO receive / WO complete / subcontract receive inbound creates a `quality_inspections` row (`PENDING`) and reserves equal ATP; `pass` releases, `fail` releases then OUTBOUND scrap; PENDING QI blocks PO `unreceive`. When item `serialTracked`, PO receive / positive adjust / WO complete / subcontract receive / stocktake plus registers `serial_numbers` (`AVAILABLE`, tenant-unique codes); SO ship / negative adjust / stocktake minus / QI fail → `CONSUMED`; purchase return voids AVAILABLE; sales-return receive restores `AVAILABLE` (linked SO must match outbound source); WH transfer relocates warehouse on issue→transit→receive while staying `AVAILABLE`; reverses require original codes.
- Formal transfer orders: `DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_RECEIVED|RECEIVED`; approve FIFO from source into system `IN_TRANSIT` warehouse (same lots), receive from transit into destination DEFAULT; DRAFT/pending do not reserve; transit warehouse cannot be used for SO/PO fulfillment; `POST /stock-transfers` remains an instant wrapper (via transit inside the transaction).
- Trading approval: PO/SO/transfer/purchase return/sales return/work order/subcontract order `DRAFT→PENDING_APPROVAL` (creates `ApprovalRequest`, optional multi-step flow); amount snapshotted at submit; steps filtered by `amountMin`; final approve activates (PO/PR `SUBMITTED`, SO/SR `CONFIRMED` + side effects, transfer `ISSUED`, WO/subcontract `RELEASED` and subcontract creates a linked DRAFT PO); reject/cancel pending returns to `DRAFT`. Leave/OT: domain status stays `SUBMITTED` with a PENDING `ApprovalRequest` (no amount threshold; optional role/user steps); final approve sets `APPROVED` and consumes leave balance; reject/cancel pending returns to `DRAFT`; cancel of APPROVED stays on HR domain (balance release + payroll lock). Finance: manual GL journals `DRAFT→PENDING_APPROVAL→POSTED` (manual-only submit; system journals still post internally); sales/purchase invoices `DRAFT→PENDING_APPROVAL→ISSUED` (tax split + post on approve). Steps support or-sign (ANY) / countersign (ALL) across multiple roles and explicit users (user matrix).
- Reorder suggestions: active items with `reorderPoint` where `available + open PO unreceived` is below reorder point; default tenant-wide ATP (excluding in-transit WH) plus `DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED` open qty (warehouse-scoped counts only POs locked to that WH); `suggestedQuantity = reorderPoint - projectedAvailable`; Web can create a DRAFT PO from selected rows.
- SO approve/confirm reserves by warehouse (FIFO onto slices); available = on-hand − reserved; ship releases reservation then outbound (optional bin+lot, else FIFO); ship posts `Dr 6402 / Cr 1405` at item `unitCost` (`sales_order_ship`); unship reverses (`sales_order_unship`; skipped when `unitCost`≤0).
- PO/SO support per-line partial receive/ship; reverse flows reduce received/shipped qty and post opposite movements; independent returns do not change source received/shipped qty.
- Sales quotes convert to DRAFT SO; purchase RFQs convert to DRAFT PO; DRAFT SO can generate linked DRAFT POs from warehouse ATP shortage (one SO → many POs; receive before confirm); sales invoices can be issued in segments for the un-invoiced shipped amount (one DRAFT/PENDING per SO at a time), while purchase bills segment on un-invoiced received qty (one DRAFT/PENDING per PO; payments may select a bank account, default credit 1001); credit/debit notes allow one active document per return; issued CN/DN may `apply` onto same-partner same-currency open SI/PI (partial; bumps both `paidAmount`; no GL); payments and refunds do not touch stock or rewrite invoice totals.
- Read-mostly reference lists use an in-process TTL cache (page-keyed, tenant-prefix invalidation on writes); auth/user/role lists page then project-join relations; `/auth/me` returns JWT claims; hot lists share `{ data, meta }` pagination (default 20, max 100; console tables page, dropdowns often dual-load 20/100). The web client dedupes GETs; panel pagers request only the current page. Neon uses a `-pooler` host warmed during boot.
- Permission changes require refresh / re-login to update JWT claims (no force re-issue in this phase).
- Manufacturing: at most one active BOM per finished good (locks FG row on activate); multi-level BOMs allowed (cycle check on save); `explosionMode`=`LEAF` (default: WO/MRP flatten to items without an active BOM) or `STOP_AT_MAKE` (stop on make-parts with an active BOM; typically child WO complete then parent issues that stock); issue `OUTBOUND` / complete `INBOUND` with `referenceType=work_order`; remaining open = `planned−completed−scraped`; complete/scrap require issued coverage of `required * accountedAfter/planned`; scrap `POST .../scrap` writes off WIP `Dr 6401/Cr 1403` (`work_order_scrap`, no FG inbound) and records `scrapedQuantity`; issue capitalizes at last firm PO unit price (`SUBMITTED`/`PARTIALLY_RECEIVED`/`RECEIVED`) `Dr 1403 / Cr 6401` (`sourceType=work_order_issue`; missing positive price → 0 material WIP for that qty); complete releases WIP proportionally `Dr 1405 / Cr 1403` (`work_order_complete`; backflush issues then completes) and blends FG `unitCost` for ship COGS; work centers carry daily capacity minutes and `GET /capacity/load` reports PENDING op planned minutes on firm WOs vs capacity×horizon; `POST /capacity/schedule` supports `mode=FORWARD|BACKWARD` + `allowSplit` + `objective`/`optimizeBest` writing `scheduledDate`/`scheduled_segments` (BACKWARD anchors on WO `dueDate`; same-WO sequence precedence; WO order by due date / min changeover or best-of-three heuristic), `GET /capacity/calendar` shows per-day `minutesOnDay`; schedule applies WC changeover matrix (FG→FG/`*`, fallback `changeoverMinutes`) between consecutive different WOs; `GET /work-orders/:id/kit-status` compares free ATP + line reserved vs remaining; `POST .../kit-lock|kit-unlock` warehouse FIFO reserve/release; `issue.requireKit` returns 400 when not kit-ready; issue releases reservation then outbound; MRP supports manual FG explode or warehouse demand from open WO remaining issue + open SO unshipped (BOM explode when active; when both sources are on, pegged firm WOs cover their SO line first, then unpegged same-warehouse FG WO `planned−completed` covers remaining SO before explode to avoid double-counting components); LEAF explode level-nets intermediates against available + open PO + firm WO unfinished FG before cascading leaves; STOP_AT_MAKE stop rows still net at the final available/PO pass; then nets against available + open PO (includes DRAFT/PENDING_APPROVAL/SUBMITTED/PARTIALLY_RECEIVED for this warehouse only — not unassigned), and can create a DRAFT PO stamped with the planning warehouse (skips lines with an active BOM); work orders may peg a sales line (`salesOrderId`+`salesOrderLineId`); cancel DRAFT/RELEASED when no issue/complete (pending cancel reverts via approval); **subcontract lite**: `subcontract_orders` explode FG BOM as LEAF; submit→approve→`RELEASED` creates a linked DRAFT PO (FG × processing unit price, `purchase_orders.subcontract_order_id`); issue OUTBOUND + `Dr 1403/Cr 6401` (`subcontract_issue`); receive INBOUND + fee into WIP (`subcontract_fee`) then release to FG (`subcontract_complete`) and blend `unitCost`; receive may set `backflush` to auto-issue component shortfall; linked PO only advances `receivedQuantity` for AP invoicing — plain `receive` is blocked (no double inbound).
- Finance deepen: monthly accounting periods `OPEN|CLOSED` (close blocks posting for that month's `entryDate`; reopen allowed; close does not post P&L); journals carry `entryDate` (balances cut off by `entryDate ≤ asOf`); POSTED journals can be reversed once (opposite POSTED journal); independent month-end close posts REVENUE/EXPENSE into `3103` current-year profit (`month_end_pl_close`); year-end may finish P&L close then transfers `3103`→`3104` retained (`year_end_pl_close`/`year_end_to_retained`, idempotent; month-end does not soft-close the period); cash-flow `method=direct|indirect` (direct classifies period `1001` by counterpart, preferring `cash_flow_account_mappings`; indirect = period net income skipping P&L-close journals + WC Δ via −Δ on mapped WC-role accounts; investing/financing from non-operating cash counterparts; `GET/POST/PUT/DELETE /gl/cash-flow-mappings`); doc FX lite (`tenants.base_currency` default CNY; `PUT /tenants/current`; blocked when foreign AR/AP docs exist; invoice amounts in doc currency, GL posts × rate into base); month-end FX revaluation (open foreign AR/AP and foreign cash accounts at closing rates → ↔6603, `sourceType=fx_revaluation`); foreign cash GL accounts may set currency with dual-currency journal lines; bank accounts link a GL asset account and carry currency; statements accept multi-format CSV/TSV append import (`format=auto|signed|debit_credit`; EN/ZH header aliases; signed amount or debit/credit columns; finance UI file or paste); match supports bidirectional partial amounts (bank-line split + journal line consumed across multiple bank lines); complete when every line is matched; `RECONCILED` can `reopen`→DRAFT then `unmatch`/rematch.

## Request flow

1. Middleware: `Accept-Language` → `@silky/i18n` `resolveLocale` (default `zh-CN`)
2. Guard: JWT → user, roles, tenant
3. Pipe: DTO validation (`class-validator` / Zod at edges)
4. Command or Query handler (CQRS)
5. Domain service + TypeORM repository
6. Map to `@silky/contracts` response shapes; exception filter translates `ErrorCode` / known message keys by locale

## Internationalization (zh-CN / en)

- Shared catalog package `@silky/i18n`; both API and Web call `t()` with the same keys.
- API: `Accept-Language` header; unrecognized → Chinese.
- Web: `localStorage` key `silky.locale` + shell/login switcher; requests send the same locale.
- Domain copy migrates to keys module-by-module (shell/login/common errors landed first).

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
- Deeper manufacturing: finite capacity scheduling (load lite + FORWARD/BACKWARD + cross-day split APS lite + op actual minutes/employee → payroll production hours at 1.0× — landed); kit/changeover lite landed (`GET /work-orders/:id/kit-status` + `issue.requireKit`; WC `changeoverMinutes` between consecutive different WOs); changeover matrix lite landed (`work_center_changeover_rules` FG→FG/`*`; preferred over WC default); kit reservation lock lite landed (`POST .../kit-lock|kit-unlock`; line `reservedQuantity` + warehouse FIFO reserve; release on issue/cancel/COMPLETED; kit-status shares free ATP across same-component lines); global APS heuristic lite landed (`objective=SEQUENCE|DUE_DATE|MIN_CHANGEOVER` + `optimizeBest` best-of-three score; MIN_CHANGEOVER uses first PENDING WC; still not a MIP/solver)
- Deeper finance: (doc FX 1A + open AR/AP month-end FX revaluation 1B landed: `GET /gl/fx-exposure` / `POST /gl/fx-revaluation` → 1122/2202↔6603; foreign cash dual-currency lines/balances + cash FX reval landed; indirect cash-flow + custom cash-flow category master landed; multi-format bank statement CSV/TSV import landed; current-year profit 3103 / retained earnings 3104 split landed; recon reverse landed; multi-level journal/invoice/credit/debit approvals landed)
- Deeper HR: multi-level approver matrix (per-day roster lite landed: `shift_roster_entries` + compare prefers roster; vendor punch protocols lite landed: `punch_devices` + `POST /attendance/punches/device-ingest` GENERIC/ATTLOG/HIK_JSON; shift rules lite landed: `work_shifts` + `employee.defaultShiftId` + `GET /attendance/shift-report`; partial payout/BankAccount + piece-rate/commission + leave FULL/MONTHLY accrual & year-end carryover + SI/HF rates/net + payroll GL mapping UI landed)
- Deeper approval: countersign ALL / or-sign ANY + per-user approver matrix + GL/invoice/credit/debit approvals all landed
