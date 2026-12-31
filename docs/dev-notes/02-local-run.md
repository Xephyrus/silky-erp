# 2. 本地运行要点

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/02-local-run.md)

---

### 局域网 / 手机访问本机前端

用手机或其它设备打开 `http://<电脑局域网IP>:3000` 时，前端走同源 `/api/v1`，由 `apps/web/next.config.ts` 在 `next dev` 下代理到 `http://127.0.0.1:3333`（可用 `SILKY_DEV_API_PROXY` 覆盖）。需同时跑 `pnpm dev:api` 与 `pnpm dev:web`，改代理后重启 web。勿在手机上指望 `NEXT_PUBLIC_API_URL=http://localhost:3333`（那是手机自己的 localhost）。

### API 必须用 SWC，不要用 plain `tsx`

TypeORM / Nest **legacy decorators** 与 `tsx`（esbuild）不兼容，会在实体装饰器处报错（`constructor` undefined）。

```bash
pnpm dev:api   # node --watch --import @swc-node/register/esm-register
```

配置见 `apps/api/.swcrc`（`legacyDecorator` + `decoratorMetadata`）。

### 域服务拆分 + Vitest 关键单测

> **持续约定（勿回潮）**：门面稳定、实现按子域拆分、Controller/跨模块只注门面、巨型文件先删死代码再抽同伴/面板、纯逻辑进 `*.util.ts`。完整原则与禁令见 [`CODING_STANDARDS.md`](../CODING_STANDARDS.md)「可维护性」、[`ARCHITECTURE.md`](../ARCHITECTURE.md)「门面 + 子服务」。

`inventory` / `sales` / `finance` / `purchase` / `manufacturing` / `hr` 按子域拆成 Nest 子服务，门面类名（`InventoryService` 等）与对外方法不变；Controller / 跨模块注入仍只依赖门面。物理目录按子域分文件夹（类名与 HTTP 路径不变）：`finance` 根仅留 module/门面，业务在 `ar-ap/`、`gl/`、`bank/`、`periods/`；`manufacturing` 根留 module/门面/controller/`mrp.service`，业务在 `wo/`、`sco/`、`resources/`；`hr` 根留 module/门面/controller/`hr-date.util`，业务在 `employees/`、`punch/`、`shifts/`、`leave/`、`payroll/`。

