# Silky ERP — 开发笔记

> 中文（默认） · [English](./DEV_NOTES_EN.md)

记录已确认的技术决策、Phase 1 业务接口备忘、踩坑与依赖安全处理，供后续迭代对照。日期以仓库内实际落地为准（约 2026-03 / 持续更新）。

权威文档（中文默认，英文见同名 `*_EN.md`）：`ARCHITECTURE.md`、`CODING_STANDARDS.md`、`NAMING_CONVENTIONS.md`、`UI_GUIDELINES.md`、`SECRETS.md`、`DEPLOYMENT.md`。

---

## 1. 产品与架构基线

| 项 | 结论 |
| --- | --- |
| 路径 | **1B**：借鉴 Ever Gauzy 架构，**不拷贝**其源码（避免 AGPL 与巨型 Yarn monorepo 包袱） |
| 前端 | React + Next.js App Router（`apps/web`） |
| 后端 | NestJS + TypeORM + CQRS 预留（`apps/api`） |
| 包管理 | **pnpm** workspaces（`packageManager` 已钉死） |
| 首期模块 | 组织/RBAC、库存（含质检 lite + 序列号 lite）、制造雏形（`manufacturing`：多层 BOM+工作中心/工艺路线+工单领料/倒冲/完工+WIP 总账+钉扎+委外加工 lite+手工/需求驱动 MRP 分层净算）、采购、销售、简易应收/应付 + 总账加深（`finance`：期间软关账+月结/年结损益/银行对账双向部分勾对+多格式 CSV/TSV 文件或粘贴/凭证 entryDate+冲销）、人事加深雏形（`hr`：员工月薪+离职日按比例+考勤+请假/加班+简易薪资） |
| 多租户 | 共享 schema + `tenantId`；租户来自 JWT，禁止裸信 `x-tenant-id` |
| 数据库 | Neon PostgreSQL（`DB_TYPE=postgres`）+ sql.js SQLite 本地快启 |
| 国际化 | `@silky/i18n`（zh-CN/en）；API `Accept-Language` 默认中文；Web `silky.locale`；领域文案按模块迁 key |

---

## 2. 本地运行要点

### API 必须用 SWC，不要用 plain `tsx`

TypeORM / Nest **legacy decorators** 与 `tsx`（esbuild）不兼容，会在实体装饰器处报错（`constructor` undefined）。

```bash
pnpm dev:api   # node --watch --import @swc-node/register/esm-register
```

配置见 `apps/api/.swcrc`（`legacyDecorator` + `decoratorMetadata`）。

### 域服务拆分 + Vitest 关键单测

> **持续约定（勿回潮）**：门面稳定、实现按子域拆分、Controller/跨模块只注门面、巨型文件先删死代码再抽同伴/面板、纯逻辑进 `*.util.ts`。完整原则与禁令见 [`CODING_STANDARDS.md`](./CODING_STANDARDS.md)「可维护性」、[`ARCHITECTURE.md`](./ARCHITECTURE.md)「门面 + 子服务」。

`inventory` / `sales` / `finance` / `purchase` / `manufacturing` / `hr` 按子域拆成 Nest 子服务，门面类名（`InventoryService` 等）与对外方法不变；Controller / 跨模块注入仍只依赖门面。物理目录按子域分文件夹（类名与 HTTP 路径不变）：`finance` 根仅留 module/门面，业务在 `ar-ap/`、`gl/`、`bank/`、`periods/`；`manufacturing` 根留 module/门面/controller/`mrp.service`，业务在 `wo/`、`sco/`、`resources/`；`hr` 根留 module/门面/controller/`hr-date.util`，业务在 `employees/`、`punch/`、`shifts/`、`leave/`、`payroll/`。

| 门面 | 主要子服务 |
| --- | --- |
| `InventoryService` | `InventoryItemService`（物料 + 补货建议）、`InventoryLocationService`（仓/库位）、`InventoryLotService`（批次主档）、`StockQueryService`（水位/流水查询）、`StockEngineService`（调整/预留/冲回）、`QualityInspectionService`（入库质检挂预留）、`SerialNumberService`（序列号登记/消耗）、`StockTransferService`、`StocktakeService` |
| `SalesService` | `CustomerService`、`PriceListService`、`SalesOrderService`（CRUD/审批）、`SalesOrderFulfillmentService`（出货/冲销出货）、`SalesQuoteService`、`SalesReturnService` |
| `PurchaseService` | `VendorService`、`PurchaseOrderService`（CRUD/审批/SO 关联）、`PurchaseOrderFulfillmentService`（收货/冲回收货/委外收货推进）、`PurchaseRfqService`、`PurchaseReturnService` |
| `ManufacturingService` | `BomService`、`WorkCenterService`、`RoutingService`、`WorkOrderService`（CRUD/审批）、`WorkOrderIssueService`（齐套/领退料）、`WorkOrderFulfillmentService`（报工/完工/报废/取消；经 `InventoryService.adjustStock` + `GlService` WIP）、`SubcontractOrderService`（CRUD/审批）、`SubcontractOrderIssueService`（发/退料）、`SubcontractOrderFulfillmentService`（收回/取消）、`MrpService` |
| `FinanceService` | `ArInvoiceService`、`ArCreditNoteService`、`ApInvoiceService`、`ApDebitNoteService`、`AgingService`、`AdvanceService`；并列导出 `GlService`（薄门面 → `GlCoaService` / `GlJournalService` / `GlDocumentPostingService` / `GlCloseFxService` / `GlCashFlowService`）、`AccountingPeriodService`、`BankReconService`（薄门面 → `BankAccountService` / `BankStatementService`）；HTTP 由 `FinanceArApController` / `FinanceGlController` / `FinancePeriodsController` / `FinanceBankController` 分摊（路径不变） |
| `HrService` | `HrEmployeeService`（员工+考勤）、`PunchDeviceService`（打卡设备/token）、`PunchIngestService`（打卡导入+设备推送）、`WorkShiftService`（班次主档+对照报表）、`LeaveRequestService`、`OvertimeRequestService`、`PayrollService` |

纯函数抽到同目录 `*.util.ts`（如 `gl-math`、`sales-credit`、`lot-filter`、`finance-notes`、`finance-payment`、`payroll-math`、`bom-explode`、`wo-cost`、`leave-balance`、`cash-flow`、`fx`、`punch-ingest`、`punch-vendor`、`shift-attendance`、`bank-statement-csv`、`bank-recon`、`ap-three-way-match`、`pl-close`）。`@silky/api` 用 Vitest 覆盖税拆分、凭证平衡、信用敞口、CLOSED 批次过滤、薪资日/时薪、多层 BOM 展开、WIP 释放金额、假期余额扣减、现金流分类、单据外币折算、打卡 CSV/ATTLOG/HIK_JSON 解析、班次迟到/跨夜/工作日掩码、银行对账单多格式导入、对账建议勾对、AP 三单匹配容差、年结转留存等（`pnpm --filter @silky/api test` 或根目录 `pnpm test`）；端到端仍用 `pnpm smoke:business`。

### API 是原生 ESM：相对路径要写 `.js` 后缀

`apps/api/package.json` 为 `"type": "module"`，仓库 `tsconfig.base.json` 使用 `module` / `moduleResolution`: **`NodeNext`**。在此规则下相对 import 必须带扩展名，且写的是 **emit 后的说明符**：

```ts
// 源文件是 auth.module.ts，import 仍写 .js（Node/TS NodeNext 约定）
import { AuthModule } from './auth/auth.module.js';
```

这不是笔误。对比走 `"module": "commonjs"` 的工程（如部分内部 CJS monorepo）可以省略扩展名；Silky API 若改成 CJS / Bundler 解析才能去掉后缀，但会偏离「ESM + SWC 直接跑 TS」选型。Web（Next）用 `moduleResolution: Bundler`，不受此约束。

### 环境变量加载顺序

实体装饰器在 import 时就会读 `DB_TYPE`（`dateTimeType()`）。`main.ts` 必须先 `loadEnv()`，再动态 `import('./app.module.js')`。

`.env` 放在仓库根；从 `apps/api` 启动时由 `@silky/config` 回退查找 `../../.env`。

### Neon / Postgres 延迟优化（连接池 / 预热 / 缓存）

