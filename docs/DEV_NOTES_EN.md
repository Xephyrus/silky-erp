# Silky ERP — Dev notes

> [中文](./DEV_NOTES.md) · English

Confirmed technical decisions, pitfalls, and dependency security handling from the scaffold phase. Dates follow what actually landed in the repo (around 2026-03).

Authoritative docs (Chinese default; English as sibling `*_EN.md`): `ARCHITECTURE.md`, `CODING_STANDARDS.md`, `NAMING_CONVENTIONS.md`, `UI_GUIDELINES.md`, `SECRETS.md`, `DEPLOYMENT.md`.

---

## 1. Product & architecture baseline

| Item | Decision |
| --- | --- |
| Path | **1B**: architecture inspired by Ever Gauzy — **do not copy** its source (avoid AGPL and a giant Yarn monorepo) |
| Frontend | React + Next.js App Router (`apps/web`) |
| Backend | NestJS + TypeORM + CQRS reserved (`apps/api`) |
| Package manager | **pnpm** workspaces (`packageManager` pinned) |
| Phase 1 modules | Organization/RBAC, inventory (incl. quality lite + serial-number lite), manufacturing lite (`manufacturing`: multi-level BOM + work centers/routings + WO issue/backflush/complete + WIP GL + SO peg + subcontract lite + manual/demand-driven MRP with level-netting), purchase, sales, lite AR/AP + GL deepen (`finance`: periods soft-close + month-end/year-end P&L/bank recon bidirectional partial + multi-format CSV/TSV file/paste/journal entryDate+reverse), HR deepen lite (`hr`: base salary + termination-date proration + attendance + leave/OT + natural-year leave balances + simple payroll) |
| Multi-tenant | Shared schema + `tenantId`; tenant from JWT — never trust bare `x-tenant-id` |
| Database | Neon PostgreSQL (`DB_TYPE=postgres`) + sql.js SQLite for local fast boot |
| i18n | `@silky/i18n` (zh-CN/en); API `Accept-Language` defaults to Chinese; Web `silky.locale`; migrate domain copy by module |

---

## 2. Local run essentials

### API must use SWC, not plain `tsx`

TypeORM / Nest **legacy decorators** break under `tsx` (esbuild) — entity decorators can fail with `constructor` undefined.

```bash
pnpm dev:api   # node --watch --import @swc-node/register/esm-register
```

See `apps/api/.swcrc` (`legacyDecorator` + `decoratorMetadata`).

### Domain service split + Vitest critical unit tests

> **Ongoing rule (no regression)**: keep facades stable, split implementations by subdomain, Controllers/cross-module DI inject facades only, delete dead code before extracting peers/panels, pure logic in `*.util.ts`. Full principles: [`CODING_STANDARDS_EN.md`](./CODING_STANDARDS_EN.md) (“Maintainability”), [`ARCHITECTURE_EN.md`](./ARCHITECTURE_EN.md) (“Facade + sub-services”).

`inventory` / `sales` / `finance` / `purchase` / `manufacturing` / `hr` are split into Nest sub-services; facade class names (`InventoryService`, etc.) and public methods stay stable so Controllers / cross-module DI are unchanged. Domain folders group sources by subdomain (class names and HTTP paths unchanged): `finance` root keeps module/facade with peers under `ar-ap/`, `gl/`, `bank/`, `periods/`; `manufacturing` root keeps module/facade/controller/`mrp.service` with peers under `wo/`, `sco/`, `resources/`; `hr` root keeps module/facade/controller/`hr-date.util` with peers under `employees/`, `punch/`, `shifts/`, `leave/`, `payroll/`.

| Facade | Main sub-services |
| --- | --- |
| `InventoryService` | `InventoryItemService` (items + reorder), `InventoryLocationService` (warehouses/bins), `InventoryLotService` (lot master), `StockQueryService` (levels/movements), `StockEngineService` (adjust/reserve/reverse), `QualityInspectionService` (inbound QI hold), `SerialNumberService` (register/consume), `StockTransferService`, `StocktakeService` |
| `SalesService` | `CustomerService`, `PriceListService`, `SalesOrderService` (CRUD/approval), `SalesOrderFulfillmentService` (ship/unship + COGS), `SalesQuoteService`, `SalesReturnService` |
| `PurchaseService` | `VendorService`, `PurchaseOrderService`, `PurchaseRfqService`, `PurchaseReturnService` |
| `ManufacturingService` | `BomService`, `WorkCenterService`, `RoutingService`, `WorkOrderService` (CRUD/approval), `WorkOrderIssueService` (kit/issue/unissue), `WorkOrderFulfillmentService` (op report/complete/scrap/cancel via `InventoryService.adjustStock` + `GlService` WIP), `SubcontractOrderService` (CRUD/approval), `SubcontractOrderIssueService` (issue/unissue), `SubcontractOrderFulfillmentService` (receive/cancel), `MrpService` |
| `FinanceService` | `ArInvoiceService`, `ArCreditNoteService`, `ApInvoiceService`, `ApDebitNoteService`, `AgingService`, `AdvanceService`; peer exports `GlService` (thin facade → `GlCoaService` / `GlJournalService` / `GlDocumentPostingService` / `GlCloseFxService` / `GlCashFlowService`), `AccountingPeriodService`, `BankReconService` (thin facade → `BankAccountService` / `BankStatementService`); HTTP split across `FinanceArApController` / `FinanceGlController` / `FinancePeriodsController` / `FinanceBankController` (paths unchanged) |
| `HrService` | `HrEmployeeService` (employees + attendance), `PunchDeviceService` (device registry/token), `PunchIngestService` (import + device push), `WorkShiftService` (shift master + compare report), `LeaveRequestService`, `OvertimeRequestService`, `PayrollService` |

Pure helpers live as sibling `*.util.ts` files (`gl-math`, `sales-credit`, `lot-filter`, `finance-notes`, `finance-payment`, `payroll-math`, `bom-explode`, `wo-cost`, `leave-balance`, `cash-flow`, `fx`, `punch-ingest`, `punch-vendor`, `shift-attendance`, `bank-statement-csv`, `bank-recon`, `ap-three-way-match`, `pl-close`). `@silky/api` Vitest covers tax split, journal balance, credit exposure, CLOSED-lot FIFO filter, payroll day/hour rates, multi-level BOM explode, WIP release amounts, leave remaining/consume, cash-flow classification, doc FX convert-to-base, punch CSV/ATTLOG/HIK_JSON parse, shift late/overnight/weekday mask, multi-format bank statement import, bank recon match suggestions, AP three-way match tolerances, year-end to retained (`pnpm --filter @silky/api test` or root `pnpm test`); end-to-end remains `pnpm smoke:business`.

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

Manufacturing adds migration `1734320000000-ManufacturingIssueWipSnapshots`: `work_orders.kit_locked`, plus `issued_wip_amount` and `issued_wip_layers` (JSON cost batches) on `work_order_lines` / `subcontract_order_lines`. Rows issued before this migration have no layers and retain the legacy current-firm-PO-price fallback; every post-migration issue, including an explicit zero-cost issue, stores a layer and unissue consumes layers LIFO.

Finance sales/purchase migrations: `1734330000000-ApPaymentBankAccount` (AP/debit-note payment bank), `1734340000000-ArPaymentBankAccount` (AR/credit-note refund bank), `1734350000000-PaymentTermsDueDate` (customer/vendor payment terms + invoice/bill due date), `1734360000000-CustomerVendorAdvances` (customer/vendor advances and applications), `1734370000000-CreditDebitNoteApplications` (CN/DN apply onto SI/PI). Bank accounts remain optional with legacy `1001` fallback; due-date aging uses `BUSINESS_TIMEZONE` calendar days; FX differences on advance applications post to `6603`; CN/DN→invoice apply is same-currency subledger only (issue already posted 1122/2202).