| 门面                   | 主要子服务                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InventoryService`     | `InventoryItemService`（物料 + 补货建议）、`InventoryLocationService`（仓/库位）、`InventoryLotService`（批次主档）、`StockQueryService`（水位/流水查询）、`StockEngineService`（调整/预留/冲回）、`QualityInspectionService`（入库质检挂预留）、`SerialNumberService`（序列号登记/消耗）、`StockTransferService`、`StocktakeService`                                                                                                                                                                         |
| `SalesService`         | `CustomerService`、`PriceListService`、`SalesOrderService`（CRUD/审批）、`SalesOrderFulfillmentService`（出货/冲销出货）、`SalesQuoteService`、`SalesReturnService`                                                                                                                                                                                                                                                                                                                                           |
| `PurchaseService`      | `VendorService`、`PurchaseOrderService`（CRUD/审批/SO 关联）、`PurchaseOrderFulfillmentService`（收货/冲回收货/委外收货推进）、`PurchaseRfqService`、`PurchaseReturnService`                                                                                                                                                                                                                                                                                                                                  |
| `ManufacturingService` | `BomService`、`WorkCenterService`、`RoutingService`、`WorkOrderService`（CRUD/审批）、`WorkOrderIssueService`（齐套/领退料）、`WorkOrderFulfillmentService`（报工/完工/冲回完工/报废/冲回报废/取消；经 `InventoryService.adjustStock` + `GlService` WIP）、`SubcontractOrderService`（CRUD/审批）、`SubcontractOrderIssueService`（发/退料）、`SubcontractOrderFulfillmentService`（收回/冲回收回/取消）、`MrpService`                                                                                                                   |
| `FinanceService`       | `ArInvoiceService`、`ArCreditNoteService`、`ApInvoiceService`、`ApDebitNoteService`、`AgingService`、`AdvanceService`；并列导出 `GlService`（薄门面 → `GlCoaService` / `GlJournalService` / `GlDocumentPostingService` / `GlCloseFxService` / `GlCashFlowService`）、`AccountingPeriodService`、`BankReconService`（薄门面 → `BankAccountService` / `BankStatementService`）；HTTP 由 `FinanceArApController` / `FinanceGlController` / `FinancePeriodsController` / `FinanceBankController` 分摊（路径不变） |
| `HrService`            | `HrEmployeeService`（员工+考勤）、`PunchDeviceService`（打卡设备/token）、`PunchIngestService`（打卡导入+设备推送）、`WorkShiftService`（班次主档+对照报表）、`LeaveRequestService`、`OvertimeRequestService`、`PayrollService`                                                                                                                                                                                                                                                                               |

纯函数抽到同目录 `*.util.ts`（如 `gl-math`、`sales-credit`、`lot-filter`、`finance-notes`、`finance-payment`、`payroll-math`、`bom-explode`、`wo-cost`、`leave-balance`、`cash-flow`、`fx`、`punch-ingest`、`punch-vendor`、`shift-attendance`、`bank-statement-csv`、`bank-recon`、`ap-three-way-match`、`pl-close`）。`@silky/api` 用 Vitest 覆盖税拆分、凭证平衡、信用敞口、CLOSED 批次过滤、薪资日/时薪、多层 BOM 展开、WIP 释放金额、假期余额扣减、现金流分类、单据外币折算、打卡 CSV/ATTLOG/HIK_JSON 解析、班次迟到/跨夜/工作日掩码、银行对账单多格式导入、对账建议勾对、AP 三单匹配容差、已签发空行按表头锚定重建、年结转留存等（`pnpm --filter @silky/api test` 或根目录 `pnpm test`）；端到端仍用 `pnpm smoke:business`（已签发 AP 空行回填套件在非 production API 同时设 `SILKY_SMOKE_HOOKS=1` 时会删行再 get 验证恢复）。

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

制造新增字段由迁移 `1734320000000-ManufacturingIssueWipSnapshots` 创建：`work_orders.kit_locked`、`work_order_lines` / `subcontract_order_lines` 的 `issued_wip_amount` 与 `issued_wip_layers`（JSON 成本层）。迁移前已发料的旧行没有成本层，按旧数据回退当前 firm PO 价；迁移后每次发料（含零成本）都会记录一层，退料按后进先出消耗对应层。另有迁移 `1734500000000-ManufacturingCompletedCostAmount`（`completed_cost_amount`，完工/收回累计 WIP 释放额，供报表/DTO）与 `1734510000000-ManufacturingScrapedCostAmount`（`work_orders.scraped_cost_amount`，累计报废 WIP 核销额）；`1734520000000-ManufacturingCostEventLayers` 新增 `work_orders.completed_cost_layers` / `scraped_cost_layers`、`subcontract_orders.completed_cost_layers`：每次完工/报废/收回追加数量与释放额成本层（零成本事件也落层），`uncomplete`/`unscrap`/`unreceive` 只按 LIFO 冲回成本层覆盖的数量，历史无层数量或超出覆盖数量被拒绝，不再用金额 0 表示“无快照”。

财务/销售/人事新迁移：`1734330000000-ApPaymentBankAccount`（AP/借项付款银行）、`1734340000000-ArPaymentBankAccount`（AR/贷项退款银行）、`1734350000000-PaymentTermsDueDate`（客户/供应商账期 + 发票/账单到期日）、`1734360000000-CustomerVendorAdvances`（预收/预付订金及核销表）、`1734370000000-CreditDebitNoteApplications`（贷/借项核销到 SI/PI）、`1734380000000-ApThreeWayMatch`（采购账单行与租户数量/单价容差）、`1734390000000-ShiftAnomalyPayroll`（班次扣薪开关与薪资异常字段；迁移把既有班次设为关闭，服务/UI 新建班次默认也改为关闭）、`1734400000000-ApplicationReversals`（订金/贷借项核销的 `reversed_at` 审计撤销）、`1734430000000-HrHolidays`（租户节假日主档 `hr_holidays`）、`1734440000000-ShiftRuleHistory`（`work_shifts.penalty_rule_history_json` 生效期规则版本；旧行为 NULL，服务惰性视为 1970-01-01 基线）、`1734450000000-LeaveDaySession`（请假 `day_session` AM/PM）、`1734460000000-CnDnRequireSameSource`（租户 CN/DN 同源硬拦）、`1734470000000-BackfillIssuedApInvoiceLines`（空行已签发族采购账单按表头金额锚定补行；SQLite 依赖 get/list 懒补）、`1734480000000-PoReceiveCostLayers`（PO 行 `receive_cost_layers` 供 unreceive 回滚 unitCost；旧行 NULL）、`1734490000000-InvoicePaymentReversals`（SI/PI 现金付款 `reversed_at`）。银行账户可空，旧数据回退 `1001`；账龄到期日按 `BUSINESS_TIMEZONE` 自然日，`asOf` 按其所在业务日日终截断；外币订金及贷借项核销的汇率差额进 `6603`（同历史汇率不过账）；核销可撤销并反冲 GL。

质检让步/部分放行迁移：`1734410000000-QualityPartialRelease` 为 `quality_inspections` 增加 `accepted_quantity` / `rejected_quantity` / `concession_quantity`（decimal(18,4) 默认 0）与 `serial_decisions_json`；升级时把既有 `PASSED` 回填 `accepted_quantity = quantity`、`FAILED` 回填 `rejected_quantity = quantity`，`PENDING` 保持 0（SQLite `synchronize` 旧行由服务层按状态回退推导）。回滚删除上述四列。决策层迁移：`1734530000000-QualityDecisionLayers` 增加可空 `decision_layers_json`；每次 pass/fail 追加层，供 `undo-pass`/`undo-fail` 按 action LIFO 冲回；旧行无层禁止冲回。薪资应计事件迁移：`1734540000000-PayrollAccrualEventSeq` 为 `payroll_runs` 增加 `accrual_event_seq`（integer，非空默认 0），供 `unpost` 后重新 `post` 使用新的 `payroll_run` 凭证 `sourceId`（首次过账仍为裸 `runId`，重过账为 `{runId}#{seq}`），避免命中已冲销原凭证的幂等键。

