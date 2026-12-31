# 2. Local run essentials

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/02-local-run.md)

---

### LAN / phone access to the local frontend

Opening `http://<LAN-IP>:3000` from a phone uses same-origin `/api/v1`; `next dev` rewrites that to `http://127.0.0.1:3333` (`SILKY_DEV_API_PROXY` overrides). Run `pnpm dev:api` and `pnpm dev:web`; restart web after proxy changes. Do not rely on `NEXT_PUBLIC_API_URL=http://localhost:3333` on the phone (that is the phone's own localhost).

### API must use SWC, not plain `tsx`

TypeORM / Nest **legacy decorators** break under `tsx` (esbuild) — entity decorators can fail with `constructor` undefined.

```bash
pnpm dev:api   # node --watch --import @swc-node/register/esm-register
```

See `apps/api/.swcrc` (`legacyDecorator` + `decoratorMetadata`).

### Domain service split + Vitest critical unit tests

> **Ongoing rule (no regression)**: keep facades stable, split implementations by subdomain, Controllers/cross-module DI inject facades only, delete dead code before extracting peers/panels, pure logic in `*.util.ts`. Full principles: [`CODING_STANDARDS_EN.md`](../CODING_STANDARDS_EN.md) (“Maintainability”), [`ARCHITECTURE_EN.md`](../ARCHITECTURE_EN.md) (“Facade + sub-services”).

`inventory` / `sales` / `finance` / `purchase` / `manufacturing` / `hr` are split into Nest sub-services; facade class names (`InventoryService`, etc.) and public methods stay stable so Controllers / cross-module DI are unchanged. Domain folders group sources by subdomain (class names and HTTP paths unchanged): `finance` root keeps module/facade with peers under `ar-ap/`, `gl/`, `bank/`, `periods/`; `manufacturing` root keeps module/facade/controller/`mrp.service` with peers under `wo/`, `sco/`, `resources/`; `hr` root keeps module/facade/controller/`hr-date.util` with peers under `employees/`, `punch/`, `shifts/`, `leave/`, `payroll/`.

| Facade                 | Main sub-services                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `InventoryService`     | `InventoryItemService` (items + reorder), `InventoryLocationService` (warehouses/bins), `InventoryLotService` (lot master), `StockQueryService` (levels/movements), `StockEngineService` (adjust/reserve/reverse), `QualityInspectionService` (inbound QI hold), `SerialNumberService` (register/consume), `StockTransferService`, `StocktakeService`                                                                                                                                                                                |
| `SalesService`         | `CustomerService`, `PriceListService`, `SalesOrderService` (CRUD/approval), `SalesOrderFulfillmentService` (ship/unship + COGS), `SalesQuoteService`, `SalesReturnService`                                                                                                                                                                                                                                                                                                                                                           |
| `PurchaseService`      | `VendorService`, `PurchaseOrderService`, `PurchaseRfqService`, `PurchaseReturnService`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `ManufacturingService` | `BomService`, `WorkCenterService`, `RoutingService`, `WorkOrderService` (CRUD/approval), `WorkOrderIssueService` (kit/issue/unissue), `WorkOrderFulfillmentService` (op report/complete/uncomplete/scrap/unscrap/cancel via `InventoryService.adjustStock` + `GlService` WIP), `SubcontractOrderService` (CRUD/approval), `SubcontractOrderIssueService` (issue/unissue), `SubcontractOrderFulfillmentService` (receive/unreceive/cancel), `MrpService`                                                                                                           |
| `FinanceService`       | `ArInvoiceService`, `ArCreditNoteService`, `ApInvoiceService`, `ApDebitNoteService`, `AgingService`, `AdvanceService`; peer exports `GlService` (thin facade → `GlCoaService` / `GlJournalService` / `GlDocumentPostingService` / `GlCloseFxService` / `GlCashFlowService`), `AccountingPeriodService`, `BankReconService` (thin facade → `BankAccountService` / `BankStatementService`); HTTP split across `FinanceArApController` / `FinanceGlController` / `FinancePeriodsController` / `FinanceBankController` (paths unchanged) |
| `HrService`            | `HrEmployeeService` (employees + attendance), `PunchDeviceService` (device registry/token), `PunchIngestService` (import + device push), `WorkShiftService` (shift master + compare report), `LeaveRequestService`, `OvertimeRequestService`, `PayrollService`                                                                                                                                                                                                                                                                       |

Pure helpers live as sibling `*.util.ts` files (`gl-math`, `sales-credit`, `lot-filter`, `finance-notes`, `finance-payment`, `payroll-math`, `bom-explode`, `wo-cost`, `leave-balance`, `cash-flow`, `fx`, `punch-ingest`, `punch-vendor`, `shift-attendance`, `bank-statement-csv`, `bank-recon`, `ap-three-way-match`, `pl-close`). `@silky/api` Vitest covers tax split, journal balance, credit exposure, CLOSED-lot FIFO filter, payroll day/hour rates, multi-level BOM explode, WIP release amounts, leave remaining/consume, cash-flow classification, doc FX convert-to-base, punch CSV/ATTLOG/HIK_JSON parse, shift late/overnight/weekday mask, multi-format bank statement import, bank recon match suggestions, AP three-way match tolerances, year-end to retained (`pnpm --filter @silky/api test` or root `pnpm test`); end-to-end remains `pnpm smoke:business` (the issued AP line-backfill suite deletes lines then re-reads to verify lazy restore when a non-production API also sets `SILKY_SMOKE_HOOKS=1`).

### API is native ESM: relative imports need `.js` suffix

`apps/api/package.json` is `"type": "module"`; repo `tsconfig.base.json` uses `module` / `moduleResolution`: **`NodeNext`**. Relative imports must include the **emitted** specifier extension:

```ts
// source file is auth.module.ts; import still ends with .js (Node/TS NodeNext)
import { AuthModule } from './auth/auth.module.js';
```

This is intentional. Web (Next) uses `moduleResolution: Bundler` and is not under this rule.

### Env load order

Entity decorators read `DB_TYPE` at import time (`dateTimeType()`). `main.ts` must `loadEnv()` first, then dynamically `import('./app.module.js')`.

`.env` lives at repo root; starting from `apps/api`, `@silky/config` falls back to `../../.env`.

### Neon / Postgres latency tuning (pool / warm-up / cache)

- Use the Neon `-pooler` host in `DATABASE_URL`; a direct cross-region connection amplifies TLS and handshake cost.
- Local PostgreSQL: `DB_TYPE=postgres`, `DB_SSL=false`, `DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/silky_erp`. Development creates the schema via `synchronize`; production should run `pnpm migration:run` (migrations live in `packages/database/src/migrations`). Local databases do not emit the Neon pooler warning or enable the default keepalive.
- Business dates use `BUSINESS_TIMEZONE` (default `Asia/Shanghai`) for automatic journals, payments, and payroll payout dates derived from `new Date()`.
- Master-data unique indexes are created by `1733800000000-MasterDataUniqueIndexes` (user email, item SKU, customer/vendor/warehouse/organization/role/price-list code, permission resource+action). The migration checks for duplicates and aborts so they can be cleaned deliberately.
- Core parent/child foreign keys are created by `1733900000000-CoreForeignKeys` (users/employees/bins/stock levels/order lines/GL lines/payments/payroll lines/return/transfer/stocktake lines) with orphan checks; master-data deletion remains governed by application-level soft deletes and reference checks.
- The node-postgres pool is configured in `packages/database/src/data-source.ts`: `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS` (20s default), and TCP keepalive. No client-side query timeout is set, so very slow cross-region queries are not aborted prematurely by the client.
- `UserEntity.roles` / `RoleEntity.permissions` are **no longer `eager: true`**: TypeORM 0.3.31 can hang when an eager relation is also passed explicitly in `relations`. Every read must specify relations explicitly (login/refresh use `['roles','roles.permissions']`; the user list needs only `['roles']`).
- `DatabaseWarmupService` runs one `SELECT 1` during application bootstrap. Development **Neon** targets ping every 4 minutes by default, which mitigates Neon free-plan scale-to-zero (the setting itself cannot be changed on that plan); local PostgreSQL does not enable the default keepalive. The keepalive consumes Neon compute quota: set `DB_KEEPALIVE_MINUTES=0` to disable it, or a positive value to override the interval. Production defaults to off.
- High-frequency reference lists on the sales/purchase/finance/organization panels (items, warehouses, customers, vendors, price lists, tax rates, GL accounts, roles, permissions, users, organizations) use the in-process TTL cache in `apps/api/src/common/ttl-cache.ts` (`CACHE_TTL_MS=300000`, 5 minutes, by default), **keyed by page** `p{page}:s{pageSize}`. Writes invalidate by tenant prefix, and concurrent misses are coalesced into one query. Boot warms permissions, common role/user pages (20 and 100), and the full organization list so the first organization/RBAC visit does not pay a heavy relation query.
- Hot read-path lists return `{ data, meta }` (`page`/`pageSize`, default 20, max 100): trading documents (PO/SO/returns/quotes/RFQ/invoices/WOs/BOMs/routings/levels/stocktakes/transfers/movements/reorder slices, leave/OT/payroll, journals/statements, etc.) and masters (customers/vendors/items/warehouses/lots/employees/price lists/tax rates/GL accounts/bank accounts/shifts/punch devices/leave policies/users/roles). GL account balances paginate when HTTP passes `page`/`pageSize`; close/cash-flow/FX internals omit page params and still load the full set. Organization tree and the permission catalog stay unbounded. Console tables use `Pager`; dropdowns often dual-load (table 20 / options 100).
- The web client (`apps/web/src/lib/api/`; `client.ts` request layer + per-domain `*Api` barrel) dedupes GETs for 2 seconds: React StrictMode double effects and multiple panels reading `/users` or `/organizations` on the same page issue one network request. Any successful write clears the GET cache, so the panels' follow-up `refresh()` still sees fresh data.
- This cache is per process: with multiple API replicas, use Redis / `@nestjs/cache-manager` or accept up to one TTL of staleness per replica.

### Stock level grain (bin + lot)

Unique key is now `tenantId + itemId + warehouseId + binId + lotCode`. Non-prod relies on TypeORM `synchronize`: existing Postgres rows without `bin_id` fail with `column "bin_id" ... contains null values`.

**Keep data (preferred):** stop the API, run `pnpm db:backfill-bins` (`scripts/backfill-bin-lot-postgres.mjs`) to create `DEFAULT` bins and backfill levels/movements/stocktake lines, then restart the API.

**Wipe OK:** `pnpm db:reinit-postgres`, then restart API for sync + seed. For local sqlite, delete the DB file and restart. Empty `lotCode` means unlotted (no master row); non-empty lots have a Lot master — backfill historical levels with `pnpm db:backfill-lots`.

SO confirm/approve soft-reserves warehouse-FIFO (anonymous counters). Ship **always releases that soft reserve FIFO**; optional `binId`+`lotCode` only selects the physical outbound slice (may differ from the reserved slice). Omit slice → warehouse FIFO outbound. PO unreceive / SO unship without a slice reverse prior movements LIFO (do not FIFO unrelated lots). Instant-transfer `from`/`to` levels are **warehouse aggregates** (`binId`/`lotCode` blank — not a real slice row).

Production Postgres: `synchronize=false`, use `packages/database/src/migrations` + `pnpm migration:run` (Docker entrypoint runs it). Local non-prod sqlite still uses synchronize. Payroll runs use nullable unique `activePeriodKey` to block concurrent duplicate periods.

Manufacturing adds migration `1734320000000-ManufacturingIssueWipSnapshots`: `work_orders.kit_locked`, plus `issued_wip_amount` and `issued_wip_layers` (JSON cost batches) on `work_order_lines` / `subcontract_order_lines`. Rows issued before this migration have no layers and retain the legacy current-firm-PO-price fallback; every post-migration issue, including an explicit zero-cost issue, stores a layer and unissue consumes layers LIFO. Migration `1734500000000-ManufacturingCompletedCostAmount` adds `completed_cost_amount` on `work_orders` / `subcontract_orders` (cumulative WIP released on complete/receive, kept for reporting/DTO), and `1734510000000-ManufacturingScrapedCostAmount` adds `work_orders.scraped_cost_amount` (cumulative scrap write-off). Migration `1734520000000-ManufacturingCostEventLayers` adds `work_orders.completed_cost_layers` / `scraped_cost_layers` and `subcontract_orders.completed_cost_layers`: each complete/scrap/receive appends a quantity + released-amount layer (explicit zero-cost events included); `uncomplete`/`unscrap`/`unreceive` reverse only LIFO layer-covered quantity, rejecting legacy or beyond-coverage quantity instead of using amount 0 as the “no snapshot” sentinel.

Finance/sales/HR migrations: `1734330000000-ApPaymentBankAccount` (AP/debit-note payment bank), `1734340000000-ArPaymentBankAccount` (AR/credit-note refund bank), `1734350000000-PaymentTermsDueDate` (customer/vendor payment terms + invoice/bill due date), `1734360000000-CustomerVendorAdvances` (customer/vendor advances and applications), `1734370000000-CreditDebitNoteApplications` (CN/DN apply onto SI/PI), `1734380000000-ApThreeWayMatch` (purchase invoice lines + tenant qty/price tolerances), `1734390000000-ShiftAnomalyPayroll` (shift deduction flag + payroll anomaly columns; existing shifts migrate disabled and new shifts now also default disabled), `1734400000000-ApplicationReversals` (`reversed_at` audit reversal for advance/CN/DN applications), `1734430000000-HrHolidays` (tenant holiday table `hr_holidays`), `1734440000000-ShiftRuleHistory` (`work_shifts.penalty_rule_history_json`, effective-dated penalty rules; legacy rows stay NULL and are lazily treated as a 1970-01-01 baseline), `1734450000000-LeaveDaySession` (leave `day_session` AM/PM), `1734460000000-CnDnRequireSameSource` (tenant CN/DN same-source hard gate), `1734470000000-BackfillIssuedApInvoiceLines` (header-anchored lines for lineless issued-family AP bills; SQLite uses get/list lazy ensure), and `1734480000000-PoReceiveCostLayers` (PO line `receive_cost_layers` for unreceive unitCost rollback; legacy rows stay NULL), and `1734490000000-InvoicePaymentReversals` (SI/PI cash payment `reversed_at`). Bank accounts remain optional with legacy `1001` fallback; due-date aging uses `BUSINESS_TIMEZONE` calendar days and expands `asOf` to the end of its business day; FX differences on advance and CN/DN applications post to `6603` (no GL entry when historical rates are equal); applications can be reversed with GL reversal.

Quality concession / partial release migration: `1734410000000-QualityPartialRelease` adds `accepted_quantity` / `rejected_quantity` / `concession_quantity` (decimal(18,4) default 0) and `serial_decisions_json` to `quality_inspections`. Up backfills existing `PASSED` rows with `accepted_quantity = quantity` and `FAILED` rows with `rejected_quantity = quantity`; `PENDING` stays 0 (on SQLite, `synchronize`-created old rows are derived from status by the service). Down drops the four columns. Decision layers: `1734530000000-QualityDecisionLayers` adds nullable `decision_layers_json`; each pass/fail appends a layer for LIFO `undo-pass`/`undo-fail` by action; legacy null layers cannot undo. Payroll accrual events: `1734540000000-PayrollAccrualEventSeq` adds `accrual_event_seq` (integer, not null, default 0) to `payroll_runs` so a `post` after `unpost` uses a new `payroll_run` journal `sourceId` (first posting keeps the bare `runId`; reposts use `{runId}#{seq}`), avoiding the idempotency key of an already-reversed accrual.

Inventory masters (item sku, warehouse code, bin `(warehouseId,code)`, lot `(itemId,code)`) use partial unique indexes `WHERE deleted_at IS NULL` (migration `173421…-SoftDeletePartialUniques`): soft-deleted codes can be recreated; restore returns 400 when a live row already holds the key.

AR/AP aging: invoices/bills bucket by calendar days past `dueDate` in `BUSINESS_TIMEZONE` (rolling at local midnight; fallback to the business date of `issuedAt`); credit/debit notes use the business date of `issuedAt`. Historical `asOf` is mapped to its `BUSINESS_TIMEZONE` business date and includes through 23:59:59.999 of that day; date-only `asOf` input is anchored at noon on that business date. Invoice `openAmount` is positive; credit/debit notes are negative; `totalOpenAmount` is net, with `invoiceOpenAmount` / `noteOpenAmount` breakdowns. Customer/vendor `paymentTermsDays` stamps SI/PI `dueDate` on issue (net N days; 0/blank = due on issue); invoice create and draft-row edit forms expose a `dueDate` override. Customer/vendor advances (`customer_advances`/`vendor_advances`) post 2203/1123 on create and may apply to issued invoices (bump `paidAmount`); issued CN/DN may `apply` onto same-partner same-currency open SI/PI (partial; bumps both `paidAmount`; same historical rate = no GL, different rates post the FX difference to `6603`); applications can be reversed via `POST .../applications/:applicationId/reverse` (`reversed_at`, restores both paid amounts and reverses GL); aging paid = bank payments + `*_advance_applications` + CN/DN applications (`appliedAt≤asOf`, and not reversed by `asOf`); unapplied customer advances reduce credit exposure.

### Dual-DB column types

sql.js does not support Postgres `timestamp` / `uuid` column declarations; Postgres does not support `datetime`. Use:

- PK / FKs: `varchar(36)` (`TenantBaseEntity` uses `@PrimaryColumn` + `@BeforeInsert` UUID; avoids Postgres native `uuid` vs `varchar` join failures)
- Time: `dateTimeType()` → postgres=`timestamptz`, sqlite=`datetime`

See `packages/database/src/column-types.ts`.

### Demo accounts (Seed)

Written on API boot when missing (`SeedService`). New `PermissionResource` values are upserted and synced onto `admin` (all actions) / `viewer` (read); already-logged-in users need refresh / re-login for new claims.

| Item        | Value                                                                   |
| ----------- | ----------------------------------------------------------------------- |
| tenant slug | `demo`                                                                  |
| admin       | `admin@silky.local` / `admin123456` (full role `admin`)                 |
| viewer      | `viewer@silky.local` / `admin123456` (read-only `viewer`, all `*:read`) |
| warehouse   | `MAIN`                                                                  |

Local / demo only — change passwords and disable/replace default seed before production.

### RBAC conventions

- Permission codes: `resource:action` (e..g. `item:create`); written into JWT claims at login
- `@RequirePermissions(...)` + global `PermissionsGuard`; `resource:manage` covers all actions on that resource
- After changing user roles or role permissions/metadata, the target user must **refresh / re-login** for JWT permissions to update (no force re-issue in this phase)
- Do not remove the last `admin` role binding in a tenant
- System roles: `admin` / `viewer` cannot be deleted; `admin` `code` is immutable (`name` can change); delete role only when no users are attached

---

### Web console

```bash
pnpm dev:api
pnpm dev:web   # http://localhost:3000 → /login
```

- Session in `localStorage` key `silky.auth`
- Demo accounts match Seed
- Home ops dashboard, master soft-delete/restore (“show deleted”), approvals console (PO/SO/transfer/returns/WO/subcontract/leave/OT/manual GL journal/sales+purchase invoice multi-step pending approve/reject + per-type flow config with amount/role/user-matrix steps; cannot change a document type’s flow while requests are pending), HR work-shift master / employee default shift / shift compare report + employees + attendance + leave balances (FULL/MONTHLY accrue + carryover) + leave/OT via shared approval + payroll runs (base/piece/commission/SI-HF; GL mapping + partial net payout), manufacturing multi-level BOM/work orders (LEAF flatten or STOP_AT_MAKE intermediates; submit→approve→issue→complete/uncomplete/scrap/unscrap) + subcontract console (issue/receive/unreceive) + manual/demand-driven MRP→DRAFT PO, stock levels (on-hand / reserved / available), reorder suggestions → DRAFT PO, stocktake (serial lines need |variance| codes), quality console (pass/fail), serial console, adjust with required reason, transfer orders (submit→approve issue/receive) + instant transfer, movement ledger, purchase RFQ → DRAFT PO / PO submit→approve→receive / purchase invoices / debit notes / SO submit→approve (warehouse reservation) / ship / unship / sales invoices / credit notes, finance console aging + tax rates + COA + journals (`entryDate`/reverse) + month-end/year-end P&L + cash-flow direct+indirect + balances + soft period close + bank recon (multi-format CSV/TSV file/paste + bidirectional partial match) + open-doc pay (cash payment/receipt reversal with GL), org tree + RBAC provisioning
- Domain list pagination uses dedicated `load*Page` + `Pager` and only requests the current page; do not put page state in the full-page `refresh` dependency, or every page click refetches masters and other documents. Full refresh is only for the first load and post-write synchronization; dropdowns often dual-load with `pageSize=100`.
- Organization page trees orgs (incl. `type=DEPARTMENT`), binds users, and provisions roles/users via `/organizations`, `/permissions`, `/roles?page`, `/users?page`; role/user tables page, assignment checkboxes use live lists.
- UI visual contract: root `DESIGN.md` (SAP-inspired; read before changing panels).

Smoke:

```bash
pnpm smoke:neon           # DATABASE_URL connectivity only (never prints secrets)
pnpm smoke:neon:latency   # Neon real RTT (connect + repeated SELECT 1; never prints secrets)
pnpm smoke:business       # same coverage plus DEFAULT bin / bin CRUD, soft-delete recreate same sku/bin code, receive lot slice, unreceive preserves other lots, quality lite (inspectionRequired receive holds ATP → pass releases / fail scraps + PENDING blocks unreceive), serial lite (serialTracked PO receive AVAILABLE → instant transfer relocate → SO ship CONSUMED → unship restore → unreceive void + missing/stray codes 400 + positive adjust register + WO complete register + WO uncomplete void + WO·SCO issue CONSUMED + WO·SCO cancel restore + QI fail consume held codes + purchase-return void + sales-return restore + stocktake ± register/consume), aging credit-note signed open, CN/DN apply onto SI/PI, stocktake by bin+lot, transfer lot preserve, trading multi-step approval (amount threshold / role 403 / ANY·ALL / user-matrix ANY·ALL), manual GL journal / sales+purchase invoice/credit/debit submit→approve→POSTED/ISSUED, manufacturing multi-level BOM/work centers+routings (WO op snapshot/report; PENDING ops gate FG complete; capacity load+FORWARD/BACKWARD cross-day split APS lite + objective/optimizeBest + kit-status/kit-lock/requireKit + WC changeover + FG→FG matrix)/WO issue+complete (WIP GL 1403/1405)/WO scrap (work_order_scrap Dr 6401/Cr 1403)/subcontract issue→receive (subcontract_issue/fee/complete + backflush + linked PO blocks normal receive, AP invoice OK)/FG ship COGS 6402 + STOP_AT_MAKE child→parent intermediate + manual/demand-driven MRP→DRAFT PO (incl. LEAF intermediate level-net), period close blocks submit/post, bank recon match/multi-format CSV·TSV import/bank-side split + journal-side partial match/reopen+unmatch, journal reverse, month-end P&L (period stays OPEN) + year-end close idempotent + cash-flow direct/indirect + category-master seed (1122 operating/asset) + doc FX USD×rate base GL + punch import/device push (CSV·ATTLOG·HIK_JSON→PRESENT + externalKey skip + device-ingest LATE) + work-shift master/default shift/LATE shift-report, HR leave/OT via ApprovalRequest + leave balance consume/over-limit/release + payroll post/payout (incl. WO production hours) + accrual and payout journals, ops dashboard summary
```

### Neon region & latency (local dev)

US-region Neon often adds hundreds of ms–seconds of RTT from East Asia offices and slows smoke runs. The team uses **Singapore** Neon (host contains `ap-southeast-1`). Measure latency:

```bash
pnpm smoke:neon:latency
# or: node scripts/bench-neon-latency.mjs --rounds=20
```

Output includes `connectMs` (TLS/auth) and warm `select1` min/avg/p50/p95/max — **never** prints `DATABASE_URL`. Sample (2026-03, office net → `ap-southeast-1` pooler): `connectMs ≈ 370`, warm `SELECT 1` `avg ≈ 56ms` (`p95 ≈ 56ms`). If `connectMs` stays >1s or RTT `avg` >200ms, check region / non-pooler host first.
