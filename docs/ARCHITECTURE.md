# Silky ERP 架构

> 中文（默认） · [English](./ARCHITECTURE_EN.md)

借鉴 [Ever Gauzy](https://github.com/ever-co/ever-gauzy) 的模式（多租户、CQRS、模块化 API），以**全新代码**实现。**不要**拷贝 Gauzy 源码；Silky 原创代码不适用 AGPL。

## 目标

- Phase 1：组织 / RBAC、库存、采购、销售的多租户 ERP
- 本地 SQLite 快启；团队 / 预发 / 生产共用 Neon PostgreSQL
- 合约、领域、API、UI 严格分层

## 技术栈

| 层 | 选型 |
| --- | --- |
| Monorepo | pnpm workspaces + Nx |
| 运行时 | Node.js 24.x |
| API | NestJS + CQRS（预留） |
| ORM | TypeORM |
| 数据库 | Neon PostgreSQL（主）+ sql.js/SQLite（本地快启，无原生编译） |
| API 开发运行 | Node + `@swc-node/register`（Nest/TypeORM legacy 装饰器） |
| Web | Next.js（App Router）+ React + TypeScript |
| UI | Tailwind + shadcn 风格原语，封装在 `@silky/ui` |
| 认证 | JWT + refresh；角色 / 权限守卫 |
| 租户 | 共享 schema + 租户行上的 `tenantId` |

## 仓库布局

```text
silky-erp/
├── apps/
│   ├── api/                 # NestJS HTTP API
│   └── web/                 # Next.js 管理端
├── packages/
│   ├── contracts/           # 共享 DTO / API 类型 (@silky/contracts)
│   ├── common/              # 枚举、错误、纯工具 (@silky/common)
│   ├── config/              # 环境 schema 与加载 (@silky/config)
│   ├── database/            # 实体、迁移、DataSource (@silky/database)
│   └── ui/                  # 共享 React 组件 / token (@silky/ui)
├── docs/                    # 架构与规范（中文默认，*_EN.md 英文）
├── .cursor/rules/           # Agent 强制规则
├── .env.example             # 仅公开占位模板
└── AGENTS.md
```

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

| 模块 | 职责 |
| --- | --- |
| `identity` | 用户、凭证、JWT 签发 / refresh |
| `organization` | 租户、组织 + 部门（同树 `type`: `ORGANIZATION` \| `DEPARTMENT`） |
| `rbac` | 角色 CRUD、权限目录与覆盖、用户角色绑定（系统角色保护） |
| `inventory` | 物料/仓库/库位/批次主数据（软删+恢复；建仓自动 DEFAULT 库位）、水位按物料+仓+库位+批次切片（在手/预留/可用）、补货建议（再订货点 − 开放 PO）、盘点、手工调整（必填 reason）、调拨单（DRAFT→发出→接收）与即时调拨封装、流水账 |
| `purchase` | 供应商（软删+恢复）、采购询价（转 DRAFT PO）、采购单检索（可按 `salesOrderId`）、提交/收货/冲回收货/取消、采购退货 |
| `sales` | 客户（软删+恢复）、价目表、销售单检索、DRAFT 缺料生成关联 PO、确认（ATP 预留 + 信用额度）/出货/冲回出货/取消、报价、销售退货 |
| `finance` | 简易应收/应付：销售发票与收款、采购账单与付款；退货贷项/借项与退款冲账；AR/AP 账龄汇总（按签发日；贷/借项 open 为负计入净额）；Phase-lite 总账/税务雏形（COA + 复式凭证 + 税率主档；发票含税拆净额/税额；签发/收付自动过账；财务台科目/凭证/余额；开票仍在采销面板） |
| `hr` | Phase-lite 人事：员工主档（挂组织、可选关联用户、软删/恢复）+ 手工考勤日记录（按人按日唯一；出勤/缺勤/半天/远程）；不做请假、打卡机、薪资 |
| `dashboard` | 运营看板汇总：开放采销计数、补货建议数、AR/AP 未结合计（只读） |

四大交易域采用 **门面 + 子服务**：Controller / 跨模块 DI 只注入 `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService`；业务落在同模块子服务（如 `StockEngineService`、`SalesOrderService`、`ArDocumentService`、`PurchaseOrderService`）。`hr` / `gl`（挂在 finance）体量较小，保持单一服务或并列子服务即可。

后续模块按相同模式以 Nest 模块接入。

## Phase 1 领域约定（摘要）

- 主数据软删用 TypeORM `softRemove` / `recover`；`isActive` 仅表示启用，不等于删除；列表 `?deletedOnly=true` 查已删。
- 库存变动一律落 `stock_movements`；仅手工调整 / 盘点过账写 `reason` 或 `referenceType=stocktake`（收发/冲回的 `reason` 多为 `null`；调拨单可写单据 `reason`，`referenceType=stock_transfer`）。
- 水位唯一键：`tenantId + itemId + warehouseId + binId + lotCode`（`lotCode` 空串表示无批次）。非空批次有独立 Lot 主档（`(tenantId, itemId, code)`）；入库 ensure 主档；**`CLOSED` 批次不可再参与出入库 / FIFO / 预留**。入库缺省 DEFAULT 库位；出库未指定切片时按 `createdAt` FIFO 跨库位/批次扣减（跳过 CLOSED）；预留同样 FIFO 分摊到切片。
- 正式调拨单：`DRAFT→ISSUED→PARTIALLY_RECEIVED|RECEIVED`；发出时源仓 FIFO 出库并入系统在途仓 `IN_TRANSIT`（同批次），接收时从在途出库入目标仓 DEFAULT；DRAFT 不预留；在途仓不可作 SO/PO 履约仓；`POST /stock-transfers` 仍为即时封装（事务内经在途）。
- 补货建议：活跃物料设了 `reorderPoint` 且 `available + 在途 PO 未收量` 低于再订货点时列出建议；默认全仓 ATP（排除在途仓）+ `SUBMITTED`/`PARTIALLY_RECEIVED` 未收量；`suggestedQuantity = reorderPoint - projectedAvailable`；Web 可勾选生成 DRAFT PO。
- 销售确认按仓预留（切片上 `reserved_quantity` FIFO）；可用 = 在手 − 预留；出货先释放预留再出库（可指定库位+批次，否则 FIFO）。
- 采购/销售支持按行部分收发；冲回按行减已收/已发数量并反向记账；独立退货单不改源单已收/已发数量。
- 销售报价可转为 DRAFT SO；采购询价可转为 DRAFT PO；DRAFT SO 可按仓 ATP 缺料生成关联 DRAFT PO（一 SO 多 PO，收货后再确认）；销售发票按未开票的已出货金额分批开票（同一 SO 同时至多一张草稿），采购账单/贷项/借项一源单至多一张未取消单据；贷项/借项一退货至多一张未取消单据；收付款与退款冲账均不动库存、不改写原发票金额。
- 读多写少的参考列表使用进程内 TTL 缓存（写操作按租户失效）；认证、用户、角色列表使用投影查询，`/auth/me` 直接返回 JWT 声明；Web 端 GET 短缓存去重，采购/销售列表分页只请求当前页。Neon 使用 `-pooler` 主机并在启动时预热连接。
- 权限变更后需 refresh / 重新登录才会反映到 JWT（本阶段无即时重签）。

## 请求链路

1. Guard：JWT → 用户、角色、租户
2. Pipe：DTO 校验（`class-validator` / 边界 Zod）
3. Command 或 Query（CQRS）
4. 领域服务 + TypeORM repository
5. 映射为 `@silky/contracts` 响应形状

## 数据库模式

| 模式 | 场景 | 驱动 |
| --- | --- | --- |
| `sqlite` | 默认本地 `pnpm dev:api` 快启 | `sql.js`（WASM SQLite） |
| `postgres` | Neon / 预发 / 生产 | `pg` + SSL |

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