- `DATABASE_URL` 使用 Neon 的 `-pooler` 主机；跨境直连会放大 TLS 与建连开销。
- 本地 PostgreSQL：`DB_TYPE=postgres`、`DB_SSL=false`、`DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/silky_erp`。开发环境由 `synchronize` 建表；生产环境用 `pnpm migration:run`（迁移文件在 `packages/database/src/migrations`）。本地库不会触发 Neon pooler 警告或默认保活。
- 业务日期按 `BUSINESS_TIMEZONE`（默认 `Asia/Shanghai`）计算，影响自动凭证、收付款、薪资出款等由 `new Date()` 推导的 `entryDate`。
- 主数据唯一索引由 `1733800000000-MasterDataUniqueIndexes` 建立（用户 email、物料 SKU、客户/供应商/仓库/组织/角色/价目表 code、权限 resource+action）；迁移前会检查重复行并拒绝执行，需先人工清理。
- 核心父子表外键由 `1733900000000-CoreForeignKeys` 建立（用户/员工/库位/库存水位/订单行/总账分录/收付款/薪资行/退货/调拨/盘点行），迁移前检查孤儿数据；主数据删除仍以应用层软删和引用检查为主。
- node-postgres 池统一在 `packages/database/src/data-source.ts` 配置：`DB_POOL_MAX`、`DB_CONNECT_TIMEOUT_MS`（默认 20s）以及 TCP keepalive。不设客户端 query timeout，避免极慢的跨境查询被客户端提前中断。
- `UserEntity.roles` / `RoleEntity.permissions` **不再使用 `eager: true`**：TypeORM 0.3.31 在 eager 关系上再显式传 `relations` 会卡死查询。所有读取必须按需显式写 `relations`（登录/刷新用 `['roles','roles.permissions']`，用户列表只用 `['roles']`）。
- `DatabaseWarmupService` 在应用启动时执行一次 `SELECT 1` 预热连接。开发环境的 Neon 默认每 4 分钟 ping 一次，用于缓解 Neon 免费计划无法关闭 scale-to-zero 的问题；本地 PostgreSQL 不启用默认保活。该保活会消耗 Neon 计算额度，可用 `DB_KEEPALIVE_MINUTES=0` 关闭，或设置正数自定义间隔。生产环境默认不开启。
- 销售/采购/财务/组织面板高频读取的参考列表（物料、仓库、客户、供应商、价目表、税率、科目、角色、权限、用户、组织）使用 `apps/api/src/common/ttl-cache.ts` 的进程内 TTL 缓存，默认 `CACHE_TTL_MS=300000`（5 分钟），**缓存键含 `p{page}:s{pageSize}`**。写操作按租户前缀失效；并发未命中会合并为一次查询。应用启动后预热权限，以及角色/用户常用页（20 与 100）与组织全量，避免首次打开组织/权限页再等重查询。
- 读路径热列表统一返回 `{ data, meta }`（`page`/`pageSize`，默认 20、上限 100）：业务单据（PO/SO/退货/报价/询价/发票/工单/BOM/工艺/水位/盘点/调拨/流水/补货切片、请假/加班/薪资、凭证/对账单等）与主数据（客户/供应商/物料/仓/批次/员工/价目表/税率/科目/银行账户/班次/打卡设备/假期政策/用户/角色）。科目余额 HTTP 传 `page`/`pageSize` 时分页；结账/现金流/FX 等内部调用不传页参则仍拉全量。组织树与权限目录仍全量。Web 管理台表区 `Pager` 翻页，下拉常双载（表 20 / 选项 100）。
- Web 的 `apps/web/src/lib/api/`（`client.ts` 请求层 + 按域 `*Api` barrel）对 GET 做 2 秒去重/短缓存：React StrictMode 的双次 effect、同页多个面板同时读取 `/users`、`/organizations` 时只会发一次网络请求；任何写请求成功后立即清空 GET 缓存，面板随后的 `refresh()` 仍读到最新数据。
- 进程内缓存不跨实例：多 API 副本部署时应换 Redis / `@nestjs/cache-manager`，或接受每个实例最长一个 TTL 的短暂陈旧。

### 水位维度变更（库位+批次）

水位唯一键现为 `tenantId + itemId + warehouseId + binId + lotCode`。非生产环境靠 TypeORM `synchronize`：若 Neon/Postgres 已有**无** `bin_id` 的 `stock_levels` 行，会报 `column "bin_id" ... contains null values`。给已有表加 **NOT NULL** 列（如 `gl_journals.entry_date`）时，实体需带可同步的 `default`，否则 sql.js 重建临时表会因旧行缺值失败；本地也可删 `SQLITE_PATH` 文件重建。

**保留数据（推荐）**：先停 API，再跑 `pnpm db:backfill-bins`（`scripts/backfill-bin-lot-postgres.mjs`）为各仓补 `DEFAULT` 库位并回填水位/流水/盘点行，然后重启 API。

**可清空库**：`pnpm db:reinit-postgres` 后重启 API 同步建表 + seed。本地 sqlite 则删库文件后重启。`lotCode=''` 表示无批次（不建主档）；非空批次有 Lot 主档，历史水位可用 `pnpm db:backfill-lots` 回填。

SO 确认/批准时按仓内 FIFO **软预留**（匿名计数）。出货时**始终 FIFO 释放预留**；可选 `binId`+`lotCode` 只决定物理出库切片（可与预留切片不同）。省略切片则仓内 FIFO 出库。PO unreceive / SO unship 省略切片时按历史流水 LIFO 反演，避免误扣其它批次。即时调拨返回的 `from`/`to` 水位是**仓级合计**（`binId`/`lotCode` 为空，不是真实切片行）。

生产 Postgres：`synchronize=false`，依赖 `packages/database/src/migrations` + `pnpm migration:run`（Docker 入口自动执行）。本地非生产 sqlite 仍可用 synchronize。薪资运行用 `activePeriodKey`（可空唯一）防止同租户同月并发双开。

制造新增字段由迁移 `1734320000000-ManufacturingIssueWipSnapshots` 创建：`work_orders.kit_locked`、`work_order_lines` / `subcontract_order_lines` 的 `issued_wip_amount` 与 `issued_wip_layers`（JSON 成本层）。迁移前已发料的旧行没有成本层，按旧数据回退当前 firm PO 价；迁移后每次发料（含零成本）都会记录一层，退料按后进先出消耗对应层。

财务/销售/采购新迁移：`1734330000000-ApPaymentBankAccount`（AP/借项付款银行）、`1734340000000-ArPaymentBankAccount`（AR/贷项退款银行）、`1734350000000-PaymentTermsDueDate`（客户/供应商账期 + 发票/账单到期日）、`1734360000000-CustomerVendorAdvances`（预收/预付订金及核销表）、`1734370000000-CreditDebitNoteApplications`（贷/借项核销到 SI/PI）。银行账户可空，旧数据回退 `1001`；账龄到期日按 `BUSINESS_TIMEZONE` 自然日；外币订金核销的汇率差额进 `6603`；贷借项对发票核销同币种、不过账（签发已冲 1122/2202）。

库存主档（物料 sku、仓库 code、库位 `(warehouseId,code)`、批次 `(itemId,code)`）唯一约束为部分索引 `WHERE deleted_at IS NULL`（migration `173421…-SoftDeletePartialUniques`）：软删后可重建同 code；恢复时若活行已占用同 key 则 400。

AR/AP 账龄：发票/账单按 `dueDate` 的 `BUSINESS_TIMEZONE` 自然日计逾期天（当地午夜翻转；缺省回退 `issuedAt`）分桶；贷项/借项仍按 `issuedAt`。发票 `openAmount` 为正，贷项/借项为负；`totalOpenAmount` 为净额，另有 `invoiceOpenAmount` / `noteOpenAmount`。客户/供应商主档 `paymentTermsDays` 在 SI/PI 签发时写入 `dueDate`（净 N 天；0/空=签发日到期）。预收/预付订金（`customer_advances`/`vendor_advances`）创建即过账 2203/1123，可核销到已开立发票抬 `paidAmount`；已签发贷/借项可 `apply` 到同伙伴同币种开放 SI/PI（部分核销，抬双方 `paidAmount`，不过账）；账龄已付=银行收付 + `*_advance_applications` + 贷/借项核销（均 `appliedAt≤asOf`）；未核销客户预收抵减信用占用。

### 双库列类型

sql.js 不支持 Postgres 的 `timestamp` / `uuid` 列类型声明；Postgres 不支持 `datetime`。统一用：

- 主键与外键：`varchar(36)`（`TenantBaseEntity` 用 `@PrimaryColumn` + `@BeforeInsert` 写 UUID；避免 Postgres 原生 `uuid` 与 `varchar` FK 无法 join）
- 时间：`dateTimeType()` → postgres=`timestamptz`，sqlite=`datetime`

见 `packages/database/src/column-types.ts`。

### 演示账号（Seed）

API 启动时写入缺失的演示数据（`SeedService`）。新增 `PermissionResource` 时会补齐权限行并同步到 `admin`（全量）/`viewer`（read）；已登录用户需 refresh / 重新登录才拿到新权限。

| 项 | 值 |
| --- | --- |
| tenant slug | `demo` |
| admin | `admin@silky.local` / `admin123456`（全权限角色 `admin`） |
| viewer | `viewer@silky.local` / `admin123456`（只读角色 `viewer`，全部 `*:read`） |
| warehouse | `MAIN` |

仅用于本地 / 演示，上线前必须改密并关闭或替换默认种子。

### RBAC 约定

- 权限码格式：`resource:action`（如 `item:create`）；JWT 登录时写入 claims
- `@RequirePermissions(...)` + 全局 `PermissionsGuard`；`resource:manage` 覆盖该资源全部 action
- 变更用户角色、或改角色权限/元数据后，目标用户需 **refresh / 重新登录** 才会更新 JWT 内权限（本阶段无即时重签）
- 禁止拆掉租户内最后一个 `admin` 角色绑定
- 系统角色：`admin` / `viewer` 不可删除；`admin` 的 `code` 不可改（可改 `name`）；删角色前须无用户挂靠

---

## 3. 业务接口备忘（Phase 1）

