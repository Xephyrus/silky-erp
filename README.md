# Silky ERP

[![CI](https://github.com/Xephyrus/silky-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/Xephyrus/silky-erp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)

> 中文（默认） · [English](./README_EN.md)

借鉴 [Ever Gauzy](https://github.com/ever-co/ever-gauzy) 架构思路的**全新**多租户 ERP 单体仓库（非 fork，不拷贝其源码）。

Phase 1 模块：**组织 / RBAC**、**审批**（交易单据/请假/加班/手录凭证/销采发票/贷项/借项多步审批，可选金额阈值/角色/指定用户矩阵，或签 ANY·会签 ALL）、**人事雏形**（员工月薪/计件/提成/社保公积金 + 班次主档/默认班次/按日排班 + 对照报表（`BUSINESS_TIMEZONE` 窗、跨夜归集）+ 打卡导入/设备推送 GENERIC·ATTLOG·HIK_JSON（ATTLOG 无时区按业务时区墙钟）+ 手工考勤 + 请假/加班统一审批 + 自然年假期额度 FULL/MONTHLY 计提与年终结转 + 简易月薪核算含实发与部分出款）、**库存**（主数据软删后同 sku/code 可重建；物料 `inspectionRequired` 质检 lite：入库挂预留→按数量分批 pass/fail（可让步接收，剩余继续待检）；`serialTracked` 序列号 lite：收货/WO·委外入库/盘点盘盈登记→出货/盘点盘亏/质检 fail 消耗；采退 void；销退恢复；调拨迁仓）、**制造雏形**（多层 BOM LEAF/STOP_AT_MAKE + 工作中心/工艺路线工序快照报工拦完工 + 产能 APS FORWARD/BACKWARD + `objective`/`optimizeBest` + 换型矩阵 + 齐套 kit-status/kit-lock + 工单领料/倒冲/完工/报废 + 委外加工 lite（发料→WIP、收回成品+加工费、关联 DRAFT PO 仅 AP）+ WIP 总账 1403/1405 + FG unitCost/出货 COGS + 工单钉扎销售行 + 手工/需求驱动 MRP→DRAFT PO/DRAFT 工单）、**采购**、**销售**、**简易应收/应付**（开票/贷项/借项在采销面板；提交审批后签发；财务台账龄）与 **总账/税务雏形**（COA + 手录凭证提交审批过账 + 税率 + 期间软关账/月结年结），首页为**运营看板**。

## 技术栈与版本

| 层       | 技术                                | 版本               |
| -------- | ----------------------------------- | ------------------ |
| 运行时   | Node.js                             | 24.x               |
| 包管理   | pnpm workspace                      | 12.23.0            |
| API      | NestJS                              | 11.x               |
| ORM      | TypeORM                             | 0.3.31             |
| 数据库   | PostgreSQL / SQLite（sql.js）       | 18 / 1.17.x        |
| Web      | Next.js                             | 15.x               |
| UI       | React + Tailwind CSS                | 19.x / 4.x         |
| 语言     | TypeScript                          | 5.8.x              |
| 校验     | class-validator / class-transformer | 0.14.x / 0.5.x     |
| 认证     | Passport + JWT                      | 0.7.x / 4.x        |
| 国际化   | `@silky/i18n`（zh-CN / en-US）      | workspace          |
| 反向代理 | nginx                               | 1.30.9-alpine-slim |

## 文档

| 中文（默认）                                                | English                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------- |
| [视觉契约 DESIGN.md](./DESIGN.md)                           | same file（中英对照章节）                                 |
| [架构](docs/ARCHITECTURE.md)                                | [ARCHITECTURE_EN.md](docs/ARCHITECTURE_EN.md)             |
| [业务流程（Mermaid）](docs/BUSINESS_FLOWS.md)               | [BUSINESS_FLOWS_EN.md](docs/BUSINESS_FLOWS_EN.md)         |
| [编码规范](docs/CODING_STANDARDS.md)                        | [CODING_STANDARDS_EN.md](docs/CODING_STANDARDS_EN.md)     |
| [命名约定](docs/NAMING_CONVENTIONS.md)                      | [NAMING_CONVENTIONS_EN.md](docs/NAMING_CONVENTIONS_EN.md) |
| [UI 指南](docs/UI_GUIDELINES.md)                            | [UI_GUIDELINES_EN.md](docs/UI_GUIDELINES_EN.md)           |
| [密钥与环境](docs/SECRETS.md)                               | [SECRETS_EN.md](docs/SECRETS_EN.md)                       |
| [开发笔记](docs/DEV_NOTES.md)                               | [DEV_NOTES_EN.md](docs/DEV_NOTES_EN.md)                   |
| [Docker 部署](docs/DEPLOYMENT.md)                           | [DEPLOYMENT_EN.md](docs/DEPLOYMENT_EN.md)                 |
| [阿里云轻量 2C2G / IP 验证](docs/DEPLOYMENT_ALIYUN_LITE.md) | —                                                         |
| [运维笔记：Windows → Linux 轻量部署](docs/OPS_NOTES.md)     | —                                                         |

## 前置条件

- Windows 10+
- Node.js 24.x
- pnpm 9+（仓库已钉 `packageManager`）

## 安装

```bash
pnpm install
cp .env.example .env
```

默认 **`DB_TYPE=sqlite`** 便于本地快启。使用 Neon PostgreSQL 时在 `.env` 中设置：

```env
DB_TYPE=postgres
# 优先使用 Neon 的 -pooler 主机，复用连接、减少跨境握手
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DB?sslmode=require
```

切勿提交 `.env`，也不要把真实凭据贴进聊天或文档。

### 本地 PostgreSQL（可选）

除 SQLite / Neon 外，也可以直接使用本机 PostgreSQL：

```env
DB_TYPE=postgres
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/silky_erp
DB_SSL=false
```

先创建数据库（例如 `CREATE DATABASE silky_erp;`）。非生产环境由 TypeORM `synchronize` 自动建表并写入种子；生产环境先执行 `pnpm migration:run`。本地 PostgreSQL 不会启用 Neon 保活，也不会输出 pooler 警告。

## 开发

```bash
# API  http://localhost:3333/api/v1  （必须用 SWC，TypeORM 装饰器需要）
pnpm dev:api

# Web  http://localhost:3000/login → 库存 / 制造 / 采购 / 销售 / 财务 / 人事 / 审批 / 组织权限
pnpm dev:web
```

健康检查：`GET http://localhost:3333/api/v1/health`；登录前会轮询
`GET http://localhost:3333/api/v1/health/ready`，确认数据库可用后再提交凭据。

```bash
pnpm typecheck          # 全仓类型检查
pnpm test               # API 关键纯函数单测（Vitest）
pnpm smoke:business     # 业务冒烟（需 API 已在 127.0.0.1:3333 运行）
pnpm migration:run      # 应用 Postgres 迁移；Docker 启动时会自动执行
```

本地 SQLite 开发使用 TypeORM synchronize；Postgres 环境需先配置 `DB_TYPE=postgres` 和 `DATABASE_URL`，再运行迁移。

### 管理端界面

- 后台采用固定视口布局：侧边导航独立滚动，主内容区内部滚动，避免长页面带动侧栏移动。
- **响应式壳层（Tailwind 默认断点）**：`≥ lg`（1024）固定 240px 侧栏；`< lg` 改为 `@silky/ui` Sheet 抽屉 + 顶栏汉堡（桌面/移动共用 `ConsoleNavPanel`，权限过滤一致）。`md`（768）控制内容密度（padding、页头堆叠、顶栏隐藏邮箱）；宽表继续横向滚动，不做独立 H5 / 列表卡片双 UI。约定见 [docs/UI_GUIDELINES.md](docs/UI_GUIDELINES.md)。
- 库存、制造、采购、销售、财务和人事按业务拆分为 App Router 子路由（例如 `/inventory/masters`、`/finance/aging`）；模块入口会跳转至当前用户有权访问的首个页面。侧栏按权限过滤，深链由路由门禁校验；概览、组织权限和审批仍为单页。
- 大型业务 section 以“数据壳 + 领域 panel”拆分（如销售开票/贷项、库存主档/水位、采购订单/账单、制造 BOM/MRP/工单/委外、财务账龄/凭证/银行/预收预付）；前端 API 客户端拆到 `apps/web/src/lib/api/` 的 `client` + 按域模块，共享 GET 短缓存与 401 refresh 逻辑。
- 首页运营看板展示近六个月采销趋势、待审批统计、近期订单、业务待办，以及采购/销售/库存/财务摘要；摘要卡片和快捷入口会按用户权限显示。
- 登录页与后台共用浅色 / 深色主题切换，偏好保存在浏览器 `localStorage`；支持的浏览器使用点击位置圆形扩散切换主题。
- 滚动条样式随主题变化；主题语义变量统一维护于 `packages/ui/src/styles/globals.css`。
- 首屏加载使用稳定占位和骨架，避免多个接口分批返回时页面整体反复跳动。

### 性能与请求去重

- Neon 使用 `-pooler` 主机；node-postgres 配置连接超时、池大小与 TCP keepalive。
- 启动时执行一次数据库预热；开发环境默认每 4 分钟 ping 一次 Neon，缓解免费计划 scale-to-zero。保活会消耗计算额度，可用 `DB_KEEPALIVE_MINUTES=0` 关闭。
- 物料 / 仓库 / 客户 / 供应商 / 价目表 / 税率 / 科目 / 角色 / 权限 / 用户 / 组织等读多写少列表使用进程内 TTL 缓存（默认 5 分钟，**按页键缓存** `p{page}:s{pageSize}`），写操作按租户前缀失效；启动时预热权限，以及角色/用户的常用页（20 与 100）与组织全量。
- `/auth/me` 直接返回 JWT 中的签名声明，不再查库；`/users`、`/roles` 先切页再投影装角色/权限，避免 100+ 权限的 TypeORM 关系 hydration。
- **读路径列表分页**：业务单据与主数据热列表统一 `{ data, meta }`（`page`/`pageSize`，默认 20、上限 100）。覆盖采购/销售/库存/制造/人事/财务（含账龄明细、凭证、对账单、科目余额等）以及用户/角色/价目表/税率/科目/银行账户/班次/打卡设备/假期政策等；Web 管理台表区翻页，下拉多双载（表 20 / 选项 100）。组织树与权限目录仍全量（构图/勾选需要）。
- Web 端 GET 请求有 2 秒去重/短缓存，写操作后立即失效；各域面板翻页只请求当前页，整页 refresh 仅用于首载与写后同步。
- 可调参数见 `.env.example`：`DB_POOL_MAX`、`DB_CONNECT_TIMEOUT_MS`、`DB_KEEPALIVE_MINUTES`、`CACHE_TTL_MS`。

## 认证（JWT）

本地默认 `SEED_DEMO=true`（非生产）时，API 启动若缺失会写入演示种子：

- 租户 slug：`demo`
- 管理员：`admin@silky.local` / `admin123456`（全权限；**勿用于生产**）
- 只读：`viewer@silky.local` / `admin123456`（写接口 403）

生产请设 `SEED_DEMO=false`，并用 `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` 一次性创建管理员；Docker 入口会先跑 `pnpm migration:run`。

```bash
# 登录
curl -s http://localhost:3333/api/v1/auth/login \
  -H "content-type: application/json" \
  -d "{\"email\":\"admin@silky.local\",\"password\":\"admin123456\",\"tenantSlug\":\"demo\"}"

# 受保护接口使用 Bearer（不要再用 x-tenant-id）
curl -s http://localhost:3333/api/v1/items -H "authorization: Bearer <token>"
```

## Phase 1 已落地能力

| 域                      | 能力                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 组织 / RBAC             | 组织树（组织/部门）、角色 CRUD 与权限覆盖、用户开通/停用/挂组织与角色；系统角色保护                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 主数据                  | 物料 / 仓库 / 供应商 / 客户：CRUD、软删、恢复、`deletedOnly`；物料分类与安全库存/再订货点；伙伴联系人地址；**活行** sku/仓码/库位码/批次码唯一（软删后可重建同码；恢复撞活行 400）；引用守卫                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 采购                    | 询价单转 DRAFT PO；多行 PO；列表检索；DRAFT 改行/删除；提交审批 → 批准后可收货 / 冲回收货 / 取消；收货可选本位币运费/杂费，按本次收货金额（默认）或数量分摊进所收物料移动平均 `unitCost`（不改 PO 单价/应付金额；不单独持久化台账；冲回收货按收货成本层 LIFO 回滚 `unitCost`（含运费份额），无层旧数据仅按 PO 单价回退）；独立采购退货单（可选关联 PO，按源 PO 行累计限制退货量并沿用源行单价，不改已收数量）；应付账单（收货后开票/付款）；借项通知（退货后冲账）；采购退货 `unreturn` 冲回已退数量并恢复库存与序列号（关联 PO 保留原入厂来源）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 销售                    | 多行 SO；列表检索；DRAFT 改行/删除；缺料采购生成关联 DRAFT PO；提交审批（选仓）→ 批准时预留 ATP / 出货 / 冲回出货 / 取消；报价单转 DRAFT SO；独立销售退货单（可选关联 SO，按源 SO 行累计限制退货量并沿用源行单价，不改已发数量；支持 `unreceive` 冲回收货并恢复库存/序列号）；应收发票（出货后开票/收款）；贷项通知（退货后退款）；价目表（客户绑定 / 默认取价）+ 客户信用额度（批准 SO 时事务内校验开放 AR 与未开票订单敞口）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 库存                    | 库位（建仓 DEFAULT）+ 批次主档（物料+码，入库 ensure；`CLOSED`/`QUARANTINE`/`EXPIRED` 及已过 expiryDate 的批次不可出入库/预留；可用批次按 FEFO（先到期先出）再 FIFO 排序）；水位按物料+仓+库位+批次（在手/预留/可用）；物料可选 `inspectionRequired` → **质检 lite**（PO 收货/WO 完工/委外收回后 PENDING 预留 ATP；可按数量分批 pass 放行 / fail 报废，剩余继续待检；让步接收单独计数；全部判定后 PASSED/FAILED/PARTIALLY_PASSED；序列号逐码判定并保留原挂码）；可选 `serialTracked` → **序列号 lite**（PO 收货/正调整/WO·委外成品入库/盘点盘盈登记 AVAILABLE；SO 出货/负调整/盘点盘亏/质检 fail CONSUMED；采购退货 void 删除码；关联 SO 的销售退货按该 SO 出库来源 restore AVAILABLE；调拨迁转 AVAILABLE 仓位；质检支持 `undo-pass`/`undo-fail` 按决策层冲回；盘点支持 `unpost` 回 `COUNTED`；正式调拨支持 `unreceive`→`unissue` 两步冲回，序列号按原库位/批次恢复；控制台含质检/序列号页）；补货建议（再订货点 − 可用 − 在途 PO → DRAFT PO）；盘点按切片；手工调整（**必填 reason**）；正式调拨提交审批后发出、经系统在途仓再入目标 DEFAULT；出库可指定切片否则 FEFO/FIFO；库存流水                                                                                                                                                                                                                                                                                                                                                              |
| 审批                    | 通用 `ApprovalRequest` + 按类型可配多步流（金额阈值/审批角色/指定用户；或签 ANY·会签 ALL）；挂接 PO/SO/调拨/采退/销退/工单/委外加工单/请假/加班/手录凭证/销采发票/贷项/借项；侧栏「审批」待办与流配置；末步批准激活单据；拒绝/取消回 DRAFT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 制造（雏形）            | 多层 BOM（组件可挂中间件；同成品至多一份活动 BOM；`explosionMode` 默认 LEAF 压平叶子，可选 STOP_AT_MAKE 停靠中间件库存）；工作中心（日产能 + `changeoverMinutes` + FG→FG/`*` 换型矩阵）+ 工艺路线（成品活动路线工序快照到工单，可报工；有工序时须全部 DONE 才可成品完工；产能负荷+FORWARD/BACKWARD 跨日拆分 APS lite + `objective`/`optimizeBest`；BACKWARD 换型按时间序早→晚查矩阵；已软删 WC 工序不占产能）；工单 `DRAFT→PENDING_APPROVAL→RELEASED→IN_PROGRESS→COMPLETED`（可选 `dueDate`/钉扎销售行；`kit-status` 同料共享 free ATP + `kit-lock`/`kit-unlock` + `issue.requireKit`；COMPLETED 清残余预留；完工/报废可 `backflush`；领料/完工 WIP `1403`/`1405`；报废 `Dr 6401/Cr 1403`（`scrapedQuantity`，无 FG 入库））；**委外加工 lite**（`subcontract_orders`：审批 RELEASED 建关联 DRAFT PO；发料 OUTBOUND→WIP；收回 FG+加工费资本化；关联 PO 禁普通收货、可开应付票）；MRP（手工或按仓开放 WO/SO；LEAF 中间件分层净算→DRAFT PO / 自制件→DRAFT 工单）；制造相关操作按 BOM、资源、工艺路线、MRP、工单、委外拆分为子路由                                                                                                                                               |
| 财务（简易 + 总账加深） | 销售发票 / 采购账单 / 贷项 / 借项：`DRAFT→PENDING_APPROVAL→ISSUED→PARTIALLY_PAID→PAID`（submit→批准签发）；客户/供应商账期净 N 天→签发写入 `dueDate`；账龄按到期日逾期天（控制台可按历史截止日查询；发票创建/草稿可填到期日覆盖）；客户预收/供应商预付订金（2203/1123，创建即过账，可核销到已开立 SI/PI）；销售发票可按未开票的已出货金额分批开票（同一 SO 同时至多一张 DRAFT/PENDING；收款可选银行，缺省借 1001），采购账单按未开票已收量分批开（同一 PO 同时至多一张 DRAFT/PENDING；付款可选银行，缺省贷 1001）；贷项/借项一退货至多一张未取消单据（贷项退款/借项冲账均可选银行，缺省 1001；核销到发票/账单支持历史汇率差进 6603 与撤销反冲）；收付款与退款冲账不改库存、不改写原发票；发票含税合计可绑税率拆净额/税额；批准签发/收付自动过账；手录凭证 `entryDate` + submit→批准过账 + 已过账冲销；按月会计期间软关账（拦提交/过账，可重开，不出损益凭证）；月结 REVENUE/EXPENSE→3103 本年利润、年结再转 3104 未分配利润；现金流量表直接法+间接法（科目分类主档）；单据外币 lite（本位币 + 币种/汇率，过账折本位）+ 月末汇兑重估（1122/2202 + 外币现金↔6603）+ 外币现金双币分录/余额；银行账户 + 对账单双向部分勾对（多格式 CSV/TSV 文件或粘贴；建议可按日期窗口筛选并逐条确认）；财务台 AR/AP 账龄、预收预付、税率、科目表、凭证/月结/年结/现金流/余额、期间与银行 |
| 人事（雏形）            | 员工主档：挂组织、可选关联登录用户、`baseSalary`/`pieceRate`/`commissionRate`/`contributionBase`+社保公积金费率、可选 `defaultShiftId`、`ACTIVE/INACTIVE`（停用自动补离职日）、软删/恢复；班次主档（新建默认不扣异常；惩罚规则按生效日保留历史版本）+ 节假日主档（`hr_holidays`）+ **按日排班**（排班优先；显式休息；删班次拦默认/排班引用）+ 对照报表（`BUSINESS_TIMEZONE` 班次窗；跨夜按窗归集打卡→迟到/早退/缺卡；`payrollDeductAnomalies` 开启（新建默认关，启用需确认）时按分钟扣应发；全额请假日与已登记节假日不计；半天假 `daySession=AM|PM` 的 AM 迟到/PM 早退最多豁免半天应勤分钟（超出仍计）、缺卡按半班（`FULL` 等比半日仍只折缺卡）；对照按在职日期与业务已完成日裁剪，并按 workDate 解析规则历史版本）；考勤日记录手工录入；打卡导入 + 设备主档/token 推送（GENERIC/ATTLOG/HIK_JSON；**ATTLOG 无时区=业务时区墙钟**；写库失败入 errors 不伪装 skipped）；自然年假期额度；请假/加班统一审批；按月薪资（含计件/提成/SI-HF 实发与部分出款；出款支持 LIFO 冲回，`unpost` 反冲应计后可重新过账并生成新应计凭证）；人事相关操作按员工、考勤、班次、请假和薪资拆分为子路由                                                                                                                                                                                                                                                                                                                                                                                                                                        |

订单 / 库存主路径：

- 采购：询价 `POST /purchase-rfqs` → send/accept → convert（DRAFT PO）；或直接创建 PO（DRAFT）→ `POST .../submit` → `POST /approval-requests/:id/approve` → `POST .../receive`（可选 `.../unreceive` 冲回）；退货 submit→approve→`.../return`（可 `.../unreturn` 冲回）；账单 `POST /purchase-invoices` → submit → approve → payments；借项 `POST /purchase-debit-notes` → submit → approve → payments
- 销售：创建（DRAFT）→（缺料时 `POST .../purchase-orders` 生成关联 PO 并收货）→ `POST .../submit` `{ warehouseId }` → approve（预留）→ `POST .../ship`（可选 `.../unship` 冲回）；退货 submit→approve→`.../receive`（可 `.../unreceive` 冲回）；发票 `POST /sales-invoices` → submit → approve → payments；贷项 `POST /sales-credit-notes` → submit → approve → payments
- 制造：工作中心 `POST /work-centers`（可选换型规则）；工艺路线 `POST /routings`；BOM `POST /boms` → 工单 `POST /work-orders`（可钉扎 SO 行）→ `POST .../submit` → approve →（可选 `POST .../kit-lock`、产能 `POST /capacity/schedule`）→（可选工序报工）→ `POST .../issue`（可 `requireKit`）→（可选 `POST .../unissue` 退已领，序列号 restore）→ `POST .../complete`（可选 `backflush`）或 `POST .../scrap`（可选 `backflush`；WIP→费用，无 FG 入库；可选 `.../cancel`）；委外 `POST /subcontract-orders` → submit → approve（关联 DRAFT PO）→ `issue` →（可选 `unissue`）→ `receive`（可选 `backflush`；关联 PO 禁普通收货，可开应付票）；MRP `POST /mrp/net-requirements` 或 `POST /mrp/demand-net-requirements` → `POST /mrp/purchase-orders`（外购）/ `POST /mrp/work-orders`（自制）
- 制造序列号与回冲约束：`serialTracked` 组件在工单/委外 `issue` 必须提交等量 `serialNumbers`；库存按所选序列号实际所在库位/批次精确扣减；`unissue` / 取消时恢复同一库存切片与序列号；发布前无序列号出库记录的旧工单仍可取消。`backflush` / `requireKit` 等布尔输入严格按布尔值或字符串 `"true"` / `"false"` 解析，其他值返回 400（`backflush: "false"` 不会触发回冲）；序列号组件拒绝倒冲。已发料未收回的委外单可 `unissue` 或取消：退料、恢复序列号、冲回 WIP（取消时并取消关联 DRAFT PO）。
- 退料与 WIP 成本快照：工单/委外 `unissue` 按每次发料记录的成本层（`issuedWipLayers`，含明确的零成本层）后进先出冲减材料 WIP；零成本发料后采购价变化不会凭空冲减 WIP，不同采购价的发料批次分别对应退料；仅无快照的旧数据对未覆盖数量回退当前 firm PO 价。工单 `kitLocked` 记录齐套锁定意图，退料后按回冲切片重新预留。相关生产字段由迁移 `1734320000000-ManufacturingIssueWipSnapshots` 创建。工单完工/报废与委外收回也按事件保存成本层（`completedCostLayers`/`scrapedCostLayers`，迁移 `1734520000000-ManufacturingCostEventLayers`）；`uncomplete`/`unscrap`/`unreceive` 按 LIFO 逐层冲回，零成本事件也可冲回，历史无层或超出覆盖数量拒绝。
- 审批：`GET /approval-requests` → `POST .../approve|reject|cancel`；`GET/PUT /approval-flows/:documentType`
- 财务：期间 `POST /accounting-periods/ensure-year` → `close`/`reopen`；手录凭证 `POST /gl/journals`（含 `entryDate`）→ `submit` → approve → `reverse`；采购账单同销售发票走 submit→approve；月结 `POST /gl/month-end-close`；年结 `POST /gl/year-end-close`；汇兑重估 `GET /gl/fx-exposure` → `POST /gl/fx-revaluation`；现金流 `GET /gl/cash-flow?method=direct|indirect` + 分类主档 `GET/POST/PUT/DELETE /gl/cash-flow-mappings`；银行 `POST /bank-accounts` → `POST /bank-statements` → `import`（多格式 CSV/TSV，`format=auto|signed|debit_credit`）→ `match`（可选双向部分 `amount`）→ `complete`
- 人事：班次 `POST /work-shifts` → 员工挂 `defaultShiftId` →（可选 `PUT /shift-roster`）→ 打卡导入或 `POST /punch-devices` + `device-ingest` → `GET /attendance/shift-report`；员工（`baseSalary`/`pieceRate`/`commissionRate`）→ 假期政策/余额 → 请假/加班 `submit` → `/approval-requests/:id/approve` → WO 工序报工挂 `employeeId` → `POST /payroll-runs` → `recalculate`/`post` → `payout` →（可选 `payouts/:seq/reverse` LIFO 冲回）→（可选 `unpost`；可再次 `post` 生成新应计）
- `POST /api/v1/stock-adjustments`（有符号数量 + 必填 `reason`；序列号跟踪料须等量码）
- `GET/POST /api/v1/stocktakes`（盘点；序列号行按 |差异| 填码；过账差异 ADJUSTMENT；`.../unpost` 冲回至 COUNTED）
- `GET /api/v1/quality-inspections`、`POST .../pass|fail|undo-pass|undo-fail`（质检 lite；可部分数量判定、让步接收；fail 报废并可按本次判定消耗挂码；undo 按决策层 LIFO 冲回）
- `GET /api/v1/serial-numbers`（序列号台账只读列表）
- `GET/POST /api/v1/stock-transfer-orders`（正式调拨单；submit→approve 发出 / receive / unreceive / unissue / cancel；跟踪料行落码迁仓，冲回时按原库位/批次恢复）
- `POST /api/v1/stock-transfers`（即时调拨封装）
- `GET /api/v1/stock-reorder-suggestions`（补货建议；可选 `warehouseId`）
- `GET /api/v1/stock-levels?itemId&warehouseId`、`GET /api/v1/stock-movements?...`

更多接口、域服务拆分与踩坑见 [docs/DEV_NOTES.md](docs/DEV_NOTES.md)（按章拆在 `docs/dev-notes/`）。

## 仓库结构

```text
apps/api          NestJS API（域模块：门面 + 子服务；Vitest 单测）
apps/web          Next.js 管理端（控制台：库存/制造/采购/销售/财务/人事/审批/组织）
packages/common   枚举、错误码、常量
packages/contracts 共享 DTO / API 类型
packages/config   环境变量加载（zod）
packages/database TypeORM 实体 + 双库 DataSource
packages/ui       设计 token 与基础组件
```

Web 管理端路由位于 `apps/web/src/app/(console)/`：库存、制造、采购、销售、财务和人事各自包含模块入口及业务子路由，页面通过 `apps/web/src/features/<domain>/` 复用业务组件。侧栏和深链门禁依据会话权限过滤/校验；通用页面组件位于 `apps/web/src/components`，基础控件与主题 token 位于 `packages/ui`。

## Docker

```bash
cp .env.docker.example .env.docker   # 本地填密钥 — 勿提交
docker compose --env-file .env.docker up --build
# http://localhost:8080  → nginx → web + /api/*
```

反向代理钉扎 **`nginx:1.30.9-alpine-slim`**。详见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

CI：`.github/workflows/ci.yml`（typecheck、test、npmjs audit、web build、镜像构建 + nginx 版本断言）。

### 部署形态与运维

- **自托管 Docker**：`api` + `web` + `nginx`，API 与 Web 只走 nginx 的 80 端口，不直接暴露 3333/3000。
- **阿里云轻量 2C2G**：本机/CI 打包 `*:lite` 镜像后上传；`scripts/aliyun-lite-upload.ps1` 支持上传脚本、Compose、env 与镜像，也支持 `-SkipImageUpload -SkipLoadImages` 只更新文本配置。详见 [阿里云轻量部署](docs/DEPLOYMENT_ALIYUN_LITE.md)。
- **Netlify 前端 + 阿里云后端**：`netlify.toml` 将同源 `/api/*` 代理到阿里云 nginx 80 端口；浏览器只访问 HTTPS 站点与同源 `/api/v1`，无需开放 3333/3000 或重打后端镜像。登录前 `/health/ready` 最多尝试 3 次，不会无限轮询。
- **通用运维/排障经验**：见 [OPS_NOTES.md](docs/OPS_NOTES.md)（Windows→Linux 换行与路径、Compose `$` 插值、容器健康、种子/Bootstrap、Netlify 代理等）。

## 许可证

本项目采用 [MIT License](./LICENSE) 开源，Copyright (c) 2026 Silky ERP contributors。

你可以自由使用、修改、分发和商用本项目，但需在副本或实质性部分中保留版权声明与许可声明。软件按“原样”提供，不附带任何明示或暗示担保。

## 安全提示

- 密钥仅放在 `.env` / `.env.docker` / CI Secret
- 曾暴露过的凭据立即轮换
- 租户上下文来自 JWT，禁止裸信 `x-tenant-id`
- 禁止使用浮动 nginx tag（`latest` / `alpine` / `stable`）