Inventory masters (item sku, warehouse code, bin `(warehouseId,code)`, lot `(itemId,code)`) use partial unique indexes `WHERE deleted_at IS NULL` (migration `173421…-SoftDeletePartialUniques`): soft-deleted codes can be recreated; restore returns 400 when a live row already holds the key.

AR/AP aging: invoices/bills bucket by calendar days past `dueDate` in `BUSINESS_TIMEZONE` (rolling at local midnight; fallback `issuedAt`); credit/debit notes still use `issuedAt`. Invoice `openAmount` is positive; credit/debit notes are negative; `totalOpenAmount` is net, with `invoiceOpenAmount` / `noteOpenAmount` breakdowns. Customer/vendor `paymentTermsDays` stamps SI/PI `dueDate` on issue (net N days; 0/blank = due on issue). Customer/vendor advances (`customer_advances`/`vendor_advances`) post 2203/1123 on create and may apply to issued invoices (bump `paidAmount`); issued CN/DN may `apply` onto same-partner same-currency open SI/PI (partial; bumps both `paidAmount`; no GL); aging paid = bank payments + `*_advance_applications` + CN/DN applications (`appliedAt≤asOf`); unapplied customer advances reduce credit exposure.

### Dual-DB column types

sql.js does not support Postgres `timestamp` / `uuid` column declarations; Postgres does not support `datetime`. Use:

- PK / FKs: `varchar(36)` (`TenantBaseEntity` uses `@PrimaryColumn` + `@BeforeInsert` UUID; avoids Postgres native `uuid` vs `varchar` join failures)
- Time: `dateTimeType()` → postgres=`timestamptz`, sqlite=`datetime`

See `packages/database/src/column-types.ts`.

### Demo accounts (Seed)

Written on API boot when missing (`SeedService`). New `PermissionResource` values are upserted and synced onto `admin` (all actions) / `viewer` (read); already-logged-in users need refresh / re-login for new claims.

| Item | Value |
| --- | --- |
| tenant slug | `demo` |
| admin | `admin@silky.local` / `admin123456` (full role `admin`) |
| viewer | `viewer@silky.local` / `admin123456` (read-only `viewer`, all `*:read`) |
| warehouse | `MAIN` |

Local / demo only — change passwords and disable/replace default seed before production.

### RBAC conventions

- Permission codes: `resource:action` (e..g. `item:create`); written into JWT claims at login
- `@RequirePermissions(...)` + global `PermissionsGuard`; `resource:manage` covers all actions on that resource
- After changing user roles or role permissions/metadata, the target user must **refresh / re-login** for JWT permissions to update (no force re-issue in this phase)
- Do not remove the last `admin` role binding in a tenant
- System roles: `admin` / `viewer` cannot be deleted; `admin` `code` is immutable (`name` can change); delete role only when no users are attached

---

## 3. Phase 1 API memo