| 能力 | 路由 | 说明 |
| --- | --- | --- |
| 登录 | `POST /api/v1/auth/login` | 返回 Bearer JWT；body 可带 `tenantSlug`（默认 `demo`） |
| 当前用户 | `GET /api/v1/auth/me` | 需 JWT |
| 健康检查 | `GET /api/v1/health` | `@Public()` |
| 权限目录 | `GET /api/v1/permissions` | `role:read` |
| 角色 | `GET /api/v1/roles?page&pageSize`、`POST /roles`、`PUT/DELETE /roles/:id` | 列表 `{ data, meta }`（先分页再装权限）；创建；`PUT` 改 `name`/`code`（至少一项）；`DELETE` 拒删系统角色与仍有挂靠用户；`PUT /roles/:id/permissions` 覆盖权限 |
| 用户 | `GET /api/v1/users?page&pageSize`、`POST /users` | 列表 `{ data, meta }`（先分页再装角色）；创建需 `user:create` |
| 组织 | `GET/POST /api/v1/organizations`、`PUT/DELETE /organizations/:id`；`GET/PUT /tenants/current` | `type`：`ORGANIZATION`（默认）/ `DEPARTMENT`；`GET ?type=` 过滤；部门必须有 `parentId`；删前需无子节点/无挂靠用户；用户仍挂 `organizationId`（可挂组织或部门）；`PUT /tenants/current` 仅改 `baseCurrency`（有外币 AR/AP 单据时 400） |
| 采购列表 | `GET /api/v1/purchase-orders?page&pageSize&status&number&vendorId&from&to` | 返回 `{ data, meta }`；`number` 模糊；`from`/`to` 按 `createdAt`（ISO）；非法 status/日期 400 |
| 销售列表 | `GET /api/v1/sales-orders?page&pageSize&status&number&customerId&from&to` | 同上（伙伴字段为 `customerId`） |
| 采购删除 | `DELETE /api/v1/purchase-orders/:id` | 仅 **DRAFT** |
| 销售删除 | `DELETE /api/v1/sales-orders/:id` | 仅 **DRAFT** |
| 用户角色 | `PUT /api/v1/users/:id/roles` | `{ roleIds }`；`user:update` |
| 用户资料 | `PUT /api/v1/users/:id` | 可改 `displayName` / `isActive` / `organizationId` |
| 物料 | `GET/POST /items`、`GET/PUT/DELETE /items/:id`、`POST /items/:id/restore` | 可含 `category` / `safetyStock` / `reorderPoint`（可空；两者皆设时 reorder ≥ safety）；可选 `inspectionRequired`（入库后挂 PENDING 质检并预留 ATP）；可选 `serialTracked`（出入库须等量整数序列号）；只读 `unitCost`（工单完工加权平均，供出货 COGS）；PUT 还可改 sku/name/unit/isActive；`isActive`≠软删；`DELETE`=`softRemove`；`?deletedOnly=`；sku **仅活行**唯一（软删后可重建；恢复撞活行 400）；有正库存、未结单据、**活动 BOM 或未取消工单引用**则删 400 |
| 质检 | `GET /quality-inspections?page&pageSize&status&sourceType&sourceId&itemId&warehouseId`、`GET /:id`、`POST .../pass\|fail` | 列表 `{ data, meta }`；物料 `inspectionRequired` 时，PO 收货 / WO 完工 / 委外收回入库后自动建 `PENDING` 并 `reserve` 等量 ATP；`serialTracked` 时挂 `serialNumbers` 落库；`pass` 释放预留；`fail` 释放预留后消耗挂码→CONSUMED 再 OUTBOUND 报废（`referenceType=quality_inspection`）；PO 有 PENDING 质检时禁 `unreceive`；权限 `quality_inspection` |
| 序列号 | `GET /serial-numbers?page&pageSize&status&itemId&warehouseId&code`、`GET /:id` | 列表 `{ data, meta }`；物料 `serialTracked` 时，PO 收货 / 正调整 / WO 完工 / 委外收回 / 盘点盘盈登记 `AVAILABLE`（码租户唯一、qty 整数且与 codes 等长）；SO 出货 / **WO·SCO 组件发料** / 负调整 / 盘点盘亏 / 质检 fail 消耗为 `CONSUMED`（倒冲对序列号组件拒绝，须先显式发料带码；出库按所选码实际所在库位/批次精确扣库存，取消恢复同切片）；采购退货过账 **void 删除** AVAILABLE（同码可再入库）；销售退货收货 `restoreConsumed`→`AVAILABLE`（关联 SO 时须匹配该 SO 出库来源）；**已发料 WO·SCO 取消** `restoreAllForOutboundSource`→`AVAILABLE`（发布前无序列号出库记录的旧单允许取消，只恢复存在的记录；恢复数量超过已发才报错）；仓间调拨迁转仓位且保持 `AVAILABLE`；`unreceive`/`unship` 须带回原码（void/restore）；非跟踪物料传 `serialNumbers` → 400；权限 `serial_number` |
| BOM | `GET/POST /boms`、`GET/PUT/DELETE /boms/:id` | 成品 + 组件行（可多层：组件可另有活动 BOM；写时环检）；`outputQuantity` 默认 1；`explosionMode`=`LEAF`（默认压平）\|`STOP_AT_MAKE`（停在有活动 BOM 的中间件）；数量舍入后须仍 >0；同成品至多一份 `isActive`（激活时锁成品行）；权限 `bom` |
| 工作中心 | `GET /work-centers?page&pageSize`、`POST /work-centers`、`GET/PUT/DELETE /:id`；`GET/POST /work-centers/:id/changeover-rules`、`PUT/DELETE .../changeover-rules/:ruleId` | 列表 `{ data, meta }`；`code` 租户唯一；`isActive`；`laborRatePerHour`（标准时薪，0=报工不入账）；`capacityMinutesPerDay`（日产能分钟，默认 480）；`changeoverMinutes`（相邻异 WO 默认换型，0）；矩阵规则 `fromItemId`/`toItemId`（`*`=任意）→`minutes`，活行唯一；权限 `work_center`（规则写用 update） |
| 产能负荷/排程 | `GET /capacity/load`；`GET /capacity/calendar?startDate&horizonDays&warehouseId`；`POST /capacity/schedule` | 负荷：firm WO PENDING 计划分钟 vs 日产能×horizon；排程 `mode=FORWARD\|BACKWARD`（默认 FORWARD）、`allowSplit`（默认 true）、`objective=SEQUENCE\|DUE_DATE\|MIN_CHANGEOVER`（默认 SEQUENCE）、`optimizeBest`（三目标择优）写 `scheduledDate`+`scheduled_segments`；响应含 `metrics`（unscheduled/tardinessDays/changeoverMinutes/score；tardiness 对照**真实** `dueDate`，非倒排夹紧锚点）；倒排锚点 `work_orders.due_date`（窗外交期夹到窗口首/末日仍参与抢产能；缺省窗口末日）；**已软删 WC 的工序不入 pack**（避免幽灵占产能）；同 WO 按 `sequence` 先后；相邻异 WO 按成品矩阵占用换型（工序 DTO `changeoverMinutesApplied`；FORWARD=先排→后排，BACKWARD=按时间序早→晚查矩阵）；`MIN_CHANGEOVER` 排序启发式仅用每 WO **首道 PENDING 工序**的 WC 估换型（多中心工艺与真实 per-WC pack 可能不一致，属 lite）；日历按日 `minutesOnDay`；装不下则 null；读 `work_center:read`，排程 `work_order:update` |
| 工艺路线 | `GET/POST /routings`、`GET/PUT/DELETE /:id` | 挂成品 `itemId`；工序 `sequence`+工作中心+名称+准备/单件分钟；同成品至多一份活动路线（激活时锁成品行）；权限 `routing` |
| 工单 | `GET/POST /work-orders`、`PUT/DELETE /:id`、`GET .../kit-status`、`POST .../kit-lock\|kit-unlock`、`POST .../submit\|release\|issue\|unissue\|complete\|scrap\|cancel`；`POST .../operations/:opId/complete|uncomplete` | 创建按 BOM `explosionMode` 展开 `required`（LEAF=叶子；STOP_AT_MAKE=中间件停靠）；若成品有活动工艺路线则快照工序（`operations`，含 `plannedMinutes`/`laborRatePerHour`/`laborAmount`）；`DRAFT→PENDING_APPROVAL→RELEASED→IN_PROGRESS→COMPLETED`；`kit-lock` 对剩余待领仓 FIFO 预留并置头 `kitLocked`（行 `reservedQuantity`；仅 RELEASED/IN_PROGRESS）；`kit-unlock`/取消/完工清标记并释放；`unissue` 在 `kitLocked` 时按回冲切片重新预留；**完工/报废至 COMPLETED 时清残余预留**（避免完成后无法 unlock 占 ATP）；`kit-status`= 同料多行**共享** free ATP 顺序占用 + 本行预留只抵本行；`issue.requireKit=true` 未齐套 400（布尔输入严格解析，字符串 `"false"` 为 false）；领料/倒冲先 `releaseReservation` 再出库；工序报工 body 可选 `actualMinutes`（默认计划）+`employeeId`→`DONE`，WIP 按实作分钟×WC 时薪 `Dr 1403/Cr 2211`（`work_order_labor`；可把 RELEASED→IN_PROGRESS；有员工则进当月薪资生产工时）；有工序时须全部 `DONE` 才可成品完工；领料 `OUTBOUND`（`serialTracked` 组件须 `lines[].serialNumbers`→CONSUMED，同 SO 出货；按选中码所在库位/批次精确扣减）；**`unissue`**（完工/报废前）按行退已领 + 序列号 restore 并按码所在库位/批次精确回冲库存（非盲目 LIFO） + 按行成本层 `issuedWipLayers` 后进先出冲材料 WIP `Dr 6401/Cr 1403`（`work_order_unissue`；每次发料按 firm PO 价保存成本层，零成本也保存，仅无快照旧数据回退当前价）；**`operations/:opId/uncomplete`** 撤销报工（DONE→PENDING + 冲人工 WIP `work_order_labor_reverse`）；无已领且无 DONE 工序→RELEASED；完工 `INBOUND`；剩余量=`planned−completed−scraped`；默认完工/报废须已领覆盖；`complete`/`scrap` 可选 `backflush`（仅接受布尔值或字符串 `"true"` / `"false"`，其他值 400；序列号组件倒冲拒绝）；领料 `Dr 1403/Cr 6401`（`work_order_issue`，单价取最近已确认 PO）；完工按比例 `Dr 1405/Cr 1403` 并加权 `unitCost`；**报废**不入库、按比例 `Dr 6401/Cr 1403`（`work_order_scrap`）并记 `scrapedQuantity`；DTO 含 `wipAmount`/`scrapedQuantity`/`operations`；仅 DRAFT/RELEASED/IN_PROGRESS 且无完工/无报废可 cancel（有预留先释放；有领料则退料+序列号 restoreAll→AVAILABLE；冲 WIP）；权限 `work_order` |
| 委外加工 | `GET /subcontract-orders?page&pageSize`、`POST /subcontract-orders`、`GET/PUT/DELETE /:id`、`POST .../submit\|issue\|unissue\|receive\|cancel` | 列表 `{ data, meta }`；创建按成品活动 BOM `LEAF` 展开组件行；`DRAFT→PENDING_APPROVAL→RELEASED→IN_PROGRESS→COMPLETED`（审批类型 `SUBCONTRACT_ORDER`）；批准时建关联 DRAFT PO（成品×`processingUnitPrice`，`subcontractOrderId` 标记）；发料组件 OUTBOUND（`serialTracked` 须 `lines[].serialNumbers`→CONSUMED，按所选码所在库位/批次精确扣减）+ `Dr 1403/Cr 6401`（`subcontract_issue`，单价同 WO 最近 firm PO）；**`unissue`**（收回前）退组件 + 序列号 restore 并按码库位/批次精确回冲 + 按行成本层 `issuedWipLayers` 后进先出冲材料 WIP（`subcontract_unissue`；零成本层明确冲 0，仅无快照旧数据回退当前价）；无已发→RELEASED；收回成品 INBOUND + 加工费 `Dr 1403/Cr 6401`（`subcontract_fee`）再按比例 `Dr 1405/Cr 1403`（`subcontract_complete`）并加权 `unitCost`；收回可选 `backflush`（仅布尔值或字符串 `"true"`/`"false"`）按比例自动补发组件缺口（同 WO；序列号组件倒冲拒绝）；收回推进关联 PO `receivedQuantity` **不走普通收货**（普通 `receive` 对挂委外 PO 400）；已发料未收回可 cancel（退料+恢复序列号到原库位/批次+冲 WIP `subcontract_cancel`+取消关联 DRAFT PO；已收回或关联未取消账单则拦）；权限 `subcontract_order` |
| MRP | `POST /mrp/net-requirements`、`POST /mrp/demand-net-requirements`、`POST /mrp/purchase-orders`、`POST /mrp/work-orders` | 手工：成品/BOM+数量+仓 → 按 `explosionMode` 毛需求（行含 `hasActiveBom`）；需求驱动：按仓汇总开放 WO（`RELEASED`/`IN_PROGRESS` 行剩余 `required−issued`）+ 开放 SO（`CONFIRMED`/`PARTIALLY_SHIPPED` 未发量，有活动 BOM 则展开；两源同时开时：钉扎销售行的计划 WO 先覆盖对应 SO 行，再以未钉扎计划 WO 的 `planned−completed` 按成品覆盖剩余 SO）→ 仓可用 − 在途 PO（含 `DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED`；仅本仓，不含未锁仓）→ 净需求；**LEAF 展开时中间件先扣仓可用+在途 PO+计划 WO 未完工 FG（含 DRAFT/PENDING_APPROVAL）再下压叶子**；建 DRAFT PO（`purchase_order:create`；自制件跳过）或建 DRAFT 工单（`work_order:create`；按活动 BOM；外购件跳过）；STOP_AT_MAKE 中间件用 `mrp/work-orders` |
| 工单钉扎 | `POST /work-orders` 可选 `salesOrderId`+`salesOrderLineId` | 仅 `CONFIRMED`/`PARTIALLY_SHIPPED`；SO 履约仓=工单仓；行物料=BOM 成品；计划量 ≤ 行未发 − 其它开放钉扎 WO 余量 |
| 仓库 | `GET/POST /warehouses`、`GET/PUT/DELETE /warehouses/:id`、`POST /warehouses/:id/restore` | 同上模式；`?deletedOnly=`；有正库存则删 400；**建仓自动创建** `DEFAULT` 库位；系统在途仓 `IN_TRANSIT`（`isTransit`）懒创建，不可删/改、不可作履约仓 |
| 库位 | `GET/POST /warehouses/:id/bins`、`PUT/DELETE .../bins/:binId` | 权限 `warehouse:read`/`update`；`(warehouseId, code)` **仅活行**唯一；禁止删默认库位；有库存/预留则删 400 |
| 批次主档 | `GET/POST /lots`、`GET/PUT/DELETE /lots/:id`、`POST /lots/:id/restore` | 权限 `stock:read`/`update`；`(itemId, code)` **仅活行**唯一（恢复撞活行 400）；status/到期日元数据；入库非空 lot 自动 ensure（无活行时可恢复已删）；**`CLOSED`/`QUARANTINE`/`EXPIRED` 禁止入库/出库/预留**，ACTIVE 但 `expiryDate` 早于业务日期次日也自动按过期拦截（`inventory.lot.expiredCannotMove`）；可用切片按 **FEFO→FIFO** 排序；有正库存/预留则删 400；`?itemId&status&code&deletedOnly` |
| 供应商 | `GET/POST /vendors`、`GET/PUT/DELETE /vendors/:id`、`POST /vendors/:id/restore` | 可含 `contactName`/`contactPhone`/`contactEmail`/`address`；有未结采购单则删 400 |
| 客户 | `GET/POST /customers`、`GET/PUT/DELETE /customers/:id`、`POST /customers/:id/restore` | 联系人字段；可选 `priceListId` / `creditLimit`（null=不限）；有未结销售单则删 400 |
| 价目表 | `GET /price-lists?page&pageSize`、`POST /price-lists`、`GET/PUT/DELETE /price-lists/:id`、`POST /sales-prices/resolve` | 列表 `{ data, meta }`；行 In(ids) 批装；`isDefault` 每租户至多一张（设默认值时事务锁定租户）；取价：客户价目表 → 默认价目表；绑定客户时不可删 |
| 采购订单 | `POST /api/v1/purchase-orders`、`GET ?salesOrderId=` | 创建为 **DRAFT**；行 qty>0 且单价≥0；列表可按关联销售单过滤；缺料生成的 PO 带 `salesOrderId` |
| 采购改行 | `PUT /api/v1/purchase-orders/:id` | 仅 **DRAFT**；可改 vendorId，lines 整表替换（同样校验 qty/单价） |
| 采购提交 | `POST /api/v1/purchase-orders/:id/submit` | `DRAFT` → `SUBMITTED` |
| 采购取消 | `POST /api/v1/purchase-orders/:id/cancel` | 仅 `DRAFT` / `SUBMITTED`，已收货则拒 |
| 采购收货 | `POST /api/v1/purchase-orders/:id/receive` | 拒 `DRAFT`/`CANCELLED`/`RECEIVED`；`{ warehouseId, binId?, lotCode?, lines? }` → 入库到库位+批次切片（缺省 DEFAULT/`''`）；首次收货锁定 `warehouseId`，后续必须同仓；`referenceType=purchase_order`；行物料 `inspectionRequired` 时同步建质检并预留 ATP；`serialTracked` 行须 `lines[].serialNumbers`（等量唯一码）登记 AVAILABLE |
| 采购冲回 | `POST /api/v1/purchase-orders/:id/unreceive` | 仅 `PARTIALLY_RECEIVED`/`RECEIVED`；仓须与锁定收货仓一致；减 `receivedQuantity` + `OUTBOUND`（可指定切片，否则 FIFO）；`serialTracked` 须带回原码 void；全冲回 → `SUBMITTED` 并清空锁仓；有 PENDING 质检或未取消采购账单则 400；库存不足 `409` |
| 采购退货 | `GET/POST /purchase-returns`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|return` | 独立单据；可选 `purchaseOrderId`；关联 PO 时每行必须关联 PO 行，累计未取消退货量不得超过源行已收量，单价取源 PO 行；提交与退货过账时事务内重新校验；`return` body `{ warehouseId, lines? }` → `OUTBOUND` + `purchase_return`；`serialTracked` 行须 `lines[].serialNumbers`（本仓 AVAILABLE）→ **void 删除**；**不改** PO `receivedQuantity`；已过账不可 cancel |
| 销售报价 | `GET/POST /sales-quotes`、`PUT/DELETE /:id`、`POST .../send\|accept\|reject\|cancel\|convert` | `DRAFT→SENT→ACCEPTED/REJECTED`；仅 ACCEPTED 可 convert 为 DRAFT SO（拷贝行价）；同一报价不可重复转换；不自动 confirm/预留 |
| 采购询价 | `GET/POST /purchase-rfqs`、`PUT/DELETE /:id`、`POST .../send\|accept\|reject\|cancel\|convert` | `DRAFT→SENT→ACCEPTED/REJECTED`；仅 ACCEPTED 可 convert 为 DRAFT PO（拷贝行价）；同一询价不可重复转换；不自动 submit/收货；权限 `purchase_rfq` |
| 销售订单 | `POST /api/v1/sales-orders` | 创建为 **DRAFT**；行 `unitPrice` 可省略（服务端按价目表取价）；qty>0 且单价≥0 |
| 销售改行 | `PUT /api/v1/sales-orders/:id` | 仅 **DRAFT**；可改 customerId，lines 整表替换；同取价规则 |
| 销售确认 | `POST /api/v1/sales-orders/:id/confirm` | body `{ warehouseId }` 必填；`DRAFT` → `CONFIRMED`；若客户设 `creditLimit`，事务内锁定客户并校验 `openAr净额 + 其它未开票已确认/部分出货/已出货 SO 敞口 + 本单金额`（开放贷项冲减 openAr）；再按行预留未发数量（`stock_levels.reserved_quantity` ↑，无流水）；可用不足 `409`；订单写入 `warehouseId` |
| 销售缺料采购 | `GET /sales-orders/:id/purchase-shortage?warehouseId=`、`POST /sales-orders/:id/purchase-orders` | 仅 **DRAFT** SO；缺料 = 开放量 − 可用 − 已关联未取消 PO 量；生成 **DRAFT** PO 并写 `salesOrderId`；一 SO 可多 PO；不自动 submit、不改 SO 状态；有活跃关联 PO 时不可 cancel/delete SO |
| 销售取消 | `POST /api/v1/sales-orders/:id/cancel` | 仅 `DRAFT` / `CONFIRMED`，已出货则拒；`CONFIRMED` 时释放预留；有活跃关联 PO 则 400 |
| 销售出货 | `POST /api/v1/sales-orders/:id/ship` | 拒 `DRAFT`/`CANCELLED`/`SHIPPED`；`warehouseId` 必须与确认仓一致；先释放预留再 `OUTBOUND`；`serialTracked` 行须 `lines[].serialNumbers`（本仓 AVAILABLE）→ CONSUMED；不足则 `409`；按行 `item.unitCost×qty` 过账 `Dr 6402/Cr 1405`（`sales_order_ship`，`sourceId=soId#seq`；成本为 0 则跳过） |
| 销售冲回 | `POST /api/v1/sales-orders/:id/unship` | 仅 `PARTIALLY_SHIPPED`/`SHIPPED`；仓须一致；有未取消销售发票则 400；`serialTracked` 须带回原出货码 restore→AVAILABLE；`INBOUND` 后按冲回数量重新预留；全冲回 → `CONFIRMED`；反向 COGS `Dr 1405/Cr 6402`（`sales_order_unship`） |
| 销售退货 | `GET/POST /sales-returns`、`PUT/DELETE /:id`、`POST .../confirm\|cancel\|receive` | 独立单据；可选 `salesOrderId`；关联 SO 时每行必须关联 SO 行，累计未取消退货量不得超过源行已发量，单价取源 SO 行；确认与收货过账时事务内重新校验；confirm 锁仓；`receive` → `INBOUND` + `sales_return`；`serialTracked` 行须 `lines[].serialNumbers`（CONSUMED）→ restore AVAILABLE（有 `salesOrderId` 时须匹配该 SO 出库来源）；**不改** SO `shippedQuantity`；不介入预留 |
| 销售发票 | `GET/POST /sales-invoices`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|payments`（`issue` 恒 400，须审批） | 源 SO 须 `PARTIALLY_SHIPPED`/`SHIPPED`；金额 = Σ(**未开票**的已出货数量 × 单价) 为**含税合计**（单据币），支持部分发货后分批开票；可选 `currency`/`exchangeRate`（默认本位/`1`；外币须汇率；签发/收付×汇率入本位 GL）；同一 SO 同时至多一张 DRAFT/`PENDING_APPROVAL`，`active_source_key` 草稿防重，签发后释放给后续发票；可选 `taxRateId`/`dueDate`；签发默认 `issuedAt 日期 + 客户 paymentTermsDays`；`submit`→`PENDING_APPROVAL` 挂 `ApprovalRequest`，末步批准拆 `taxAmount`/`netAmount` 并过账→`ISSUED`；`DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_PAID→PAID`；有付款或已生成过账凭证则不可 cancel；收款可选 `bankAccountId`（缺省借 1001）；收款不动库存 |
| 财务账龄 | `GET /finance/ar-aging?asOf&page&pageSize`、`GET /finance/ap-aging?asOf&page&pageSize` | 开放 `ISSUED`/`PARTIALLY_PAID`（发票+贷项/借项）；发票/账单 `daysOutstanding` 按 `dueDate` 的 `BUSINESS_TIMEZONE` 自然日与 `asOf` 的当地日期差计算（缺 dueDate 回退 issuedAt；CN/DN 按 issuedAt）；行含 `dueDate`；已付=银行收付+订金核销+贷/借项对发票核销（`appliedAt≤asOf`）；发票 `openAmount` 为正、贷/借项为负；`totalOpenAmount` 净额 + `invoiceOpenAmount`/`noteOpenAmount`；分桶/合计全量，`lines`+`linesMeta` 仅分页明细；AR `sales_invoice:read`，AP `purchase_invoice:read` |
| 客户预收 | `GET/POST /customer-advances`、`GET /:id`、`POST .../apply\|cancel` | 创建即 `POSTED`：`Dr bank\|1001 / Cr 2203`；`apply` 核销到开放 SI（`Dr 2203 / Cr 1122`，抬 `paidAmount`；外币分别按订金与发票历史汇率折本位，差额入 `6603` 汇兑损益）；仅未核销可 cancel 反冲；可选挂 `salesOrderId`；权限 `customer_advance` |
| 供应商预付 | `GET/POST /vendor-advances`、`GET /:id`、`POST .../apply\|cancel` | 创建即 `POSTED`：`Dr 1123 / Cr bank\|1001`；`apply` 核销到开放 PI（`Dr 2202 / Cr 1123`；外币差额入 `6603` 汇兑损益）；仅未核销可 cancel；可选挂 `purchaseOrderId`；权限 `vendor_advance` |
| 税率 | `GET /tax-rates?page&pageSize`、`POST /tax-rates`、`PUT/DELETE /tax-rates/:id` | 列表 `{ data, meta }`；主档 `code`/`name`/`rate`（如 0.13）/`isDefault`/`isActive`；权限 `tax_rate` |
| 总账科目 | `GET /gl/accounts?page&pageSize`、`POST /gl/accounts`、`PUT/DELETE /gl/accounts/:id`、`GET /gl/account-balances?asOf&page&pageSize` | 科目/余额列表 `{ data, meta }`（余额不传 page 时服务端仍可内部全量）；科目类型 `ASSET\|LIABILITY\|EQUITY\|REVENUE\|EXPENSE`；租户种子默认科目（1001/1122/1123 预付账款/1403 在制品/1405 产成品/2202/2203 预收账款/2211/2221/2222/3103 本年利润/3104 未分配利润/6001/6401/6402 主营业务成本/6602）；资产科目可设 `currency`（外币现金）；已过账凭证引用的科目禁止改 `type`/币种（可改 name/`isPostable`）；余额含本位与外币余额；权限 `gl_account` |
| 总账凭证 | `GET/POST /gl/journals`、`PUT/DELETE /:id`、`POST .../submit\|reverse`（手录 `post` 恒 400，须审批）；`POST /gl/month-end-close`；`POST /gl/year-end-close`；`GET /gl/fx-exposure`；`POST /gl/fx-revaluation`；`GET /gl/cash-flow`；`GET/POST/PUT/DELETE /gl/cash-flow-mappings` | 手录须 `entryDate` + 借贷平衡；`DRAFT→PENDING_APPROVAL→POSTED`（仅无 `sourceType` 可 submit；提交时校验期间 OPEN + 平衡）；列表 `from`/`to` 按 `entryDate`；批准过账重检科目 `isPostable` 并受会计期间约束；冲销生成借贷对调 POSTED；月结 `{year,month}` 将 REVENUE/EXPENSE 结转 `3103` 本年利润（`month_end_pl_close`）；年结 `{year}` 可补结损益后将 `3103` 转入 `3104`（`year_end_pl_close`/`year_end_to_retained`，幂等；月结不自动软关账）；汇兑重估按未结外币 AR/AP 与外币现金科目收盘汇率调整↔`6603`（`fx_revaluation`，可重跑带 `#N`；手录外币现金行须 `foreignDebit|foreignCredit`+汇率）；现金流 `method=direct\|indirect`（默认直接法按 `1001` 对方科目粗分，优先分类主档；间接法=净利润+主档 WC 角色科目 Δ，跳过月/年结凭证；投资/筹资取非经营现金对方；主档种子可改不可删）；发票签发/收付等业务自动 POSTED（内部直过账）；权限 `gl_journal` |
| 会计期间 | `GET /accounting-periods`、`POST .../ensure-year`、`POST .../:id/close\|reopen` | 按月 `YYYY-MM`；`OPEN\|CLOSED`；关账/过账对期间行悲观锁（Postgres；sqlite 无悲观锁）；关账拦该月过账、**不出**损益凭证；可重开；权限 `accounting_period` |
| 银行账户 | `GET /bank-accounts?page&pageSize`、`POST /bank-accounts`、`PUT/DELETE /:id`、`GET .../:id/recon-candidates` | 列表 `{ data, meta }`；挂 ASSET 可过账科目；删前无对账单；候选为仍有 `openAmount` 的 POSTED 分录（含部分已勾）；权限 `bank_account` |
| 银行对账单 | `GET/POST /bank-statements`、`PUT/DELETE /:id`、`GET .../match-suggestions`、`POST .../import\|confirm-matches\|match\|unmatch\|complete\|reopen` | DRAFT；`import` 追加 CSV/TSV（`format=auto\|signed\|debit_credit`；中英表头别名；有符号金额或借贷分列；UI 可选文件/粘贴）；`match-suggestions?dateWindowDays`（默认 3）按金额精确+日期窗口生成唯一 1:1 建议；`confirm-matches` 事务内批量全额勾对；`match` 可带同号 `amount`：银行侧拆余量，凭证侧可跨多笔流水部分消耗至满额；`unmatch` 仅 DRAFT（取消勾对后同日同备忘录拆分行会合并）；流入↔debit、流出↔credit；`opening+Σ(amount)=closing` 且勾对合计不超分录 → `RECONCILED`；`reopen`：`RECONCILED→DRAFT` 清 `reconciledAt` 以便改勾对；权限 `bank_statement` |
| 员工 | `GET/POST /employees`、`GET/PUT/DELETE /employees/:id`、`POST .../restore` | 挂 `organizationId`；可选唯一 `userId`；可选 `baseSalary`/`pieceRate`/`commissionRate`；可选 `contributionBase` + `siEmployeeRate`/`siEmployerRate`/`hfEmployeeRate`/`hfEmployerRate`（0–100%）；可选 `defaultShiftId`（班次主档）；无底薪但有计件亦可入薪资；`ACTIVE\|INACTIVE`；软删前清空 `userId`；`?deletedOnly=true`；权限 `employee` |
| 班次主档/对照/排班 | `GET /work-shifts?page&pageSize`、`POST /work-shifts`、`PUT/DELETE /work-shifts/:id`；`GET/PUT /shift-roster`、`POST /shift-roster/clear`；`GET /attendance/shift-report?from&to&employeeId?` | 班次列表 `{ data, meta }`；排班表 `(employeeId,workDate)` 唯一，`shiftId` 可空=显式休息；对照优先排班否则默认班次，行含 `source=ROSTER\|DEFAULT\|OFF\|NO_SHIFT`；排班日忽略 weekday 掩码；班次 HH:mm 按 `BUSINESS_TIMEZONE`（默认 Asia/Shanghai）解释；跨夜班按班次窗归集打卡（含次日下班卡）；权限 `attendance_record` |
| 打卡设备 | `GET /punch-devices?page&pageSize`、`POST /punch-devices`、`PUT/DELETE /punch-devices/:id`、`POST .../rotate-token`；`POST /attendance/punches/device-ingest`（`@Public`，Header `X-Punch-Device-Token`） | 设备列表 `{ data, meta }`；`code`/`name`/`vendorFormat=GENERIC\|ATTLOG\|HIK_JSON`/`isActive`；token 仅存 sha256；创建/轮换返回一次 `plainToken`；推送按设备格式解析→`source=DEVICE:<code>`；**ATTLOG 无时区时间按 `BUSINESS_TIMEZONE` 墙钟**（显式 Z/偏移仍为绝对时刻）；权限 CRUD 用 `attendance_record`；ingest 无 JWT |
| 考勤日记录 | `GET/POST /attendance-records`、`PUT/DELETE /attendance-records/:id`；`GET /attendance/punches`；`POST /attendance/punches/import` | 按人按日唯一；`PRESENT\|ABSENT\|HALF_DAY\|REMOTE`；可选 `hours`；仅 ACTIVE 未删员工可写；导入 CSV/JSON（可选 `format`；工号=`employee.code`）落 `punch_events`，无日记录则 upsert `PRESENT`（不覆盖已有）；`externalKey` 防重；列表可按 `employeeId`/`from`/`to`；权限 `attendance_record` |
| 假期政策/余额 | `GET /leave-policies?page&pageSize`、`POST/PUT/DELETE /leave-policies`；`GET/PUT/DELETE /leave-entitlements`；`GET /leave-balances?page&pageSize`；`POST /leave-balances/accrue`；`POST /leave-balances/carryover` | 政策/余额列表 `{ data, meta }`；自然年；政策 `accrualMode=FULL\|MONTHLY` + `carryoverMaxDays`；员工覆盖年天数优先；余额 `GET` 只读；`accrue` 幂等 ensure + 追齐至指定月；`carryover` 将剩余（≤上限）写入次年 `carriedInDays`/`grantedDays`；`UNPAID` 不可配；权限 `leave_policy` / `leave_balance` |
| 请假单 | `GET/POST /leave-requests`、`PUT/DELETE /:id`、`POST .../submit\|approve\|reject\|cancel` | `ANNUAL\|SICK\|PERSONAL\|UNPAID`；起止须同自然月；`DRAFT→SUBMITTED`（挂 `ApprovalRequest`）→末步 `APPROVED`；域 `approve`/`reject` 薄封装统一审批；拒绝/取消待审回 `DRAFT`；有额度类型末步批准扣减、`cancel` APPROVED 退回（不足 400）；已批准且薪资月已 POSTED/PAID 不可 cancel；权限 `leave_request`（决定亦可走 `approval_request:update`） |
| 加班单 | `GET/POST /overtime-requests`、`PUT/DELETE /:id`、`POST .../submit\|approve\|reject\|cancel` | 按 `workDate`+`hours`；同请假接统一审批；POSTED 薪资月拦已批准 cancel；权限 `overtime_request` |
| 薪资科目映射 | `GET/PUT /payroll-gl-mapping` | 租户一行；默认费用 `6602`、应付职工 `2211`、应付社保公积金 `2241`；费用须 EXPENSE、两项应付须 LIABILITY 且可过账；过账/出款读此映射；权限 `payroll_run` |
| 薪资运行 | `GET/POST /payroll-runs`、`GET /:id`、`POST .../recalculate\|post\|payout\|cancel` | 按年/月；有 `baseSalary` 或 `pieceRate` 且当月在职；应发/实发/单位缴费同前；`post`→`POSTED`：按科目映射 Dr 费用=Σ(应发+单位)、Cr 应付职工=Σ实发、Cr 社保公积金=Σ(个人+单位)；`payout` 按实发未付 Dr 映射应付职工 / Cr 银行或 `1001`；权限 `payroll_run` |
| 运营看板 | `GET /dashboard/summary` | 开放 PO（SUBMITTED/PARTIALLY_RECEIVED）与 SO（CONFIRMED/PARTIALLY_SHIPPED）计数、补货建议数、AR/AP 未结合计；需 `purchase_order:read`+`sales_order:read`+`stock:read`+`sales_invoice:read` |
| 销售贷项 | `GET/POST /sales-credit-notes`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|payments\|apply`（`issue` 恒 400，须审批） | 源退货须 `PARTIALLY_RECEIVED`/`RECEIVED`；金额 Σ(received×price)；一退货至多一张未取消贷项；`submit`→`PENDING_APPROVAL` 挂 `SALES_CREDIT_NOTE`，末步批准签发过账→`ISSUED`；`apply` 核销到同客户同币种开放 SI（部分，抬双方 `paidAmount`，写 `sales_credit_note_applications`，不过账）；`paidAmount`=退款+核销；退款可选 `bankAccountId`（缺省贷 1001）；不改原发票总额与库存 |
| 采购账单 | `GET/POST /purchase-invoices`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|payments`（`issue` 恒 400，须审批） | 源 PO 须 `PARTIALLY_RECEIVED`/`RECEIVED`；**账单行** `quantity`/`unitPrice`（默认按剩余可开量×PO 单价种子；create/update 可改）；头金额 = Σ(行)；**三单匹配 lite**：相对 PO 已收量与单价按租户 `apMatchQtyTolerancePct`（默认 0）/`apMatchPriceTolerancePct`（默认 2）硬校验，submit/批准再检；可选 `currency`/`exchangeRate`/`dueDate`；同一 PO 同时至多一张 DRAFT/PENDING；`submit`→批准签发过账；付款可选 `bankAccountId`（缺省贷 1001） |
| 采购借项 | `GET/POST /purchase-debit-notes`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|payments\|apply`（`issue` 恒 400，须审批） | 源退货须 `PARTIALLY_RETURNED`/`RETURNED`；金额 Σ(returned×price)；一退货至多一张未取消借项；`submit`→`PENDING_APPROVAL` 挂 `PURCHASE_DEBIT_NOTE`，末步批准签发过账→`ISSUED`；`apply` 核销到同供应商同币种开放 PI（部分，抬双方 `paidAmount`，写 `purchase_debit_note_applications`，不过账）；`paidAmount`=冲账+核销；付款可选 `bankAccountId`（缺省借 1001）；不改原账单总额与库存 |
| 库存水位 | `GET /api/v1/stock-levels?page&pageSize&itemId&warehouseId&binId&lotCode` | `{ data, meta }`；等值筛选可组合；DTO 含 `binId` / `lotCode` / `quantity` / `reservedQuantity` / `availableQuantity`；唯一键含库位+批次 |
| 补货建议 | `GET /api/v1/stock-reorder-suggestions?page&pageSize&warehouseId` | `{ data, meta }`（全量算完后切片）；活跃物料且设了 `reorderPoint`；`projectedAvailable = available + openPurchase`（`DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED` 未收量）；默认全仓 ATP（**排除在途仓**）+ 全部未结 PO（含未锁仓），可选单仓仅计锁定到该仓的 PO；`suggestedQuantity = reorderPoint - projectedAvailable`；权限 `stock:read` |
| 库存调整 | `POST /api/v1/stock-adjustments` | `{ itemId, warehouseId, binId?, lotCode?, quantity, reason, serialNumbers? }`；入库缺省 DEFAULT/`''`；出库未指定切片则 FIFO；`reason` 必填（≤200）；`serialTracked` 时 qty 须为整数且 `serialNumbers` 等长（正=登记 AVAILABLE，负=消耗 CONSUMED） |
| 盘点 | `GET/POST /stocktakes`、`PUT/DELETE /:id`、`POST .../submit\|cancel\|refresh-system\|post` | `DRAFT→COUNTED→POSTED`；行含 `systemQuantity`/`countedQuantity`；过账时**非序列号行**刷新在手 system，**序列号行**沿用 COUNTED 快照（避免差异码失配）；写 `ADJUSTMENT` + `referenceType=stocktake`；`serialTracked` 且 \|差异\|&gt;0 时行须等量 `serialNumbers`（盘盈 register / 盘亏 consume）；不改预留；负差异不得使在手 &lt; 预留 |
| 调拨单 | `GET/POST /stock-transfer-orders`、`PUT/DELETE /:id`、`POST .../issue\|receive\|cancel` | `DRAFT→ISSUED→PARTIALLY_RECEIVED\|RECEIVED`；issue 源仓 FIFO→在途仓（同批次）；receive 在途→目标 DEFAULT；`referenceType=stock_transfer`；`serialTracked` 行建单须等量码落库，签发/收货迁转 SN 仓位（保持 AVAILABLE；部分收须显式子集）；DRAFT 不预留 |
| 即时调拨 | `POST /api/v1/stock-transfers` | `{ itemId, fromWarehouseId, toWarehouseId, quantity, serialNumbers? }`；内部 create→issue→receive（经在途）；追踪料须等量码；权限仍 `stock:update` |
| 库存流水 | `GET /api/v1/stock-movements?page&pageSize&itemId&warehouseId&type&from&to` | 返回 `{ data, meta }`；DTO 含 `reason`（手工调整有值，收发/调拨多为 `null`）；按 `occurredAt` 倒序；`from`/`to` 为 ISO；非法 `type`/日期 400 |

请求体校验：登录、组织写入、价目表写入及销售退货写入使用 `class-validator` DTO 校验；字段类型、必填值、价目表行的 UUID / 非负单价、退货行数量/非负单价在进入服务前检查。**TypeScript interface 在运行时会被擦除**，`@Body()` 不能只声明为接口，否则全局 `ValidationPipe` 会跳过校验；新增写接口请使用 `modules/*/dto` 中的 DTO 类。服务层仍负责 trim 后非空、租户范围、引用关系和业务约束。

### Web 操作台

```bash
pnpm dev:api
pnpm dev:web   # http://localhost:3000 → /login
```

- 会话存在浏览器 `localStorage`（键 `silky.auth`）
- 演示账号同 Seed：`admin@silky.local` / `viewer@silky.local`，密码 `admin123456`
- 可操作：首页运营看板、主数据编辑/软删/恢复（物料/仓库/库位/供应商/客户/员工）、审批台（PO/SO/调拨/退货/工单/委外/请假/加班/手录凭证/销采发票多步待审批准/拒绝 + 按单据类型配置步骤/金额阈值/多角色与指定用户或签ANY·会签ALL；有待审单时不可改该类型流程）、人事班次主档/员工默认班次/班次对照报表 + 考勤日录入/假期额度（FULL·MONTHLY 计提+年终结转）与请假加班（统一审批）/月薪·计件·提成·社保公积金与薪资运行（科目映射+按实发部分出款）、制造多层 BOM/工单（LEAF 压平或 STOP_AT_MAKE 中间件停靠；提交审批→下达→领料→完工/报废）+ 委外加工台 + 手工/需求驱动 MRP→DRAFT PO/DRAFT 工单、库存水位（库位+批次切片 + 在手/预留/可用）、补货建议、盘点（按切片；序列号行按差异填码）、质检台（pass/fail）、序列号台、库存调整/调拨、采购收货填库位+批次（可填序列号）、销售出货可选切片否则 FIFO（可填序列号）、财务台账龄（按到期日）/预收预付订金/税率/科目/凭证（entryDate/提交审批过账/冲销）/月结损益/年结/现金流量表直接法+间接法+分类主档/余额/会计期间软关账/银行对账（多格式 CSV/TSV 文件或粘贴导入/双向部分勾对）与开放单据收付
- 采购/销售支持多行下单、DRAFT 编辑/删除、列表分页与状态筛选、按行部分收货/出货；销售履约仓在提交审批时写入，批准时预留
- 各域列表翻页使用独立的 `load*Page` + `Pager`，只请求当前页；不要把页码放进整页 `refresh` 的依赖，否则每次翻页都会重拉主数据与其它单据。整页 refresh 只用于首次加载和写操作后的全量同步；下拉常用 `pageSize=100` 双载。
- 组织页可建/改/删组织树（含部门 `type=DEPARTMENT`，须挂父级）、用户挂组织/部门，以及角色与用户开通（对接 `/organizations`、`/permissions`、`/roles?page`、`/users?page`）；角色/用户表分页，分配勾选用 live 列表
- `organizations.type` 列默认 `ORGANIZATION`；本地 `synchronize` 启动时会同步新列
- 下单物料下拉仅展示启用（`isActive`）物料
- UI 视觉契约见仓库根 `DESIGN.md`（SAP 风；改面板前先读）

冒烟脚本：

```bash
pnpm smoke:neon           # 仅测 DATABASE_URL 连通（不打印密钥）
pnpm smoke:neon:latency   # 测 Neon 真实 RTT（connect + 多次 SELECT 1；不打印密钥）
pnpm smoke:business       # 同上，另含 DEFAULT 库位/库位 CRUD、软删后同 sku/库位 code 重建、收货批次切片、unreceive 不误扣其它 lot、质检 lite（inspectionRequired 收货挂预留→pass 放 ATP/fail 报废出库+PENDING 拦 unreceive）、序列号 lite（serialTracked PO 收货 AVAILABLE→即时调拨迁仓→SO 出货 CONSUMED→unship 恢复→unreceive void+缺码/非追踪带码 400+正调整登记+WO 完工登记+WO·SCO 发料 CONSUMED+WO·SCO 取消 restore+质检 fail 消耗挂码+采购退货 void+销售退货 restore+盘点± register/consume）、账龄贷项负向 open、贷/借项 apply 核销 SI/PI、盘点按 bin+lot、调拨保留批次、交易多步审批（金额阈值/角色 403/或签ANY·会签ALL/用户矩阵 ANY·ALL）submit→approve、手录凭证/销采发票/贷项/借项 submit→approve→POSTED/ISSUED、制造多层 BOM/工作中心+工艺路线工序快照报工（PENDING 拦成品完工）/产能负荷+FORWARD/BACKWARD 跨日拆分 APS lite+objective/optimizeBest+齐套 kit-status/kit-lock/requireKit+WC 换型分钟/FG→FG 换型矩阵/工单领料完工（WIP GL 1403/1405）/工单报废（work_order_scrap Dr 6401/Cr 1403）/委外发料收回（subcontract_issue/fee/complete + backflush 倒冲 + 关联 PO 禁普通收货可开票）/成品出货 COGS 6402/STOP_AT_MAKE 子→父中间件/手工+需求驱动 MRP→DRAFT PO/DRAFT 工单（含 LEAF 中间件分层净算+自制件 WO 供应）、会计期间关账拦提交/过账、银行对账勾对/建议勾对一键确认/多格式 CSV·TSV 导入/银行侧拆分+凭证侧部分勾对/reopen+unmatch、凭证冲销、月结损益（期间仍 OPEN）+年结幂等+现金流量表直接/间接法+分类主档种子、单据外币 USD×汇率本位过账、打卡导入/设备推送（CSV·ATTLOG·HIK_JSON→PRESENT + externalKey 防重 + device-ingest LATE）+班次主档/默认班次/迟到对照报表 LATE、人事请假/加班经 ApprovalRequest 批准+假期额度扣减/超额/退回与薪资过账（含 WO 报工生产工时）/出款锁+计提与代发凭证、运营看板汇总等断言
```

### Neon 区域与延迟（本地开发）

美国区域到国内/东亚办公网延迟常到数百毫秒～秒级，业务冒烟会明显变慢。团队已改用 **新加坡** Neon（host 含 `ap-southeast-1`）。测延迟：

```bash
pnpm smoke:neon:latency
# 或指定采样次数：node scripts/bench-neon-latency.mjs --rounds=20
```

脚本输出 `connectMs`（含 TLS/鉴权）与暖机后 `select1` 的 min/avg/p50/p95/max，**从不打印** `DATABASE_URL`。参考样例（2026-03，办公网 → `ap-southeast-1` pooler）：`connectMs ≈ 370`，暖机 `SELECT 1` `avg ≈ 56ms`（`p95 ≈ 56ms`）。若 `connectMs` 长期 >1s 或 RTT `avg` >200ms，优先检查是否连错区域 / 是否走了非 pooler 主机。


---

## 4. 依赖安全与版本钉扎（重要）

### 4.1 前端安全下限（RSC 相关 CVE）

App Router 使用 React Server Components，需满足官方补丁线：

| 包 | 仓库下限 | 说明 |
| --- | --- | --- |
| `next` | `^15.5.9` | 覆盖 RCE（≥15.5.7）与 DoS/源码泄露（≥15.5.9） |
| `react` / `react-dom` | `^19.2.2` | 与 RSC 补丁线对齐 |

参考：[Next.js Security Update 2025-12-11](https://nextjs.org/blog/security-update-2025-12-11)、CVE-2025-55182 等。

**不要**仅因为 `pnpm outdated` 显示 Next 16 / React 更新就盲目大版本升级；先确认安全公告与迁移成本。

### 4.2 TypeORM

- 钉在 **`0.3.31`**（已修 CVE-2026-73651：`migration:generate` 模板注入）。
- `outdated` 可能显示 `1.x`：那是另一条主线，**不要**误当成 0.3 的补丁升级。

### 4.3 已处理的废弃包

| 包 | 处理 |
| --- | --- |
| `@types/bcryptjs` | 删除；`bcryptjs@3` 自带类型 |
| `@types/uuid` | 删除；`uuid@14` 自带类型 |

### 4.4 Zod

- `@silky/config` 使用 **Zod 4**（`^4.6.6`，已装 4.6.7+），规避 Zod 3 的大集合内存耗尽类 advisory。
- 自定义 issue 使用 `code: 'custom'`（勿再依赖 `z.ZodIssueCode.custom`）。

### 4.5 pnpm overrides（传递依赖）

当前镜像源（如 npmmirror）**没有** npm audit API。审计请显式走官方源：

```bash
pnpm audit --registry https://registry.npmjs.org
```

目标状态：**No known vulnerabilities found**。

强制覆盖写在 [`pnpm-workspace.yaml`](../pnpm-workspace.yaml)（pnpm 12 不再读 `package.json` 的 `pnpm.overrides`）：

```yaml
overrides:
  typeorm: 0.3.31
  postcss: ^8.5.18          # next 链路 sourceMappingURL 读文件类问题
  axios: ^1.22.0            # nx 传递
  smol-toml: ^1.9.1         # nx 传递
  follow-redirects: ^1.16.3
  brace-expansion: ^5.1.2
  glob: ^14.0.6             # typeorm 曾拉 glob@10
  minimatch: ^11.0.8
  semver: ^7.8.6            # nx 传递 ReDoS GHSA-rfgr-cjwv-66j6
```

升依赖后若 audit 又红：

1. 先 `pnpm why <pkg>` 看是谁引入。
2. 优先等上游修复；急用再加 **精确** override，并跑 `pnpm typecheck` + `pnpm --filter @silky/web build` +（可选）`pnpm smoke:business`。
3. 大版本 override（尤其 `glob`）可能影响 TypeORM 按 glob 加载实体——改完必须回归。

### 4.6 开发工具 `nx`

- 已升到 **≥22.7.9**（当前约 22.7.12），覆盖早期 Zip-Slip / 命令注入 / 本机 socket 等 advisory。
- 日常脚本以 `pnpm` 为主；nx 主要用于工作区能力。升级 nx 可能引入新的传递依赖，需要再 audit。

### 4.7 刻意未升的大版本

| 包 | 现状 | 原因 |
| --- | --- | --- |
| NestJS | 11.x | 12 为功能大版本，非本轮安全刚需 |
| Next.js | 15.5.x | 已含 RSC 补丁；升 16 需单独评估 |
| TypeScript | 5.x | 勿跟 outdated 跳到 7 |
| dotenv | 16.x | 非紧急 |

---

## 5. 注册表与安装

- 本机可能使用 `registry.npmmirror.com`（见 `pnpm config get registry`）。
- **安全审计**始终加：`--registry https://registry.npmjs.org`。
- `allowBuilds` 中关闭了 `better-sqlite3` 原生编译（Windows 无 VS C++ 时易失败）；本地 SQLite 走 **sql.js**。

---

## 6. Docker / CI

- 编排：`docker-compose.yml` + `.env.docker.example` → 本地复制为 `.env.docker`
- 镜像：`deploy/api`、`deploy/web`、`deploy/nginx`
- **Nginx 必须钉 `nginx:1.30.9-alpine-slim`**（修 CVE-2026-132779 等）；禁止 `latest` / 浮动 `alpine`/`stable`。说明见 [`DEPLOYMENT.md`](./DEPLOYMENT.md)
- GitHub Actions：`.github/workflows/ci.yml`（typecheck、npmjs audit；Docker 矩阵并行构建 api/web/nginx + `nginx -v` 断言 1.30.9）
- Web 生产镜像依赖 `next.config` 的 `output: 'standalone'` + `outputFileTracingRoot`
- API 容器继续用 `@swc-node/register` 跑 TS 源（已放进 `dependencies`）

### 踩坑：Buildx 构建后本机 `docker run` 找不到镜像（nginx pin 校验）

现象（2026-12 CI）：「Build nginx…」绿了，「Verify nginx base image pin」却报：

```text
Unable to find image 'silky-erp-nginx:ci' locally
pull access denied for silky-erp-nginx ... exit 125
```

原因：`docker/build-push-action` 在 `push: false` 时默认只把结果留在 **Buildx 构建缓存**，**不会**加载进本机 Docker daemon 的 image store。后续 `docker run silky-erp-nginx:ci` 就会当远程仓库去拉，失败。

处理：nginx 那步必须 `load: true`（导出到本地 daemon），再 `docker image inspect` / `docker run … nginx -v` 断言 `1.30.9`。api/web 若只做「能构建」可不 load；一旦 CI 要用 `docker run` 验镜像，同样要 load。

钉扎要求不变：Dockerfile `FROM` 与运行时版本仍须是 **`nginx:1.30.9-alpine-slim`**。

---

## 7. Web UI：Tailwind v4 + shadcn/ui

- 主题与组件源码在 `packages/ui`（`src/styles/globals.css`、`src/components/*`）；`apps/web` 通过相对路径 `@import` 该 CSS，并配置 PostCSS/`@tailwindcss/postcss`。
- 双份 `components.json`（`apps/web` + `packages/ui`）走 monorepo 安装：在 `apps/web` 执行 `pnpm dlx shadcn@latest add <component>`。
- 官方 Cursor skill 已入库：`.cursor/skills/shadcn/`（同步自 [shadcn-ui/ui](https://github.com/shadcn-ui/ui)）。另有一份在 `.agents/skills/shadcn/`。
- tsconfig 的 `@silky/ui/*` → `packages/ui/src/*` 会覆盖 package exports；CSS 请用相对路径或保证 `src/styles.css` / `src/globals.css` 转发文件存在。
- **React 19.3 事件类型**：`@types/react` 已弃用 `FormEvent`（类型上并不对应真实 DOM 事件）。表单 `onSubmit` 处理器请用 `SubmitEvent`（`import { type SubmitEvent } from 'react'`）；按场景也可改用 `ChangeEvent` / `InputEvent` / `SyntheticEvent`。面板与登录页已统一为 `SubmitEvent`。

### 后台滚动与侧边栏固定

`AppShell` 外壳使用 `h-dvh` + `overflow-hidden` 固定在视口内；侧栏和主内容区各自拥有滚动容器，侧栏用 `overflow-y-auto`，主区用 `overflow-y-auto` + `scrollbar-gutter: stable`。不要把页面滚动交给 document，也不要只用 `position: fixed` 而不处理两列占位。`.page` / `.panel` 需保持 `min-width: 0`，避免宽内容造成横向溢出和滚动区域变化。

**响应式**：壳层断点为 Tailwind `lg`（1024）— `max-lg` 隐藏固定侧栏，改用 Sheet 抽屉；内容密度为 `md`（768）。JS 侧用 `apps/web/src/hooks/use-media-query.ts` 的 `SHELL_MEDIA_QUERY`，与 `lg:` 同源。导航 UI 抽在 `ConsoleNavPanel`，桌面 `aside` 与移动 Sheet 复用；路由变化与断点切换时关闭抽屉。主区 padding：`p-3 md:p-5 lg:p-6`。不要写死永远双栏的 `grid-cols-[240px_…]`（须带 `lg:`），也不要另起自定义 800px 断点或手机卡片列表第二套 UI。

### 浅色 / 深色主题

- 主题由 `apps/web/src/components/theme-provider.tsx` 统一维护，`silky-erp-theme` 写入 `localStorage`，并在 `<html>` 上切换 `.dark`。登录页与后台共用 `ThemeToggle`，不要各自实现独立状态。
- 颜色应在 `packages/ui/src/styles/globals.css` 的语义 CSS 变量（`--background`、`--foreground`、`--card`、`--sidebar` 等）中成对定义；组件优先使用 `bg-background`、`text-foreground` 等语义 token，避免写死浅色背景，否则暗色主题会出现局部不跟随。
- 当前切换使用 View Transition API 做点击位置圆形扩散，并禁用快照期间的子元素 transition，避免卡片、按钮和文字各自变色不同步；不支持该 API 或系统要求减少动态效果时直接切换。不要恢复全局逐元素主题色 transition。
- 原生滚动条使用语义色并随主题变化；不要为了定制外观引入 JavaScript 虚拟滚动。
- App Router 首屏在客户端读取主题偏好；若需要消除刷新时短暂闪烁，应另行设计服务端可读的主题偏好（例如 cookie），不要在服务端渲染阶段访问 `localStorage`。

### 后台首屏加载与布局稳定

- 固定视口 shell 保证 document 高度不随页面内容变化；长内容在主内容滚动区内滚动。检查时分别观察 `document.documentElement.scrollHeight`、`main.clientHeight` 和 `main.scrollHeight`，不要把内容区正常变长误判为视口跳动。
- 首屏使用稳定 skeleton / 状态占位，避免首批请求先后返回时整块区域反复显隐；固定状态提示的占位高度。给页面和面板设置 `min-width: 0`，避免横向溢出挤压布局。
- 采购 / 销售等刷新回调不要依赖请求返回后才填充的表单默认值，否则默认值更新会改变 callback 身份并触发整组重复请求。使用函数式状态更新；库存等多请求页面应并行加载，并在初次数据加载状态协调完成后显示内容。

### 登录前先确认 API 与数据库就绪（避免首次登录失败）

只检查 `/api/v1/health` 只能证明健康路由可响应，不代表数据库已连通、初始化和 seed 已完成。登录请求不应以首次提交作为“唤醒”后台/数据库的探测手段。

- 后端 `/api/v1/health/ready` 执行数据库 `SELECT 1`；前端登录前轮询该就绪端点，成功后再发送 `/auth/login`，有界等待超时则向用户明确报错，不要吞掉登录错误或伪装成认证失败。
- 本地开发中 API 与 Web 是分别启动的；排查首登失败时先看 API 启动日志、`/health`、`/health/ready`，再检查浏览器 Network 面板中的登录请求状态和响应。若 API 使用 Neon/Postgres，也要区分数据库冷启动/连接未就绪与用户名密码错误。
- 增改 readiness 行为时同时验证：API 类型检查、Web 类型检查、就绪端点返回，以及 API 未就绪时前端会等待并在超时后给出明确提示。

---

## 8. 后续开发检查清单（建议每次发版前）

- [ ] `pnpm audit --registry https://registry.npmjs.org` 干净或已评估残留
- [ ] `pnpm typecheck`
- [ ] `pnpm --filter @silky/web build`
- [ ] `DB_TYPE=postgres` 时 API 可启动；`pnpm smoke:business`（需 API 在跑）
- [ ] 未把真实 `DATABASE_URL` / JWT 写进文档或提交
- [ ] 新增实体使用可移植列类型，并注册到 `ALL_ENTITIES`
- [ ] 租户作用域接口使用 `RequestContext` / JWT，不恢复 `x-tenant-id`
- [ ] nginx Dockerfile 仍为已打补丁的精确版本（当前 `1.30.9-alpine-slim`）

---

## 9. 相关路径速查

| 路径 | 用途 |
| --- | --- |
| `pnpm-workspace.yaml` | workspaces + overrides + allowBuilds |
| `packages/config/src/env.ts` | 环境校验（Zod 4） |
| `packages/database/src/column-types.ts` | 双库时间列 |
| `packages/ui/src/styles/globals.css` | shadcn + Silky 主题 token |
| `packages/ui/src/components/*` | shadcn 组件源码 |
| `.cursor/skills/shadcn/` | 官方 shadcn Cursor skill |
| `apps/api/src/auth/*` | JWT |
| `apps/api/src/bootstrap/seed.service.ts` | 权限同步 + `SEED_DEMO` / `BOOTSTRAP_ADMIN_*` |
| `packages/database/src/migrations/` | Postgres 基准迁移 |
| `scripts/api-entrypoint.sh` | 生产先 migrate 再启 API |
| `scripts/smoke-business-flow.mjs` | 业务冒烟 |
| `scripts/test-neon-connection.mjs` | Neon 连通性 |
| `scripts/bench-neon-latency.mjs` | Neon 真实 RTT（`pnpm smoke:neon:latency`） |
| `scripts/reinit-postgres.mjs` | 清空 Neon `public` schema（危险；再 `pnpm dev:api` 同步+种子） |
| `deploy/nginx/Dockerfile` | nginx **1.30.9-alpine-slim** 安全钉扎 |
| `docs/DEPLOYMENT.md` | 容器部署说明 |
| `.github/workflows/ci.yml` | CI |