库存主档（物料 sku、仓库 code、库位 `(warehouseId,code)`、批次 `(itemId,code)`）唯一约束为部分索引 `WHERE deleted_at IS NULL`（migration `173421…-SoftDeletePartialUniques`）：软删后可重建同 code；恢复时若活行已占用同 key 则 400。

AR/AP 账龄：发票/账单按 `dueDate` 的 `BUSINESS_TIMEZONE` 自然日计逾期天（当地午夜翻转；缺省回退 `issuedAt` 的业务日期）分桶；贷项/借项按 `issuedAt` 的业务日期计。历史查询的 `asOf` 先换算为 `BUSINESS_TIMEZONE` 的业务日期，再包含到该业务日 23:59:59.999；`asOf` 也接受纯日期（按业务时区当日 12:00 定位业务日）。发票 `openAmount` 为正，贷项/借项为负；`totalOpenAmount` 为净额，另有 `invoiceOpenAmount` / `noteOpenAmount`。客户/供应商主档 `paymentTermsDays` 在 SI/PI 签发时写入 `dueDate`（净 N 天；0/空=签发日到期）；发票创建与草稿行可填到期日覆盖。预收/预付订金（`customer_advances`/`vendor_advances`）创建即过账 2203/1123，可核销到已开立发票抬 `paidAmount`；已签发贷/借项可 `apply` 到同伙伴同币种开放 SI/PI（部分核销，抬双方 `paidAmount`；同历史汇率不过账，不同汇率差额过 `6603`）；已核销记录可撤销（`POST .../applications/:applicationId/reverse`，写 `reversed_at`、回退双方 `paidAmount` 并反冲 GL）。账龄已付=银行收付 + `*_advance_applications` + 贷/借项核销（均按 `paidAt`/`appliedAt≤asOf`，且 `reversed_at` 为空或 `>asOf`）；未核销客户预收抵减信用占用。