| Capability | Route | Notes |
| --- | --- | --- |
| Login | `POST /api/v1/auth/login` | Returns Bearer JWT; body may include `tenantSlug` (default `demo`) |
| Current user | `GET /api/v1/auth/me` | JWT required |
| Health | `GET /api/v1/health` | `@Public()` |
| Permission catalog | `GET /api/v1/permissions` | `role:read` |
| Roles | `GET /api/v1/roles?page&pageSize`, `POST /roles`, `PUT/DELETE /roles/:id` | List `{ data, meta }` (page then load permissions); create; `PUT` updates `name`/`code` (at least one); `DELETE` rejects system roles and roles still attached; `PUT /roles/:id/permissions` overwrites |
| Users | `GET /api/v1/users?page&pageSize`, `POST /users` | List `{ data, meta }` (page then load roles); create needs `user:create` |
| Organizations | `GET/POST /api/v1/organizations`, `PUT/DELETE /organizations/:id`; `GET/PUT /tenants/current` | `type`: `ORGANIZATION` (default) / `DEPARTMENT`; `GET ?type=` filter; departments require `parentId`; delete blocked if children or attached users; users hang on `organizationId`; `PUT /tenants/current` updates `baseCurrency` only (400 when foreign AR/AP docs exist) |
| PO list | `GET /api/v1/purchase-orders?page&pageSize&status&number&vendorId&from&to` | `{ data, meta }`; fuzzy `number`; `from`/`to` on `createdAt` (ISO); bad status/date → 400 |
| SO list | `GET /api/v1/sales-orders?page&pageSize&status&number&customerId&from&to` | Same (`customerId`) |
| Delete PO/SO | `DELETE .../:id` | **DRAFT** only |
| User roles | `PUT /api/v1/users/:id/roles` | `{ roleIds }`; `user:update` |
| User profile | `PUT /api/v1/users/:id` | `displayName` / `isActive` / `organizationId` |
| Items | `GET/POST /items`, `GET/PUT/DELETE /items/:id`, `POST /items/:id/restore` | Optional `category` / `safetyStock` / `reorderPoint` (when both set, reorder ≥ safety); optional `inspectionRequired` (inbound creates PENDING QI + ATP reserve); optional `serialTracked` (inbound/outbound require equal integer serial codes); read-only `unitCost` (weighted avg on WO complete, for ship COGS); soft-delete via `softRemove`; `isActive` ≠ deleted; SKU unique among **live** rows only (recreate after soft-delete OK; restore conflicts 400); positive stock, open docs, **active BOM or open work-order refs** → 400 |
| Quality | `GET /quality-inspections?page&pageSize&status&sourceType&sourceId&itemId&warehouseId`, `GET /:id`, `POST .../pass\|fail` | List `{ data, meta }`; when item `inspectionRequired`, PO receive / WO complete / subcontract receive inbound auto-creates `PENDING` and reserves equal ATP; `serialTracked` stores hold `serialNumbers`; `pass` releases reserve; `fail` consumes held codes→CONSUMED then OUTBOUND scrap (`referenceType=quality_inspection`); PENDING QI blocks PO `unreceive`; permission `quality_inspection` |
| Serial numbers | `GET /serial-numbers?page&pageSize&status&itemId&warehouseId&code`, `GET /:id` | List `{ data, meta }`; when item `serialTracked`, PO receive / positive adjust / WO complete / subcontract receive / stocktake plus registers `AVAILABLE` (tenant-unique codes; integer qty matching code count); SO ship / **WO·SCO component issue** / negative adjust / stocktake minus / QI fail consumes to `CONSUMED` (backflush rejects serial-tracked shortfall — issue with codes first; stock is deducted from the selected codes' exact bin/lot slices, and cancel restores the same slices); purchase-return post **voids** AVAILABLE (code reusable on later inbound); sales-return receive `restoreConsumed`→`AVAILABLE` (linked SO must match that outbound source); **cancel issued WO·SCO** `restoreAllForOutboundSource`→`AVAILABLE` (legacy orders without serial-outbound records may cancel; only restoring more than issued is rejected); WH transfer relocates AVAILABLE warehouse/bin; `unreceive`/`unship` must return original codes (void/restore); non-tracked items reject stray `serialNumbers`; permission `serial_number` |
| BOMs | `GET/POST /boms`, `GET/PUT/DELETE /boms/:id` | Finished good + component lines (multi-level: components may have their own active BOM; cycle check on save); `outputQuantity` defaults to 1; `explosionMode`=`LEAF` (default flatten) \| `STOP_AT_MAKE` (stop on make-parts with active BOM); qty must stay >0 after rounding; at most one `isActive` per FG (locks item row on activate); permission `bom` |
| Work centers | `GET /work-centers?page&pageSize`, `POST /work-centers`, `GET/PUT/DELETE /:id`; `GET/POST /work-centers/:id/changeover-rules`, `PUT/DELETE .../changeover-rules/:ruleId` | List `{ data, meta }`; tenant-unique `code`; `isActive`; `laborRatePerHour` (0 skips labor GL on report); `capacityMinutesPerDay` (default 480); `changeoverMinutes` (default between different WOs); matrix rules `fromItemId`/`toItemId` (`*`=any)→`minutes`, unique among live rows; permission `work_center` (rules write via update) |
| Capacity load/schedule | `GET /capacity/load`; `GET /capacity/calendar?startDate&horizonDays&warehouseId`; `POST /capacity/schedule` | Load: firm PENDING planned minutes vs daily capacity×horizon; schedule `mode=FORWARD\|BACKWARD` (default FORWARD), `allowSplit` (default true), `objective=SEQUENCE\|DUE_DATE\|MIN_CHANGEOVER` (default SEQUENCE), `optimizeBest` (best-of-three) writes `scheduledDate`+`scheduled_segments`; response includes `metrics` (unscheduled/tardinessDays/changeoverMinutes/score; tardiness vs **real** `dueDate`, not the BACKWARD clamp); BACKWARD anchors on `work_orders.due_date` (dues outside the horizon clamp to window edge for packing; else horizon end); **ops on soft-deleted WCs are excluded from pack** (no ghost capacity); same-WO `sequence` precedence; consecutive different WOs use FG matrix (op DTO `changeoverMinutesApplied`; FORWARD=pack-order prev→next, BACKWARD=chronological earlier→later lookup); `MIN_CHANGEOVER` ordering uses each WO's **first PENDING op** WC only (multi-WC WOs may diverge from per-WC pack — lite heuristic); calendar uses per-day `minutesOnDay`; null if overflow; read `work_center:read`, schedule `work_order:update` |
| Routings | `GET/POST /routings`, `GET/PUT/DELETE /:id` | FG `itemId`; operations `sequence`+work center+name+setup/run minutes; at most one active routing per FG (locks item on activate); permission `routing` |
| MRP | `POST /mrp/net-requirements`, `POST /mrp/demand-net-requirements`, `POST /mrp/purchase-orders`, `POST /mrp/work-orders` | Manual: FG/BOM + qty + warehouse by `explosionMode` (lines include `hasActiveBom`); demand-driven: warehouse open WO (`RELEASED`/`IN_PROGRESS` remaining `required−issued`) + open SO (`CONFIRMED`/`PARTIALLY_SHIPPED` unshipped, explode when active BOM; when both on: pegged planned WOs cover their SO line first, then unpegged planned WO `planned−completed` covers remaining SO by FG) → available − open PO (includes `DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED` for this WH only, not unassigned) → net; **LEAF explode level-nets intermediates against available + open PO + planned WO unfinished FG (incl. DRAFT/PENDING_APPROVAL) before cascading leaves**; create DRAFT PO (`purchase_order:create`; skip make-parts) or DRAFT WOs (`work_order:create`; active BOM per line; skip buy parts); STOP_AT_MAKE intermediates use `mrp/work-orders` |
| WO peg | `POST /work-orders` optional `salesOrderId`+`salesOrderLineId` | Only `CONFIRMED`/`PARTIALLY_SHIPPED`; SO warehouse = WO warehouse; line item = BOM FG; planned ≤ line open − other open pegged WO remaining |
| Work orders | `GET/POST /work-orders`, `PUT/DELETE /:id`, `GET .../kit-status`, `POST .../kit-lock\|kit-unlock`, `POST .../submit\|release\|issue\|unissue\|complete\|scrap\|cancel`; `POST .../operations/:opId/complete|uncomplete` | Create expands `required` by BOM `explosionMode`; snapshots active FG routing into `operations` (`plannedMinutes`/`laborRatePerHour`/`laborAmount`); `kit-lock` FIFO-reserves remaining-to-issue and sets header `kitLocked` (line `reservedQuantity`; RELEASED/IN_PROGRESS only); `kit-unlock`/cancel/complete clear the flag and release; `unissue` re-reserves returned slices while `kitLocked`; **complete/scrap→COMPLETED clears leftover reservations**; `kit-status` = shared free-ATP allocation across same-component lines + line reserved covers that line only; `issue.requireKit=true` → 400 when not kit-ready (boolean flags are parsed strictly; `"false"` is false); issue/backflush release reservation then outbound (`serialTracked` components require `lines[].serialNumbers`→CONSUMED on issue, deducting the exact selected bin/lot slices; backflush rejects serial shortfall); **`unissue`** (before complete/scrap) returns issued qty + restore serials on exact bin/lot slices (not blind LIFO) + reverse material WIP LIFO from per-batch `issuedWipLayers` cost layers `Dr 6401/Cr 1403` (`work_order_unissue`; each issue snapshots its firm PO price including explicit zero-cost layers; only legacy quantities with no snapshot fall back to the current price); **`operations/:opId/uncomplete`** undoes report (DONE→PENDING + reverse labor WIP `work_order_labor_reverse`); RELEASED when no issued qty and no DONE ops; operation report body may set `actualMinutes` (default planned) + `employeeId` → `DONE` posts labor at actual×WC rate `Dr 1403/Cr 2211` (`work_order_labor`; may move RELEASED→IN_PROGRESS; employee feeds payroll production hours); FG complete requires all operations `DONE`; issue `OUTBOUND` / complete `INBOUND`; remaining = `planned−completed−scraped`; issue/complete/scrap coverage uses accounted qty; `complete`/`scrap` may `backflush` (booleans or literal `"true"`/`"false"` only; other values 400); issue posts materials `Dr 1403/Cr 6401` at last firm PO price; complete releases `wipAmount` `Dr 1405/Cr 1403` and blends FG `unitCost`; **scrap** writes off WIP `Dr 6401/Cr 1403` (`work_order_scrap`, no FG inbound) and tracks `scrapedQuantity`; DTO includes `wipAmount`/`scrapedQuantity`/`operations`; cancel DRAFT/RELEASED/IN_PROGRESS with zero completed/scraped (releases kit reserve; reverses issued stock + restoreAll issued serials→AVAILABLE; reverse WIP); permission `work_order` |
| Subcontract | `GET /subcontract-orders?page&pageSize`, `POST /subcontract-orders`, `GET/PUT/DELETE /:id`, `POST .../submit\|issue\|unissue\|receive\|cancel` | List `{ data, meta }`; create explodes active FG BOM as `LEAF`; `DRAFT→PENDING_APPROVAL→RELEASED→IN_PROGRESS→COMPLETED` (`ApprovalDocumentType.SUBCONTRACT_ORDER`); approve creates linked DRAFT PO (FG × `processingUnitPrice`, stamped `subcontractOrderId`); issue components OUTBOUND (`serialTracked` needs `lines[].serialNumbers`→CONSUMED at the selected bin/lot slices) + `Dr 1403/Cr 6401` (`subcontract_issue`, last firm PO price like WO); **`unissue`** (before receive) returns components + restore serials on exact bin/lot slices + reverse material WIP LIFO from per-batch `issuedWipLayers` cost layers (`subcontract_unissue`; zero-cost layers reverse zero; only legacy unsnapshotted quantities use the current price); RELEASED when nothing remains issued; receive FG INBOUND + fee into WIP (`subcontract_fee`) then proportional `Dr 1405/Cr 1403` (`subcontract_complete`) and blend `unitCost`; receive may set `backflush` to auto-issue component shortfall (booleans or literal `"true"`/`"false"` only; same as WO; serial shortfall rejected); receive advances linked PO `receivedQuantity` **without** normal PO receive (plain `receive` on subcontract-linked PO → 400); cancel after issue (before receive) returns stock to the same slices + restoreAll serials + reverse WIP (`subcontract_cancel`) + cancel linked DRAFT PO (blocked after receive or open linked invoice); permission `subcontract_order` |
| Warehouses | same pattern | Positive stock → delete 400; **creating a warehouse seeds** a `DEFAULT` bin; system `IN_TRANSIT` (`isTransit`) lazy-created — cannot update/delete or use for fulfillment |
| Bins | `GET/POST /warehouses/:id/bins`, `PUT/DELETE .../bins/:binId` | `warehouse:read`/`update`; `(warehouseId, code)` unique among **live** rows; cannot delete DEFAULT; stock/reservation blocks delete |
| Lots | `GET/POST /lots`, `GET/PUT/DELETE /lots/:id`, `POST /lots/:id/restore` | `stock:read`/`update`; `(itemId, code)` unique among **live** rows (restore conflicts 400); status/expiry metadata; inbound non-empty lot auto-ensures (may recover soft-deleted when no live row); **`CLOSED`/`QUARANTINE`/`EXPIRED` block inbound/outbound/reserve**, and ACTIVE lots past `expiryDate` (business-date) are auto-blocked with `inventory.lot.expiredCannotMove`; pickable slices use **FEFO→FIFO**; positive stock/reservation → delete 400; filters `?itemId&status&code&deletedOnly` |
| Vendors | same pattern + `contactName`/`contactPhone`/`contactEmail`/`address` | Open POs → delete 400 |
| Customers | same pattern + contact/address; optional `priceListId` / `creditLimit` (null = unlimited) | Open SOs → delete 400 |
| Price lists | `GET /price-lists?page&pageSize`, `POST /price-lists`, `GET/PUT/DELETE /price-lists/:id`, `POST /sales-prices/resolve` | List `{ data, meta }`; lines batch-loaded with `In(ids)`; at most one `isDefault` (setting the default locks the tenant in a transaction); resolve: customer list → default list; delete blocked while customers bound |
| Create PO | `POST /api/v1/purchase-orders`, `GET ?salesOrderId=` | Starts **DRAFT**; lines require qty>0 and unitPrice≥0; list filter by linked sales order; shortage-generated POs set `salesOrderId` |
| Edit PO lines | `PUT /api/v1/purchase-orders/:id` | DRAFT only; replace lines (same qty/price checks) |
| Submit / cancel / receive / unreceive | `POST .../submit\|cancel\|receive\|unreceive` | First receive locks `warehouseId`; later receive/unreceive must match; `inspectionRequired` lines create PENDING QI + ATP hold on receive; `serialTracked` lines require `lines[].serialNumbers` (register AVAILABLE; unreceive voids original codes); unreceive blocked when PENDING QI or an active purchase invoice exists; full reverse → `SUBMITTED` and clears warehouse lock; insufficient stock → `409` |
| Purchase returns | `GET/POST /purchase-returns`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|return` | Independent doc; optional `purchaseOrderId`; linked lines must reference PO lines, cumulative non-cancelled returns cannot exceed received quantity, and unit price comes from the source PO line; capacity is rechecked transactionally on submit and posting; `return` → `OUTBOUND` + `purchase_return`; `serialTracked` lines need warehouse AVAILABLE `lines[].serialNumbers` → **void delete**; **does not** change PO `receivedQuantity` |
| Sales quotes | `GET/POST /sales-quotes`, `PUT/DELETE /:id`, `POST .../send\|accept\|reject\|cancel\|convert` | `DRAFT→SENT→ACCEPTED/REJECTED`; only ACCEPTED converts to DRAFT SO (copies line prices); no double convert; does not auto-confirm/reserve |
| Purchase RFQs | `GET/POST /purchase-rfqs`, `PUT/DELETE /:id`, `POST .../send\|accept\|reject\|cancel\|convert` | `DRAFT→SENT→ACCEPTED/REJECTED`; only ACCEPTED converts to DRAFT PO (copies line prices); no double convert; does not auto-submit/receive; permission `purchase_rfq` |
| Create SO | `POST /api/v1/sales-orders` | Starts **DRAFT**; line `unitPrice` may be omitted (server resolves from price list); qty > 0 and unit price ≥ 0 |
| Edit SO lines | `PUT /api/v1/sales-orders/:id` | DRAFT only; same price resolve / validation as create |
| Confirm | `POST .../confirm` | Body `{ warehouseId }` required; if customer has `creditLimit`, locks the customer and transactionally checks `open AR net + other uninvoiced CONFIRMED/PARTIALLY_SHIPPED/SHIPPED SO exposure + this order` (open credit notes reduce open AR); then reserves open qty (`reserved_quantity`); ATP shortfall → `409`; stores order `warehouseId` |
| SO shortage → PO | `GET /sales-orders/:id/purchase-shortage?warehouseId=`, `POST /sales-orders/:id/purchase-orders` | **DRAFT** SO only; shortage = open − available − covered by non-cancelled linked POs; creates **DRAFT** PO with `salesOrderId`; one SO → many POs; no auto-submit / no SO status change; active linked POs block SO cancel/delete |
| Cancel | `POST .../cancel` | `DRAFT` / `CONFIRMED` only; releases reservation when confirmed; active linked POs → 400 |
| Ship / unship | `POST .../ship\|unship` | Warehouse must match confirm; active sales invoice blocks unship; ship releases reservation then `OUTBOUND` (`serialTracked` lines need warehouse AVAILABLE `serialNumbers` → CONSUMED) and posts `Dr 6402/Cr 1405` at `item.unitCost` (`sales_order_ship`); unship restores original codes then `INBOUND` + re-reserves and reverses COGS (`sales_order_unship`); full unship → `CONFIRMED` |
| Sales returns | `GET/POST /sales-returns`, `PUT/DELETE /:id`, `POST .../confirm\|cancel\|receive` | Independent doc; optional `salesOrderId`; linked lines must reference SO lines, cumulative non-cancelled returns cannot exceed shipped quantity, and unit price comes from the source SO line; capacity is rechecked transactionally on confirm and receipt posting; confirm locks warehouse; `receive` → `INBOUND` + `sales_return`; `serialTracked` lines need CONSUMED `lines[].serialNumbers` → restore AVAILABLE (when `salesOrderId` is set, outbound source must match that SO); **does not** change SO `shippedQuantity` |
| Sales invoices | `GET/POST /sales-invoices`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|payments` (`issue` always 400 — must approve) | Source SO must be `PARTIALLY_SHIPPED`/`SHIPPED`; amount = Σ(**un-invoiced** shipped qty × price) as **tax-inclusive total** (doc currency), allowing segment invoices after later shipments; optional `currency`/`exchangeRate` (default base/`1`; foreign requires rate; issue/pay × rate into base GL); one DRAFT/`PENDING_APPROVAL` invoice per SO at a time (`active_source_key` guards draft uniqueness and is released after issue); optional `taxRateId`/`dueDate`; issue defaults `issuedAt date + customer paymentTermsDays`; `submit`→`PENDING_APPROVAL` + `ApprovalRequest`; final approve splits `taxAmount`/`netAmount` and posts GL→`ISSUED`; `DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_PAID→PAID`; cancel blocked when paid or POSTED journal exists; payments accept optional `bankAccountId` (default debit 1001); payments do not touch stock |
| Finance aging | `GET /finance/ar-aging?asOf&page&pageSize`, `GET /finance/ap-aging?asOf&page&pageSize` | Open `ISSUED`/`PARTIALLY_PAID` (invoices + credit/debit notes); invoice/bill `daysOutstanding` = calendar-date difference between the `BUSINESS_TIMEZONE` local date of `asOf` and `dueDate` (fallback issuedAt; CN/DN use issuedAt); lines include `dueDate`; paid = bank payments + advance applications + CN/DN→invoice applications (`appliedAt≤asOf`); invoice `openAmount` positive, credit/debit notes negative; `totalOpenAmount` net + `invoiceOpenAmount`/`noteOpenAmount`; buckets/totals are full-set, `lines`+`linesMeta` page the open-doc table; AR `sales_invoice:read`, AP `purchase_invoice:read` |
| Customer advances | `GET/POST /customer-advances`, `GET /:id`, `POST .../apply\|cancel` | Create posts immediately: `Dr bank\|1001 / Cr 2203`; `apply` to open SI (`Dr 2203 / Cr 1122`, bumps `paidAmount`; foreign applications use the advance and invoice historical rates and post the base difference to 6603 FX loss/gain); cancel only when unapplied (reverses journal); optional `salesOrderId`; permission `customer_advance` |
| Vendor advances | `GET/POST /vendor-advances`, `GET /:id`, `POST .../apply\|cancel` | Create posts immediately: `Dr 1123 / Cr bank\|1001`; `apply` to open PI (`Dr 2202 / Cr 1123`; foreign applications post the base difference to 6603 FX loss/gain); cancel only when unapplied; optional `purchaseOrderId`; permission `vendor_advance` |
| Tax rates | `GET /tax-rates?page&pageSize`, `POST /tax-rates`, `PUT/DELETE /tax-rates/:id` | List `{ data, meta }`; master `code`/`name`/`rate` (e.g. 0.13)/`isDefault`/`isActive`; permission `tax_rate` |
| GL accounts | `GET /gl/accounts?page&pageSize`, `POST /gl/accounts`, `PUT/DELETE /gl/accounts/:id`, `GET /gl/account-balances?asOf&page&pageSize` | Account/balance lists `{ data, meta }` (balances still full-load internally when page is omitted); types `ASSET\|LIABILITY\|EQUITY\|REVENUE\|EXPENSE`; tenant-seeded defaults (1001/1122/1123 prepaid/1403 WIP/1405 FG/2202/2203 unearned revenue/2211/2221/2222/3103 current-year profit/3104 retained/6001/6401/6402 COGS/6602); ASSET accounts may set `currency` (foreign cash); cannot change `type`/currency when used on POSTED journals (name/`isPostable` still allowed); balances include base + foreignBalance; permission `gl_account` |
| GL journals | `GET/POST /gl/journals`, `PUT/DELETE /:id`, `POST .../submit\|reverse` (manual `post` always 400 — must approve); `POST /gl/month-end-close`; `POST /gl/year-end-close`; `GET /gl/fx-exposure`; `POST /gl/fx-revaluation`; `GET /gl/cash-flow`; `GET/POST/PUT/DELETE /gl/cash-flow-mappings` | Manual journals require `entryDate` + balanced lines; `DRAFT→PENDING_APPROVAL→POSTED` (manual-only submit; submit checks OPEN period + balance); list `from`/`to` by `entryDate`; approve-post rechecks account `isPostable` and open accounting period; reverse creates opposite POSTED; month-end `{year,month}` closes REVENUE/EXPENSE into `3103` (`month_end_pl_close`); year-end `{year}` may finish P&L then transfers `3103`→`3104` (`year_end_pl_close`/`year_end_to_retained`, idempotent; month-end does not soft-close the period); FX revaluation adjusts open foreign AR/AP and foreign cash at closing rates ↔`6603` (`fx_revaluation`, re-runs use `#N`; manual foreign-cash lines need `foreignDebit|foreignCredit`+rate); cash-flow `method=direct\|indirect` (default direct classifies `1001` by counterpart, preferring category master; indirect = net income + mapped WC-role Δ, skipping P&L-close journals; investing/financing from non-operating cash counterparts; system seeds editable not deletable); invoice issue/pay and other business journals auto POSTED internally; permission `gl_journal` |
| Accounting periods | `GET /accounting-periods`, `POST .../ensure-year`, `POST .../:id/close\|reopen` | Monthly `YYYY-MM`; `OPEN\|CLOSED`; close/post lock the period row (Postgres; sqlite has no pessimistic lock); close blocks posting for that month and does not post P&L; reopen allowed; permission `accounting_period` |
| Bank accounts | `GET /bank-accounts?page&pageSize`, `POST /bank-accounts`, `PUT/DELETE /:id`, `GET .../:id/recon-candidates` | List `{ data, meta }`; linked ASSET postable GL account; delete blocked when statements exist; candidates are POSTED lines with remaining `openAmount` (partial matches allowed); permission `bank_account` |
| Bank statements | `GET/POST /bank-statements`, `PUT/DELETE /:id`, `GET .../match-suggestions`, `POST .../import\|confirm-matches\|match\|unmatch\|complete\|reopen` | DRAFT; `import` appends CSV/TSV (`format=auto\|signed\|debit_credit`; EN/ZH header aliases; signed amount or debit/credit columns; UI file or paste); `match-suggestions?dateWindowDays` (default 3) yields unique 1:1 exact-amount suggestions within date window; `confirm-matches` batch full-amount match in one TX; `match` may pass same-sign `amount`: bank-side remainder split + journal line may be consumed across multiple bank lines until full; `unmatch` DRAFT-only (merges same-date/memo split remainders); inflow↔debit, outflow↔credit; `opening+Σ(amount)=closing` and matched totals within journal lines → `RECONCILED`; `reopen`: `RECONCILED→DRAFT` clears `reconciledAt` so matches can change; permission `bank_statement` |
| Employees | `GET/POST /employees`, `GET/PUT/DELETE /employees/:id`, `POST .../restore` | Requires `organizationId`; optional unique `userId`; optional `baseSalary`/`pieceRate`/`commissionRate`; optional `contributionBase` + `siEmployeeRate`/`siEmployerRate`/`hfEmployeeRate`/`hfEmployerRate` (0–100%); optional `defaultShiftId` (work-shift master); piece-only without base still eligible; `ACTIVE\|INACTIVE`; soft-delete clears `userId`; `?deletedOnly=true`; permission `employee` |
| Work shifts / compare / roster | `GET /work-shifts?page&pageSize`, `POST /work-shifts`, `PUT/DELETE /work-shifts/:id`; `GET/PUT /shift-roster`, `POST /shift-roster/clear`; `GET /attendance/shift-report?from&to&employeeId?` | Shift list `{ data, meta }`; roster unique `(employeeId,workDate)`, null `shiftId`=explicit rest; compare prefers roster else default, rows include `source=ROSTER\|DEFAULT\|OFF\|NO_SHIFT`; roster days ignore weekday mask; shift HH:mm interpreted in `BUSINESS_TIMEZONE` (default Asia/Shanghai); overnight shifts collect punches by shift window (incl. next-day out punch); permission `attendance_record` |
| Punch devices | `GET /punch-devices?page&pageSize`, `POST /punch-devices`, `PUT/DELETE /punch-devices/:id`, `POST .../rotate-token`; `POST /attendance/punches/device-ingest` (`@Public`, Header `X-Punch-Device-Token`) | Device list `{ data, meta }`; `code`/`name`/`vendorFormat=GENERIC\|ATTLOG\|HIK_JSON`/`isActive`; token stored as sha256 only; create/rotate returns `plainToken` once; push parses by device format → `source=DEVICE:<code>`; **ATTLOG timestamps without offset are `BUSINESS_TIMEZONE` wall clocks** (explicit Z/offset stay absolute); CRUD permission `attendance_record`; ingest has no JWT |
| Attendance days | `GET/POST /attendance-records`, `PUT/DELETE /attendance-records/:id`; `GET /attendance/punches`; `POST /attendance/punches/import` | Unique per employee+date; `PRESENT\|ABSENT\|HALF_DAY\|REMOTE`; optional `hours`; only ACTIVE non-deleted employees; import CSV/JSON (optional `format`; badge=`employee.code`) → `punch_events`, upserts `PRESENT` when no day row (does not overwrite); `externalKey` dedupe; list filters `employeeId`/`from`/`to`; permission `attendance_record` |
| Leave policies / balances | `GET /leave-policies?page&pageSize`, `POST/PUT/DELETE /leave-policies`; `GET/PUT/DELETE /leave-entitlements`; `GET /leave-balances?page&pageSize`; `POST /leave-balances/accrue`; `POST /leave-balances/carryover` | Policy/balance lists `{ data, meta }`; natural year; policy `accrualMode=FULL\|MONTHLY` + `carryoverMaxDays`; employee annual-days override wins; balance `GET` is read-only; `accrue` idempotent ensure + catch-up through target month; `carryover` writes remaining (≤ cap) into next year `carriedInDays`/`grantedDays`; `UNPAID` disallowed; permissions `leave_policy` / `leave_balance` |
| Leave requests | `GET/POST /leave-requests`, `PUT/DELETE /:id`, `POST .../submit\|approve\|reject\|cancel` | `ANNUAL\|SICK\|PERSONAL\|UNPAID`; start/end must share a calendar month; `DRAFT→SUBMITTED` (creates `ApprovalRequest`) → final `APPROVED`; domain `approve`/`reject` thin-wrap shared approval; reject/cancel-pending → `DRAFT`; entitlement types consume on final approve / release on cancel APPROVED (400 if insufficient); approved cancel blocked when payroll month is POSTED/PAID; permission `leave_request` (decide also via `approval_request:update`) |
| Overtime requests | `GET/POST /overtime-requests`, `PUT/DELETE /:id`, `POST .../submit\|approve\|reject\|cancel` | `workDate` + `hours`; same shared `ApprovalRequest` path as leave; POSTED/PAID payroll month blocks approved cancel; permission `overtime_request` |
| Payroll GL mapping | `GET/PUT /payroll-gl-mapping` | One row per tenant; defaults expense `6602`, wages payable `2211`, SI/HF payable `2241`; expense must be EXPENSE, payables LIABILITY + postable; post/payout read this mapping; permission `payroll_run` |
| Payroll runs | `GET/POST /payroll-runs`, `GET /:id`, `POST .../recalculate\|post\|payout\|cancel` | By year/month; gross/net/employer as before; `post`→`POSTED` uses mapped accounts Dr expense=Σ(gross+employer), Cr wages=Σnet, Cr social=Σ(employee+employer); `payout` clears open net on mapped wages payable / Cr bank or `1001`; permission `payroll_run` |
| Ops dashboard | `GET /dashboard/summary` | Open PO (`SUBMITTED`/`PARTIALLY_RECEIVED`) and SO (`CONFIRMED`/`PARTIALLY_SHIPPED`) counts, reorder suggestion count, AR/AP open totals; requires `purchase_order:read`+`sales_order:read`+`stock:read`+`sales_invoice:read` |
| Sales credit notes | `GET/POST /sales-credit-notes`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|payments\|apply` (`issue` always 400; approval required) | Source return must be `PARTIALLY_RECEIVED`/`RECEIVED`; amount = Σ(received×price); one active CN per return; `submit`→`PENDING_APPROVAL` (`SALES_CREDIT_NOTE`); final approve issues+posts→`ISSUED`; `apply` onto same-customer same-currency open SI (partial; bumps both `paidAmount`; `sales_credit_note_applications`; no GL); `paidAmount` = refunds + applications; refunds accept optional `bankAccountId` (default credit 1001); does not mutate invoice totals or stock |
| Purchase invoices | `GET/POST /purchase-invoices`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|payments` (`issue` always 400 — must approve) | Source PO must be `PARTIALLY_RECEIVED`/`RECEIVED`; **invoice lines** `quantity`/`unitPrice` (default seed remaining receivable qty × PO price; create/update may edit); header = Σ(lines); **three-way match lite** vs PO received qty/price with tenant `apMatchQtyTolerancePct` (default 0) / `apMatchPriceTolerancePct` (default 2), hard-block on submit/approve; optional `currency`/`exchangeRate`/`dueDate`; one DRAFT/`PENDING_APPROVAL` per PO at a time; `submit`→approve issues and posts; payments optional `bankAccountId` (default credit 1001) |
| Purchase debit notes | `GET/POST /purchase-debit-notes`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|payments\|apply` (`issue` always 400; approval required) | Source return must be `PARTIALLY_RETURNED`/`RETURNED`; amount = Σ(returned×price); one active DN per return; `submit`→`PENDING_APPROVAL` (`PURCHASE_DEBIT_NOTE`); final approve issues+posts→`ISSUED`; `apply` onto same-vendor same-currency open PI (partial; bumps both `paidAmount`; `purchase_debit_note_applications`; no GL); `paidAmount` = settlements + applications; does not mutate bill totals or stock |
| Stock levels | `GET /api/v1/stock-levels?page&pageSize&itemId&warehouseId&binId&lotCode` | `{ data, meta }`; equality filters; DTO includes `binId` / `lotCode` / on-hand / reserved / available; unique key includes bin+lot |
| Reorder suggestions | `GET /api/v1/stock-reorder-suggestions?page&pageSize&warehouseId` | `{ data, meta }` (compute full set then slice); active items with `reorderPoint`; `projectedAvailable = available + openPurchase` (`DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED` unreceived); default tenant-wide ATP (excludes in-transit WH) + all open POs (incl. unassigned); optional warehouse counts only POs locked to that WH; `suggestedQuantity = reorderPoint - projectedAvailable`; `stock:read` |
| Adjust stock | `POST /api/v1/stock-adjustments` | `{ itemId, warehouseId, binId?, lotCode?, quantity, reason, serialNumbers? }`; signed qty; `reason` required (trim nonempty, ≤200) → `ADJUSTMENT` movement; `serialTracked` requires integer qty and equal-length `serialNumbers` (positive = register AVAILABLE, negative = consume CONSUMED) |
| Stocktake | `GET/POST /stocktakes`, `PUT/DELETE /:id`, `POST .../submit\|cancel\|refresh-system\|post` | `DRAFT→COUNTED→POSTED`; post refreshes on-hand system for **non-serial** lines; **serial-tracked** lines keep COUNTED snapshot so variance codes stay valid; posts `ADJUSTMENT` + `referenceType=stocktake`; `serialTracked` lines with \|variance\| > 0 need equal-length `serialNumbers` (plus registers / minus consumes); does not change reserved; negative variance cannot drive on-hand below reserved |
| Transfer orders | `GET/POST /stock-transfer-orders`, `PUT/DELETE /:id`, `POST .../issue\|receive\|cancel` | `DRAFT→ISSUED→PARTIALLY_RECEIVED\|RECEIVED`; issue FIFO source → in-transit (same lots); receive transit → dest DEFAULT; `referenceType=stock_transfer`; `serialTracked` lines require equal-length codes on create (stored on line); issue/receive relocate SN warehouse while AVAILABLE (partial receive needs explicit subset); DRAFT does not reserve |
| Instant transfer | `POST /api/v1/stock-transfers` | `{ itemId, fromWarehouseId, toWarehouseId, quantity, serialNumbers? }`; wraps create→issue→receive; tracked items need equal-length codes; permission remains `stock:update` |
| Movements | `GET /api/v1/stock-movements?page&pageSize&itemId&warehouseId&type&from&to` | `{ data, meta }`; DTO includes `reason` (set for manual adjust; usually `null` elsewhere) |

Request-body validation: login, organization writes, price-list writes, and sales-return writes use `class-validator` DTOs to check field types, required values, price-list line UUIDs / non-negative unit prices, and return line quantity / non-negative unit price before service calls. **TypeScript interfaces are erased at runtime**, so `@Body()` must use DTO classes (see `modules/*/dto`) or the global `ValidationPipe` silently skips validation. Services still enforce trimmed non-empty values, tenant scope, references, and business rules.

### Web console

```bash
pnpm dev:api
pnpm dev:web   # http://localhost:3000 → /login
```

- Session in `localStorage` key `silky.auth`
- Demo accounts match Seed
- Home ops dashboard, master soft-delete/restore (“show deleted”), approvals console (PO/SO/transfer/returns/WO/subcontract/leave/OT/manual GL journal/sales+purchase invoice multi-step pending approve/reject + per-type flow config with amount/role/user-matrix steps; cannot change a document type’s flow while requests are pending), HR work-shift master / employee default shift / shift compare report + employees + attendance + leave balances (FULL/MONTHLY accrue + carryover) + leave/OT via shared approval + payroll runs (base/piece/commission/SI-HF; GL mapping + partial net payout), manufacturing multi-level BOM/work orders (LEAF flatten or STOP_AT_MAKE intermediates; submit→approve→issue→complete/scrap) + subcontract console + manual/demand-driven MRP→DRAFT PO, stock levels (on-hand / reserved / available), reorder suggestions → DRAFT PO, stocktake (serial lines need |variance| codes), quality console (pass/fail), serial console, adjust with required reason, transfer orders (submit→approve issue/receive) + instant transfer, movement ledger, purchase RFQ → DRAFT PO / PO submit→approve→receive / purchase invoices / debit notes / SO submit→approve (warehouse reservation) / ship / unship / sales invoices / credit notes, finance console aging + tax rates + COA + journals (`entryDate`/reverse) + month-end/year-end P&L + cash-flow direct+indirect + balances + soft period close + bank recon (multi-format CSV/TSV file/paste + bidirectional partial match) + open-doc pay, org tree + RBAC provisioning
- Domain list pagination uses dedicated `load*Page` + `Pager` and only requests the current page; do not put page state in the full-page `refresh` dependency, or every page click refetches masters and other documents. Full refresh is only for the first load and post-write synchronization; dropdowns often dual-load with `pageSize=100`.
- Organization page trees orgs (incl. `type=DEPARTMENT`), binds users, and provisions roles/users via `/organizations`, `/permissions`, `/roles?page`, `/users?page`; role/user tables page, assignment checkboxes use live lists.
- UI visual contract: root `DESIGN.md` (SAP-inspired; read before changing panels).

Smoke:

```bash
pnpm smoke:neon           # DATABASE_URL connectivity only (never prints secrets)
pnpm smoke:neon:latency   # Neon real RTT (connect + repeated SELECT 1; never prints secrets)
pnpm smoke:business       # same coverage plus DEFAULT bin / bin CRUD, soft-delete recreate same sku/bin code, receive lot slice, unreceive preserves other lots, quality lite (inspectionRequired receive holds ATP → pass releases / fail scraps + PENDING blocks unreceive), serial lite (serialTracked PO receive AVAILABLE → instant transfer relocate → SO ship CONSUMED → unship restore → unreceive void + missing/stray codes 400 + positive adjust register + WO complete register + WO·SCO issue CONSUMED + WO·SCO cancel restore + QI fail consume held codes + purchase-return void + sales-return restore + stocktake ± register/consume), aging credit-note signed open, CN/DN apply onto SI/PI, stocktake by bin+lot, transfer lot preserve, trading multi-step approval (amount threshold / role 403 / ANY·ALL / user-matrix ANY·ALL), manual GL journal / sales+purchase invoice/credit/debit submit→approve→POSTED/ISSUED, manufacturing multi-level BOM/work centers+routings (WO op snapshot/report; PENDING ops gate FG complete; capacity load+FORWARD/BACKWARD cross-day split APS lite + objective/optimizeBest + kit-status/kit-lock/requireKit + WC changeover + FG→FG matrix)/WO issue+complete (WIP GL 1403/1405)/WO scrap (work_order_scrap Dr 6401/Cr 1403)/subcontract issue→receive (subcontract_issue/fee/complete + backflush + linked PO blocks normal receive, AP invoice OK)/FG ship COGS 6402 + STOP_AT_MAKE child→parent intermediate + manual/demand-driven MRP→DRAFT PO (incl. LEAF intermediate level-net), period close blocks submit/post, bank recon match/multi-format CSV·TSV import/bank-side split + journal-side partial match/reopen+unmatch, journal reverse, month-end P&L (period stays OPEN) + year-end close idempotent + cash-flow direct/indirect + category-master seed (1122 operating/asset) + doc FX USD×rate base GL + punch import/device push (CSV·ATTLOG·HIK_JSON→PRESENT + externalKey skip + device-ingest LATE) + work-shift master/default shift/LATE shift-report, HR leave/OT via ApprovalRequest + leave balance consume/over-limit/release + payroll post/payout (incl. WO production hours) + accrual and payout journals, ops dashboard summary
```

### Neon region & latency (local dev)

US-region Neon often adds hundreds of ms–seconds of RTT from East Asia offices and slows smoke runs. The team uses **Singapore** Neon (host contains `ap-southeast-1`). Measure latency:

```bash
pnpm smoke:neon:latency
# or: node scripts/bench-neon-latency.mjs --rounds=20
```

Output includes `connectMs` (TLS/auth) and warm `select1` min/avg/p50/p95/max — **never** prints `DATABASE_URL`. Sample (2026-03, office net → `ap-southeast-1` pooler): `connectMs ≈ 370`, warm `SELECT 1` `avg ≈ 56ms` (`p95 ≈ 56ms`). If `connectMs` stays >1s or RTT `avg` >200ms, check region / non-pooler host first.

---

## 4. Dependency security & pins (important)

### 4.1 Frontend security floor (RSC CVEs)

| Package | Repo floor | Notes |
| --- | --- | --- |
| `next` | `^15.5.9` | RCE (≥15.5.7) and DoS/source leak (≥15.5.9) |
| `react` / `react-dom` | `^19.2.2` | Aligned with RSC patch line |

Do **not** jump to Next 16 / newer React just because `pnpm outdated` says so — check advisories and migration cost first.

### 4.2 TypeORM

- Pin **`0.3.31`** (CVE-2026-73651).
- `outdated` may show `1.x` — that is a different major line; do not treat as a 0.3 patch.

### 4.3 Removed dead type packages

| Package | Action |
| --- | --- |
| `@types/bcryptjs` | Removed; `bcryptjs@3` ships types |
| `@types/uuid` | Removed; `uuid@14` ships types |

### 4.4 Zod

- `@silky/config` uses **Zod 4** (`^4.6.6`).
- Custom issues use `code: 'custom'`.

### 4.5 pnpm overrides

Mirror registries often lack npm audit API. Audit via:

```bash
pnpm audit --registry https://registry.npmjs.org
```

Overrides live in [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) (pnpm 12 no longer reads `package.json` `pnpm.overrides`), including `semver: ^7.8.6` for the nx transitive ReDoS advisory.

### 4.6 `nx`

- ≥22.7.9 (≈22.7.12). Day-to-day scripts use `pnpm`; nx is workspace tooling.

### 4.7 Intentionally not upgraded

| Package | Status | Why |
| --- | --- | --- |
| NestJS | 11.x | Nest 12 is a feature major |
| Next.js | 15.5.x | Already on RSC patches; 16 needs separate evaluation |
| TypeScript | 5.x | Do not chase outdated into 7 |
| dotenv | 16.x | Non-urgent |

---

## 5. Registry & install

- Local may use `registry.npmmirror.com`.
- Always audit with `--registry https://registry.npmjs.org`.
- `allowBuilds` disables `better-sqlite3` native builds; local SQLite uses **sql.js**.

---

## 6. Docker / CI

- Compose: `docker-compose.yml` + `.env.docker.example` → copy to `.env.docker`
- Images: `deploy/api`, `deploy/web`, `deploy/nginx`
- **Nginx must stay `nginx:1.30.9-alpine-slim`**; no floating `latest` / `alpine` / `stable`. See [`DEPLOYMENT_EN.md`](./DEPLOYMENT_EN.md)
- CI: `.github/workflows/ci.yml` (typecheck + audit; Docker matrix builds api/web/nginx in parallel)
- Nginx CI step needs `load: true` so `docker run` can assert `1.30.9` on the local daemon

---

## 7. Web UI: Tailwind v4 + shadcn/ui

- Theme/components in `packages/ui`; `apps/web` imports CSS via relative path + PostCSS/`@tailwindcss/postcss`.
- Dual `components.json` (`apps/web` + `packages/ui`): run `pnpm dlx shadcn@latest add <component>` from `apps/web`.
- Official Cursor skill checked in: `.cursor/skills/shadcn/` (also `.agents/skills/shadcn/`).
- **React 19.3 event types**: `@types/react` deprecates `FormEvent` (it does not map to a real DOM event). Use `SubmitEvent` for form `onSubmit` handlers (`import { type SubmitEvent } from 'react'`); use `ChangeEvent` / `InputEvent` / `SyntheticEvent` when those fit better. Panels and the login page already use `SubmitEvent`.

### Sidebar scrolling

`AppShell` uses `h-dvh` + `overflow-hidden` to stay within the viewport. The sidebar and main content each own a scroll container: the sidebar uses `overflow-y-auto`, while main uses `overflow-y-auto` + `scrollbar-gutter: stable`. Do not delegate page scrolling to the document or use `position: fixed` without preserving the two-column layout. Keep `.page` / `.panel` at `min-width: 0` to prevent wide content from causing horizontal overflow and changing the scroll area.

### Light / dark themes

- `apps/web/src/components/theme-provider.tsx` owns theme state, persists `silky-erp-theme` in `localStorage`, and toggles `.dark` on `<html>`. The login page and console share `ThemeToggle`; do not implement separate theme state per page.
- Define paired semantic CSS variables (`--background`, `--foreground`, `--card`, `--sidebar`, etc.) in `packages/ui/src/styles/globals.css`. Prefer semantic tokens such as `bg-background` and `text-foreground` in components; hard-coded light backgrounds will not follow dark mode.
- Theme changes use the View Transition API for a circular reveal from the click point. Child transitions are disabled while the snapshot is captured so cards, buttons, and text do not change color at different rates. Unsupported browsers and reduced-motion preferences switch immediately. Do not restore global per-element theme color transitions.
- Native scrollbars use semantic colors that follow the theme; do not introduce JavaScript virtual scrolling just to style them.
- The App Router reads the saved preference on the client after initial render. To eliminate a brief flash on refresh, design a server-readable preference (for example a cookie); do not access `localStorage` during server rendering.

### Stable initial loading and layout

- The fixed viewport shell keeps document height stable; long pages scroll inside the main content area. When investigating, compare `document.documentElement.scrollHeight`, `main.clientHeight`, and `main.scrollHeight`; normal content growth is not a viewport jump.
- Use stable skeletons/status placeholders so sections do not repeatedly appear/disappear as independent requests resolve. Keep status-banner height reserved, and use `min-width: 0` on pages and panels to prevent horizontal overflow.
- Do not make purchase/sales refresh callbacks depend on form defaults populated by the response; changing those defaults can recreate callbacks and trigger duplicate request batches. Use functional state updates. Load inventory's initial independent requests in parallel and coordinate their completion before revealing the full content.

### Check API and database readiness before login

`/api/v1/health` only proves the health route responds; it does not prove that the database is connected, initialized, or seeded. Do not use the first login request as a way to wake/probe the backend or database.

- Backend `/api/v1/health/ready` runs `SELECT 1`. The web app polls this readiness endpoint before sending `/auth/login`; if the bounded wait expires, surface a clear error instead of swallowing the login error or presenting it as invalid credentials.
- API and Web run as separate processes in local development. For first-login failures, check API startup logs, `/health`, and `/health/ready`, then inspect the login request status/response in the browser Network panel. With Neon/Postgres, distinguish a cold start or unavailable connection from bad credentials.
- When changing readiness behavior, verify both API and Web typechecks, the readiness endpoint response, and that the frontend waits and gives a clear timeout message when the API is not ready.

---

## 8. Release checklist

- [ ] `pnpm audit --registry https://registry.npmjs.org` clean or residual assessed
- [ ] `pnpm typecheck`
- [ ] `pnpm --filter @silky/web build`
- [ ] API boots with `DB_TYPE=postgres`; `pnpm smoke:business` when API is up
- [ ] No real `DATABASE_URL` / JWT in docs or commits
- [ ] New entities use portable column types and are registered in `ALL_ENTITIES`
- [ ] Tenant-scoped APIs use `RequestContext` / JWT — never restore `x-tenant-id`
- [ ] nginx Dockerfile remains the patched exact tag (`1.30.9-alpine-slim`)

---

## 9. Path cheat sheet

| Path | Purpose |
| --- | --- |
| `pnpm-workspace.yaml` | workspaces + overrides + allowBuilds |
| `packages/config/src/env.ts` | env validation (Zod 4) |
| `packages/database/src/column-types.ts` | dual-DB time columns |
| `packages/ui/src/styles/globals.css` | shadcn + Silky tokens |
| `packages/ui/src/components/*` | shadcn component sources |
| `.cursor/skills/shadcn/` | official shadcn Cursor skill |
| `apps/api/src/auth/*` | JWT |
| `apps/api/src/bootstrap/seed.service.ts` | permission sync + `SEED_DEMO` / `BOOTSTRAP_ADMIN_*` |
| `packages/database/src/migrations/` | Postgres baseline migrations |
| `scripts/api-entrypoint.sh` | production migrate-then-start |
| `scripts/smoke-business-flow.mjs` | business smoke |
| `scripts/test-neon-connection.mjs` | Neon connectivity |
| `scripts/bench-neon-latency.mjs` | Neon real RTT (`pnpm smoke:neon:latency`) |
| `scripts/reinit-postgres.mjs` | Wipe Neon `public` schema (destructive; then `pnpm dev:api` sync+seed) |
| `deploy/nginx/Dockerfile` | nginx **1.30.9-alpine-slim** pin |
| `docs/DEPLOYMENT.md` | container deploy notes |
| `.github/workflows/ci.yml` | CI |
