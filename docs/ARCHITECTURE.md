# Silky ERP 架构

> 中文（默认） · [English](./ARCHITECTURE_EN.md)

借鉴 [Ever Gauzy](https://github.com/ever-co/ever-gauzy) 的模式（多租户、CQRS、模块化 API），以**全新代码**实现。**不要**拷贝 Gauzy 源码；Silky 原创代码不适用 AGPL。

端到端业务状态与跨域衔接见独立文档：[业务流程（Mermaid）](./BUSINESS_FLOWS.md)。

## 目标

- Phase 1：组织 / RBAC、库存、采购、销售的多租户 ERP
- 本地 SQLite 快启；团队 / 预发 / 生产共用 Neon PostgreSQL
- 合约、领域、API、UI 严格分层

## 技术栈

| 层           | 选型                                                         |
| ------------ | ------------------------------------------------------------ |
| Monorepo     | pnpm workspaces + Nx                                         |
| 运行时       | Node.js 24.x                                                 |
| API          | NestJS + CQRS（预留）                                        |
| ORM          | TypeORM                                                      |
| 数据库       | Neon PostgreSQL（主）+ sql.js/SQLite（本地快启，无原生编译） |
| API 开发运行 | Node + `@swc-node/register`（Nest/TypeORM legacy 装饰器）    |
| Web          | Next.js（App Router）+ React + TypeScript                    |
| UI           | Tailwind + shadcn 风格原语，封装在 `@silky/ui`               |
| 认证         | JWT + refresh；角色 / 权限守卫                               |
| 租户         | 共享 schema + 租户行上的 `tenantId`                          |

## 仓库布局

```text
silky-erp/
├── apps/
│   ├── api/                 # NestJS HTTP API
│   └── web/                 # Next.js 管理端
├── packages/
│   ├── contracts/           # 共享 DTO / API 类型 (@silky/contracts)
│   ├── common/              # 枚举、错误、纯工具 (@silky/common)
│   ├── i18n/                # 中英词条与 t()/resolveLocale (@silky/i18n)
│   ├── config/              # 环境 schema 与加载 (@silky/config)
│   ├── database/            # 实体、Postgres 迁移、DataSource (@silky/database)
│   └── ui/                  # 共享 React 组件 / token (@silky/ui)
├── docs/                    # 架构与规范（中文默认，*_EN.md 英文）
├── .cursor/rules/           # Agent 强制规则
├── .env.example             # 仅公开占位模板
└── AGENTS.md
```

## Web 路由与权限

- `apps/web/src/app/(console)/` 管理端路由按业务域组织；库存、制造、采购、销售、财务和人事使用独立子路由，模块根路径跳转至当前用户有权限访问的首个页面。
- `apps/web/src/features/<domain>/` 放置可复用的域组件；路由页面负责组合对应业务内容。跨域页面组件放在 `apps/web/src/components`，基础控件与主题 token 统一放在 `packages/ui`。
- `CONSOLE_NAV` 为导航项声明后端权限码；侧栏按会话权限过滤，`ConsoleAccessGate` 校验路由深链并将无权访问者导向可访问页面。概览、组织权限和审批保留单页入口。
- 首页运营看板汇总近六个月采销趋势、审批状态、近期订单、待办及采销/库存/财务指标；摘要卡片与快捷入口按会话权限显示。

## 逻辑分层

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

## 多租户

- 模型：**共享 schema**，租户绑定行强制 `tenantId`（类 Gauzy `TenantBaseEntity` 思路）。
- 租户从已认证会话 / JWT claims 解析 — 切勿单独信任客户端传来的 `tenantId`。
- 租户作用域查询必须过滤 `RequestContext.tenantId`。
- 跨租户访问硬失败（403），禁止静默空结果。

## API 模块图（Phase 1）

| 模块            | 职责                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `identity`      | 用户、凭证、JWT 签发 / refresh                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `organization`  | 租户、组织 + 部门（同树 `type`: `ORGANIZATION` \| `DEPARTMENT`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `rbac`          | 角色 CRUD、权限目录与覆盖、用户角色绑定（系统角色保护）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `inventory`     | 物料/仓库/库位/批次主数据（软删+恢复；建仓自动 DEFAULT 库位；物料可选 `inspectionRequired` / `serialTracked`）、水位按物料+仓+库位+批次切片（在手/预留/可用）、**质检 lite**（入库后 PENDING 预留 ATP；按数量分批 pass 放行 / fail 报废，剩余继续待检；让步接收单独计数；全部判定后 PASSED/FAILED/PARTIALLY_PASSED；序列号逐码判定并保留原挂码）、**序列号 lite**（收货/正调整/WO·委外成品入库/盘点盘盈登记 AVAILABLE；出货/负调整/盘点盘亏/质检 fail CONSUMED；采购退货 void 删除；销售退货恢复 AVAILABLE；调拨迁转 AVAILABLE 仓位）、补货建议（再订货点 − 开放 PO）、盘点、手工调整（必填 reason）、调拨单（DRAFT→提交审批→发出→接收；支持 `unreceive`/`unissue` 两步冲回）与即时调拨封装、质检决策层冲回、盘点 `unpost`、流水账                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `purchase`      | 供应商（软删+恢复）、采购询价（转 DRAFT PO）、采购单检索（可按 `salesOrderId`）、提交审批/收货/冲回收货/取消、采购退货（含 `unreturn` 冲回，关联 PO 保留原入厂序列号来源）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `sales`         | 客户（软删+恢复）、价目表、销售单检索、DRAFT 缺料生成关联 PO、提交审批后确认（ATP 预留 + 信用额度）/出货/冲回出货/取消、报价、销售退货（含 `unreceive` 冲回）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `approval`      | 通用审批：`ApprovalRequest` + 按单据类型可配多步流（可选金额阈值 `amountMin`、审批角色）；同单据仅一条 PENDING；末步批准才执行激活副作用；挂接 PO/SO/调拨/采退/销退/工单/委外加工单/请假/加班                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `finance`       | 简易应收/应付：销售发票与收款、采购账单与付款；客户/供应商账期（净 N 天）签发写入 `dueDate`；客户预收/供应商预付订金（2203/1123，创建即过账，可核销到已开立 SI/PI）；退货贷项/借项与退款冲账（租户 cnDnRequireSameSource 开启后要求源/目标订单均非空且相同，缺源单或不同源均拒绝，默认关）；单据外币 lite（租户本位币 + 发票/贷借项 `currency`·`exchangeRate`，签发/收付折算本位入账）+ 月末汇兑重估（未结 AR/AP 与外币现金↔6603）；外币现金科目双币分录/余额；AR/AP 账龄汇总（按到期日逾期天，缺 dueDate 回退签发日；贷/借项 open 为负计入净额）；Phase-lite 总账/税务（COA + 复式凭证 + 税率；签发/收付自动过账；`entryDate`/冲销；按月会计期间软关账；月结损益至 3103 本年利润、年结再转 3104 未分配利润；现金流量表直接法+间接法（科目→分类主档）；银行账户+对账单双向部分勾对+金额/日期建议一键确认+多格式 CSV/TSV；采购账单行三单匹配 lite（相对 PO 已收量/单价+租户容差硬拦）；财务台科目/凭证/余额/期间/月结/年结/现金流/银行/订金；开票仍在采销面板）                                                                                                                                                                                                                                       |
| `hr`            | Phase-lite 人事：员工主档（挂组织、可选关联用户、`baseSalary`/`pieceRate`/`commissionRate`/`contributionBase`+社保公积金费率、可选 `defaultShiftId`、软删/恢复）+ 班次主档 lite（`work_shifts`：HH:mm 窗口/宽限/工作日掩码、生效期惩罚规则版本 `penalty_rule_history_json`）+ 节假日主档（`hr_holidays`）+ 手工考勤日记录 + 请假/加班统一 `ApprovalRequest`（DRAFT→SUBMITTED+PENDING→APPROVED；拒绝/取消待审回 DRAFT；已批 CANCEL）+ 自然年假期额度（政策 FULL/MONTHLY 计提 + `carryoverMaxDays` 年终结转；员工覆盖年天数；末步批准扣减、cancel 退回；UNPAID 不走额度）+ 按月简易薪资（底薪+加班1.5×+WO 生产工时1.0×+计件×DONE 工序数+生产提成%−无薪假−班次异常分钟×分钟单价；个人社保公积金从应发扣得实发；`post` 按租户科目映射借费用/贷应付职工与社保公积金→POSTED；`payout` 按实发部分代发贷银行或 1001，支持 LIFO 出款冲回与 `unpost` 后重新过账（`accrualEventSeq` 递增新应计 `sourceId`）；异常对照按在职日期裁剪且截至业务昨日，班次规则按 workDate 解析历史版本；新班次默认不扣异常；节假日/全额请假日跳过，`daySession=AM|PM` 半日的 AM 迟到/PM 早退最多豁免半天应勤分钟（超出仍计）、缺卡按半班，`FULL` 等比半日仅折缺卡）；打卡导入 + 设备主档/token 推送（GENERIC/ATTLOG/HIK_JSON→`punch_events`→无日记录则 PRESENT）+ 班次对照报表（按日排班优先，否则默认班次；班次窗按 BUSINESS_TIMEZONE；跨夜按班次窗归集打卡→迟到/早退/缺卡；班次 `payrollDeductAnomalies` 开启时按分钟扣应发）+ 按日排班 lite；不做 SDK/生物特征/自动轮转·一日多班与按员工银行明细 |
| `manufacturing` | Phase-lite 制造：多层 BOM（组件可挂中间件活动 BOM；`explosionMode` 默认 LEAF 压平叶子，可选 STOP_AT_MAKE 停靠中间件库存）+ 工作中心/工艺路线（成品活动路线工序快照到工单；报工 DONE；有工序时须全部 DONE 才可成品完工；产能负荷+FORWARD/BACKWARD 跨日拆分排程日历 APS lite + `objective`/`optimizeBest`；WC `changeoverMinutes` + `changeover-rules` FG→FG/`*` 矩阵）+ 工单（可选 `dueDate`；`GET .../kit-status` 齐套；`kit-lock`/`kit-unlock` 预留/释放；`issue.requireKit` 未齐套拦领料；DRAFT→提交审批→下达→领料出库→完工入库或报废；完工/报废可选 `backflush`；领料/完工过账 WIP `1403` / FG `1405`；报废 `Dr 6401/Cr 1403`（`scrapedQuantity`，无 FG 入库））+ **委外加工 lite**（`subcontract_orders`：BOM 发料→WIP；收回成品+加工费资本化；收回可选 `backflush`；关联 DRAFT PO 仅 AP 开票、禁止普通收货入库）+ MRP（手工成品需求；或按仓开放 WO/SO 需求驱动净需求→DRAFT PO / 自制件→DRAFT 工单；LEAF 展开时按中间件可用/在途 PO/计划 WO 未完工量（含 DRAFT）分层净算后再下压）；库存经 `InventoryService`                                                                                      |
| `dashboard`     | 运营看板：采销开放单数、补货建议数、AR/AP 未结金额与笔数、近六个月采销趋势、审批状态、近期订单和权限相关待办（只读）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### 门面 + 子服务（可维护性硬约定）

四大交易域与制造/人事采用 **门面 + 子服务**：Controller / 跨模块 DI 只注入 `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService`（及人事/制造门面）；业务落在同模块子服务（如 `StockQueryService` / `StockEngineService`、`QualityInspectionService`、`SerialNumberService`、`SalesOrderService` + `SalesOrderFulfillmentService`、`ArInvoiceService` / `ApInvoiceService`、`PurchaseOrderFulfillmentService` 等）。`manufacturing`：`ManufacturingService` → BOM/WC/Routing（`resources/`）+ WO 同伴（`wo/`）+ 委外同伴（`sco/`）+ `MrpService`。`hr`：`HrService` → 员工 / 打卡 / 班次 / 假勤 / 薪资（`employees/` `punch/` `shifts/` `leave/` `payroll/`）。`finance` 另并列 `GlService`（薄门面 → Coa/Journal/DocumentPosting/CloseFx/CashFlow）、`AccountingPeriodService`、`BankReconService`（薄门面 → Account/Statement）；源码 `ar-ap/` `gl/` `bank/` `periods/`（根仅 module + AR/AP 门面）；HTTP 多 Controller 分摊、路径不变。

**为何如此**：避免单文件上千行、职责缠绕，使评审、定位缺陷与按子域演进成为常态。新功能优先加同伴服务或子面板，再经门面导出；**不要**为省事把逻辑塞回门面或巨型 `*-client` / `*Console`。纯计算放 `*.util.ts` 并用 Vitest 钉住。细则与禁令见 [`CODING_STANDARDS.md`](./CODING_STANDARDS.md)「可维护性」；门面对照表见 [`dev-notes/02-local-run.md`](./dev-notes/02-local-run.md)。

后续模块按相同模式以 Nest 模块接入。

## Phase 1 领域约定（摘要）

- 主数据软删用 TypeORM `softRemove` / `recover`；`isActive` 仅表示启用，不等于删除；列表 `?deletedOnly=true` 查已删。库存主档（物料/仓库/库位/批次）唯一为部分索引（仅 `deleted_at IS NULL`），软删后可重建同 sku/code。
- 库存变动一律落 `stock_movements`；仅手工调整 / 盘点过账写 `reason` 或 `referenceType=stocktake`（收发/冲回的 `reason` 多为 `null`；调拨单可写单据 `reason`，`referenceType=stock_transfer`）。
- 水位唯一键：`tenantId + itemId + warehouseId + binId + lotCode`（`lotCode` 空串表示无批次）。非空批次有独立 Lot 主档（`(tenantId, itemId, code)`）；入库 ensure 主档；**`CLOSED` 批次不可再参与出入库 / FIFO / 预留**。入库缺省 DEFAULT 库位；出库未指定切片时按 `createdAt` FIFO 跨库位/批次扣减（跳过 CLOSED）；预留同样 FIFO 分摊到切片。物料 `inspectionRequired` 时，PO 收货 / WO 完工 / 委外收回入库后建 `quality_inspections`（`PENDING`）并预留等量 ATP；`pass`/`fail` 可整单或按数量分批（未决数量继续 PENDING）：通过释放对应预留并累计放行/让步数量，不通过释放对应预留、消耗所选序列号后按质检单原库位/批次 OUTBOUND 报废；全部判定后无拒收→PASSED、无放行→FAILED、两者皆有→PARTIALLY_PASSED；PO 有 PENDING 质检时禁 `unreceive`；质检支持按决策层 `undo-pass`/`undo-fail` LIFO 冲回。物料 `serialTracked` 时，PO 收货 / 正调整 / WO 完工 / 委外收回 / 盘点盘盈登记 `serial_numbers`（`AVAILABLE`，码租户唯一）；SO 出货 / 负调整 / 盘点盘亏 / 质检 fail → `CONSUMED`；采购退货 void 删除 AVAILABLE；销售退货收货恢复 `AVAILABLE`（关联 SO 时须匹配出库来源）；仓间调拨签发→在途→收货迁转仓位且保持 `AVAILABLE`；冲回须原码；采退 `unreturn` 关联 PO 时保留原 PO 来源，独立采退用 `PURCHASE_RETURN` 来源。
- 正式调拨单：`DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_RECEIVED|RECEIVED`；批准时源仓 FIFO 出库并入系统在途仓 `IN_TRANSIT`（同批次），接收时从在途出库入目标仓 DEFAULT；DRAFT/待审不预留；在途仓不可作 SO/PO 履约仓；`POST /stock-transfers` 仍为即时封装（事务内经在途）。`unreceive`/`unissue` 支持两步冲回；全量 `unissue` 回 `DRAFT` 清 `issuedAt`/`receivedAt`，序列号按恢复切片回到原库位/批次（不匹配 400 回滚）。
- 交易审批：PO/SO/调拨/采退/销退/工单/委外加工单 `DRAFT→PENDING_APPROVAL`（创建 `ApprovalRequest`，可按流多步）；提交快照金额；步骤按 `amountMin` 过滤；末步批准后进入可履约态（PO/采退 `SUBMITTED`，SO/销退 `CONFIRMED`+副作用，调拨 `ISSUED`，工单/委外 `RELEASED` 且委外批准时建关联 DRAFT PO）；拒绝/取消待审回 `DRAFT`。请假/加班：域状态仍 `SUBMITTED` 并挂 `ApprovalRequest`（无金额阈值；可选角色/用户步骤）；末步批准才 `APPROVED` 并扣假期额度；拒绝/取消待审回 `DRAFT`；已批准 cancel 仍在人事域（额度退回+薪资锁月）。财务：手录凭证 `DRAFT→PENDING_APPROVAL→POSTED`（仅手录可 submit；业务自动凭证仍内部直过账）；销售发票/采购账单 `DRAFT→PENDING_APPROVAL→ISSUED`（批准时拆税并过账）。步骤支持或签(ANY)/会签(ALL)跨多角色与指定用户（用户矩阵）。
- 补货建议：活跃物料设了 `reorderPoint` 且 `available + 在途 PO 未收量` 低于再订货点时列出建议；默认全仓 ATP（排除在途仓）+ `DRAFT`/`PENDING_APPROVAL`/`SUBMITTED`/`PARTIALLY_RECEIVED` 未收量（含未锁仓）；可选单仓时仅计锁定到该仓的 PO；`suggestedQuantity = reorderPoint - projectedAvailable`；Web 可勾选生成 DRAFT PO。
- 销售批准确认按仓预留（切片上 `reserved_quantity` FIFO）；可用 = 在手 − 预留；出货先释放预留再出库（可指定库位+批次，否则 FIFO）；出货按物料 `unitCost`（PO 收货含可选运费/杂费分摊、工单完工与委外收回加权平均）结转 `Dr 6402 / Cr 1405`（`sales_order_ship`），冲回出货反向（`sales_order_unship`；`unitCost`≤0 则跳过）。
- 采购/销售支持按行部分收发；冲回按行减已收/已发数量并反向记账；独立退货单不改源单已收/已发数量。
- 采购收货可选本位币 `freightAmount`/`otherCostAmount`，按本次实际收货行以 `VALUE`（默认，收货数量×PO 单价权重）或 `QUANTITY`（收货数量权重）分摊；分摊额只并入对应物料的移动平均 `unitCost`，不改 PO 单价/金额或 AP 金额；PO 行持久化 `receiveCostLayers`（数量+含运费成本额），`unreceive` 按 LIFO 消费层并代数回滚 `unitCost`（旧收货无层时仅按 PO 单价回退，运费份额丢失）；不另建落地成本台账。
- 销售报价可转为 DRAFT SO；采购询价可转为 DRAFT PO；DRAFT SO 可按仓 ATP 缺料生成关联 DRAFT PO（一 SO 多 PO，收货后再确认）；销售发票按未开票的已出货金额分批开票（同一 SO 同时至多一张 DRAFT/PENDING），采购账单按未开票已收量分批开（同一 PO 同时至多一张 DRAFT/PENDING；付款可选银行账户，缺省贷 1001）；贷项/借项一退货至多一张未取消单据；已签发可 `apply` 到同伙伴同币种开放 SI/PI（部分核销，抬双方 `paidAmount`；同汇率不过账，不同汇率差额过 `6603`；可撤销并反冲 GL）；收付款与退款冲账均不动库存、不改写原发票总额。
- 读多写少的参考列表使用进程内 TTL 缓存（按页键、写操作按租户前缀失效）；认证、用户、角色列表先切页再投影装关系，`/auth/me` 直接返回 JWT 声明；热列表统一 `{ data, meta }` 分页（默认 20、上限 100；管理台表翻页、下拉常双载 20/100）。Web 端 GET 短缓存去重，面板翻页只请求当前页。Neon 使用 `-pooler` 主机并在启动时预热连接。
- 权限变更后需 refresh / 重新登录才会反映到 JWT（本阶段无即时重签）。
- 制造：活动 BOM 同一成品至多一份（激活时锁成品行）；BOM 可多层（写时环检）；`explosionMode`=`LEAF`（默认：工单/MRP 压平到无活动 BOM 的叶子）或 `STOP_AT_MAKE`（停在有活动 BOM 的中间件，通常先子工单完工入库再由父工单领料）；工作中心（含标准时薪与日产能分钟）+ 工艺路线（同成品至多一份活动路线；创建/改 DRAFT 工单时快照工序与时薪，报工 `DONE` 时可填实作分钟/员工，按实作分钟×WC 时薪资本化 `Dr 1403 / Cr 2211`（`work_order_labor`；有员工则进当月薪资生产工时 1.0×）；有工序时须全部 `DONE` 才可成品完工；`GET /capacity/load` 汇总 firm WO PENDING 工序计划分钟 vs 日产能×horizon；`POST /capacity/schedule` 支持 `mode=FORWARD|BACKWARD` + `allowSplit` + `objective`/`optimizeBest` 写入 `scheduledDate`/`scheduled_segments`（倒排锚点 WO `dueDate`；同 WO 按 sequence 先后；工单顺序可按交期/最小换型或三目标择优），`GET /capacity/calendar` 按日 `minutesOnDay` 展示；排程按 WC 换型矩阵（FG→FG/`*`，回退 `changeoverMinutes`）在相邻异 WO 间占用换型分钟；`GET /work-orders/:id/kit-status` 按仓 free ATP（同料多行共享占用）+本行预留对照待领量；`POST .../kit-lock|kit-unlock` 仓 FIFO 预留/释放（完工 COMPLETED 清残余预留）；`issue.requireKit` 未齐套 400；领料先释放预留再出库）；领料 `OUTBOUND` / 完工 `INBOUND`，`referenceType=work_order`；完工/报废剩余=`planned−completed−scraped`；要求已领量覆盖 `required * accountedAfter/planned`；报废 `POST .../scrap` 不入库、按比例 `Dr 6401/Cr 1403`（`work_order_scrap`）并记 `scrapedQuantity`；领料按最近已确认 PO（`SUBMITTED`/`PARTIALLY_RECEIVED`/`RECEIVED`）单价资本化 `Dr 1403 / Cr 6401`（`sourceType=work_order_issue`；无正价则该量材料 WIP 为 0）；完工按在制余额比例结转 `Dr 1405 / Cr 1403`（`work_order_complete`；倒冲先领后结）并按入库量加权更新成品 `unitCost` 供出货 COGS；MRP 手工按成品数量展开，或按仓汇总开放 WO 剩余领料 + 开放 SO 未发（有 BOM 则展开；两源同时开时先扣钉扎 WO 覆盖其销售行，再以未钉扎同仓同成品 WO 未完工量 `planned−completed` 覆盖剩余 SO 再展开，避免组件双算）；LEAF 展开时中间件先扣仓可用+在途 PO+开放 WO 未完工 FG 再下压叶子；STOP_AT_MAKE 停靠行仍在最终净算扣可用/PO；再按仓可用+在途 PO（含 DRAFT/PENDING_APPROVAL/SUBMITTED/PARTIALLY_RECEIVED；仅本仓，不含未锁仓）净算并可建 DRAFT PO（写入规划仓；有活动 BOM 的行跳过外购）；工单可钉扎销售行（`salesOrderId`+`salesOrderLineId`）；无领料/无完工时可取消 DRAFT/RELEASED（含待审经取消审批回 DRAFT）；**委外加工 lite**：`subcontract_orders` 按 BOM LEAF 展开组件；submit→approve→`RELEASED` 时建关联 DRAFT PO（成品×加工单价，`purchase_orders.subcontract_order_id`）；发料 OUTBOUND + `Dr 1403/Cr 6401`（`subcontract_issue`）；收回 INBOUND + 加工费入 WIP（`subcontract_fee`）再结转 FG（`subcontract_complete`）并加权 `unitCost`；收回可选 `backflush` 按比例自动补发组件缺口；关联 PO 仅推进已收量供开票，普通 `receive` 禁止（避免二次入库）。
- 财务加深：会计期间按月 `OPEN|CLOSED`（关账拦该月 `entryDate` 过账，可重开；关账不出损益凭证）；手录/自动凭证均有 `entryDate`，余额按 `entryDate ≤ asOf`；已过账可冲销（借贷对调新 POSTED，不可二次冲销）；独立月结将 REVENUE/EXPENSE 结转 `3103` 本年利润（`month_end_pl_close`）；年结可补结损益后将 `3103` 转入 `3104` 未分配利润（`year_end_pl_close`/`year_end_to_retained`，幂等；月结不自动软关账）；现金流 `method=direct|indirect`（直接法按 1001 对方科目粗分，优先 `cash_flow_account_mappings`；间接法=期间净利润（跳过月/年结凭证）+主档 WC 角色科目 Δ 借贷余额统一 −Δ，投资/筹资仍取非经营现金对方科目；`GET/POST/PUT/DELETE /gl/cash-flow-mappings`）；单据外币 lite（`tenants.base_currency` 默认 CNY；`PUT /tenants/current` 可改；外币 AR/AP 单据存在时禁止改；发票金额为单据币，过账×汇率入本位）；月末汇兑重估（未结外币 AR/AP 与外币现金科目按收盘汇率调整↔6603，`sourceType=fx_revaluation`）；外币现金科目可标币种，分录记外币借贷+汇率并折本位；银行账户挂 GL 科目并可带币种；对账单支持多格式 CSV/TSV 追加导入（`format=auto|signed|debit_credit`；中英表头别名；有符号金额或借贷分列；财务台可选文件/粘贴）；勾对可双向部分金额（银行拆余量 + 凭证分录可跨多笔流水消耗），并可按两阶段建议（先全局唯一精确匹配，再用剩余候选做可选 feeTolerance 绝对容差 UNDER/OVER，精确候选并列时回退为不建议）+日期窗口后一键确认；全部勾对后完成对账；`RECONCILED` 可 `reopen`→DRAFT 再 `unmatch`/重勾。

## 请求链路

1. Middleware：`Accept-Language` → `@silky/i18n` `resolveLocale`（默认 `zh-CN`）
2. Guard：JWT → 用户、角色、租户
3. Pipe：DTO 校验（`class-validator` / 边界 Zod）
4. Command 或 Query（CQRS）
5. 领域服务 + TypeORM repository
6. 映射为 `@silky/contracts` 响应形状；异常过滤器按 locale 翻译 `ErrorCode` / 已知 message key

## 国际化（中英）

- 共享词条包 `@silky/i18n`（`zh-CN` / `en`）；前后端共用 `t()` / key。
- API：请求头 `Accept-Language`；无法识别时默认中文。
- Web：`localStorage` `silky.locale` + 壳层/登录切换；请求带同语言头。
- 领域业务文案按模块分批迁 key（本阶段已落地壳层/登录/通用错误）。

## 数据库模式

| 模式       | 场景                         | 驱动                    |
| ---------- | ---------------------------- | ----------------------- |
| `sqlite`   | 默认本地 `pnpm dev:api` 快启 | `sql.js`（WASM SQLite） |
| `postgres` | Neon / 预发 / 生产           | `pg` + SSL              |

通过 `DB_TYPE=sqlite|postgres` 切换。连接密钥只放在 `.env`（永不提交）。

## 配置与密钥

- 经 `@silky/config` 加载并做环境校验。
- `.env.example` 仅文档化键名与占位符。
- 真实 Neon URL / 密码留在本地 `.env` / CI Secret。
- 曾贴进聊天或工单的凭据必须轮换。

## Phase 1 非目标

- Electron / 桌面计时类应用
- 完整 Gauzy 功能对等
- MikroORM 双 ORM 层
- 每租户独立 schema 或独立库
- 制造加深：有限产能排程（负荷 lite + FORWARD/BACKWARD + 跨日拆分 APS lite + 报工实作分钟/员工 → 薪资 production 工时 1.0× — 已落地）；齐套/换型 lite 已落地（`GET /work-orders/:id/kit-status` + `issue.requireKit`；WC `changeoverMinutes` 排程相邻异 WO 占用）；换型矩阵 lite 已落地（`work_center_changeover_rules` FG→FG/`*`；优先于 WC 默认）；齐套锁库 lite 已落地（`POST .../kit-lock|kit-unlock`；行 `reservedQuantity` + 仓 FIFO 预留；领料/取消/COMPLETED 释放；kit-status 同料共享 free ATP）；全局 APS 启发式 lite 已落地（`objective=SEQUENCE|DUE_DATE|MIN_CHANGEOVER` + `optimizeBest` 三目标择优评分；MIN_CHANGEOVER 仅用首道 PENDING WC；仍非 MIP/求解器）
- 财务加深：（单据外币 1A + 未结 AR/AP 月末汇兑重估 1B 已落地：`GET /gl/fx-exposure` / `POST /gl/fx-revaluation`→1122/2202↔6603；外币现金科目双币分录/余额与现金汇兑重估已落地；间接法现金流与自定义现金流分类主档已落地；银行对账单多格式 CSV/TSV 导入已落地；本年利润 3103 / 未分配利润 3104 拆分已落地；对账冲销已落地；凭证/发票/贷项/借项多级审批已落地）
- 人事加深：多级审批人矩阵（按日轮班 lite 已落地：`shift_roster_entries` + 对照优先排班；厂商打卡协议 lite 已落地：`punch_devices` + `POST /attendance/punches/device-ingest` GENERIC/ATTLOG/HIK_JSON；班次规则 lite 已落地：`work_shifts`（含 `payrollDeductAnomalies`、生效期规则历史）+ `employee.defaultShiftId` + `hr_holidays` 节假日 + 半天假 `daySession` AM/PM + `GET /attendance/shift-report`→薪资异常扣款（新班次默认关）；部分出款/银行账户 + 计件/提成 + 假期 FULL/MONTHLY 计提与年终结转 + 社保公积金费率/实发 + 薪资科目映射 UI 已落地）
- 审批加深：会签 ALL / 或签 ANY + 按用户审批矩阵 + 财务凭证/发票/贷项/借项审批均已落地