### 双库列类型

sql.js 不支持 Postgres 的 `timestamp` / `uuid` 列类型声明；Postgres 不支持 `datetime`。统一用：

- 主键与外键：`varchar(36)`（`TenantBaseEntity` 用 `@PrimaryColumn` + `@BeforeInsert` 写 UUID；避免 Postgres 原生 `uuid` 与 `varchar` FK 无法 join）
- 时间：`dateTimeType()` → postgres=`timestamptz`，sqlite=`datetime`

见 `packages/database/src/column-types.ts`。

### 演示账号（Seed）

API 启动时写入缺失的演示数据（`SeedService`）。新增 `PermissionResource` 时会补齐权限行并同步到 `admin`（全量）/`viewer`（read）；已登录用户需 refresh / 重新登录才拿到新权限。

| 项          | 值                                                                       |
| ----------- | ------------------------------------------------------------------------ |
| tenant slug | `demo`                                                                   |
| admin       | `admin@silky.local` / `admin123456`（全权限角色 `admin`）                |
| viewer      | `viewer@silky.local` / `admin123456`（只读角色 `viewer`，全部 `*:read`） |
| warehouse   | `MAIN`                                                                   |

仅用于本地 / 演示，上线前必须改密并关闭或替换默认种子。

### RBAC 约定

- 权限码格式：`resource:action`（如 `item:create`）；JWT 登录时写入 claims
- `@RequirePermissions(...)` + 全局 `PermissionsGuard`；`resource:manage` 覆盖该资源全部 action
- 变更用户角色、或改角色权限/元数据后，目标用户需 **refresh / 重新登录** 才会更新 JWT 内权限（本阶段无即时重签）
- 禁止拆掉租户内最后一个 `admin` 角色绑定
- 系统角色：`admin` / `viewer` 不可删除；`admin` 的 `code` 不可改（可改 `name`）；删角色前须无用户挂靠

---

### Web 操作台

```bash
pnpm dev:api
pnpm dev:web   # http://localhost:3000 → /login
```

- 会话存在浏览器 `localStorage`（键 `silky.auth`）
- 演示账号同 Seed：`admin@silky.local` / `viewer@silky.local`，密码 `admin123456`
- 可操作：首页运营看板、主数据编辑/软删/恢复（物料/仓库/库位/供应商/客户/员工）、审批台（PO/SO/调拨/退货/工单/委外/请假/加班/手录凭证/销采发票多步待审批准/拒绝 + 按单据类型配置步骤/金额阈值/多角色与指定用户或签ANY·会签ALL；有待审单时不可改该类型流程）、人事班次主档/员工默认班次/班次对照报表 + 考勤日录入/假期额度（FULL·MONTHLY 计提+年终结转）与请假加班（统一审批）/月薪·计件·提成·社保公积金与薪资运行（科目映射+按实发部分出款）、制造多层 BOM/工单（LEAF 压平或 STOP_AT_MAKE 中间件停靠；提交审批→下达→领料→完工/冲回完工/报废/冲回报废）+ 委外加工台（发料/收回/冲回收回）+ 手工/需求驱动 MRP→DRAFT PO/DRAFT 工单、库存水位（库位+批次切片 + 在手/预留/可用）、补货建议、盘点（按切片；序列号行按差异填码）、质检台（pass/fail）、序列号台、库存调整/调拨、采购收货填库位+批次（可填序列号）、销售出货可选切片否则 FIFO（可填序列号）、财务台账龄（按到期日）/预收预付订金/税率/科目/凭证（entryDate/提交审批过账/冲销）/月结损益/年结/现金流量表直接法+间接法+分类主档/余额/会计期间软关账/银行对账（多格式 CSV/TSV 文件或粘贴导入/双向部分勾对）与开放单据收付（现金收付款可撤销并反冲凭证）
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
pnpm smoke:business       # 同上，另含 DEFAULT 库位/库位 CRUD、软删后同 sku/库位 code 重建、收货批次切片、unreceive 不误扣其它 lot、质检 lite（inspectionRequired 收货挂预留→pass 放 ATP/fail 报废出库+PENDING 拦 unreceive）、序列号 lite（serialTracked PO 收货 AVAILABLE→即时调拨迁仓→SO 出货 CONSUMED→unship 恢复→unreceive void+缺码/非追踪带码 400+正调整登记+WO 完工登记+WO 冲回完工 void+WO·SCO 发料 CONSUMED+WO·SCO 取消 restore+质检 fail 消耗挂码+采购退货 void+销售退货 restore+盘点± register/consume）、账龄贷项负向 open、贷/借项 apply 核销 SI/PI、盘点按 bin+lot、调拨保留批次、交易多步审批（金额阈值/角色 403/或签ANY·会签ALL/用户矩阵 ANY·ALL）submit→approve、手录凭证/销采发票/贷项/借项 submit→approve→POSTED/ISSUED、制造多层 BOM/工作中心+工艺路线工序快照报工（PENDING 拦成品完工）/产能负荷+FORWARD/BACKWARD 跨日拆分 APS lite+objective/optimizeBest+齐套 kit-status/kit-lock/requireKit+WC 换型分钟/FG→FG 换型矩阵/工单领料完工（WIP GL 1403/1405）/工单冲回完工 uncomplete（work_order_uncomplete Dr 1403/Cr 1405）/工单报废（work_order_scrap Dr 6401/Cr 1403）/委外发料收回（subcontract_issue/fee/complete + unreceive + backflush 倒冲 + 关联 PO 禁普通收货可开票）/成品出货 COGS 6402/STOP_AT_MAKE 子→父中间件/手工+需求驱动 MRP→DRAFT PO/DRAFT 工单（含 LEAF 中间件分层净算+自制件 WO 供应）、会计期间关账拦提交/过账、银行对账勾对/建议勾对一键确认/多格式 CSV·TSV 导入/银行侧拆分+凭证侧部分勾对/reopen+unmatch、凭证冲销、月结损益（期间仍 OPEN）+年结幂等+现金流量表直接/间接法+分类主档种子、单据外币 USD×汇率本位过账、打卡导入/设备推送（CSV·ATTLOG·HIK_JSON→PRESENT + externalKey 防重 + device-ingest LATE）+班次主档/默认班次/迟到对照报表 LATE、人事请假/加班经 ApprovalRequest 批准+假期额度扣减/超额/退回与薪资过账（含 WO 报工生产工时）/出款锁+计提与代发凭证、运营看板汇总等断言
```

### Neon 区域与延迟（本地开发）

美国区域到国内/东亚办公网延迟常到数百毫秒～秒级，业务冒烟会明显变慢。团队已改用 **新加坡** Neon（host 含 `ap-southeast-1`）。测延迟：

```bash
pnpm smoke:neon:latency
# 或指定采样次数：node scripts/bench-neon-latency.mjs --rounds=20
```

脚本输出 `connectMs`（含 TLS/鉴权）与暖机后 `select1` 的 min/avg/p50/p95/max，**从不打印** `DATABASE_URL`。参考样例（2026-03，办公网 → `ap-southeast-1` pooler）：`connectMs ≈ 370`，暖机 `SELECT 1` `avg ≈ 56ms`（`p95 ≈ 56ms`）。若 `connectMs` 长期 >1s 或 RTT `avg` >200ms，优先检查是否连错区域 / 是否走了非 pooler 主机。
