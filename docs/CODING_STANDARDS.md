# Silky ERP 编码规范

> 中文（默认） · [English](./CODING_STANDARDS_EN.md)

## 语言与工具

- 全仓 TypeScript **`strict: true`**，禁止隐式 `any`。
- 包管理仅用 **pnpm**（钉死 `packageManager`）。不要提交 `package-lock.json` / `yarn.lock`。
- 用 Prettier 格式化：根目录 [`.prettierrc`](../.prettierrc) 为唯一规范（`singleQuote: true`、`semi: true` 等）；忽略列表见 [`.prettierignore`](../.prettierignore)。本地：`pnpm format` / `pnpm format:check`；编辑器 `.vscode/settings.json` 开启 `formatOnSave`，保存即按该配置重写。撤销格式化后再保存仍会再次格式化，属预期行为。
- 导出函数与公开类方法优先写明返回类型。
- API 包使用 NodeNext + `.js` import 说明符；`@silky/ui` 对 Next 打包使用无扩展名 import。
- API 用 SWC 启动（`pnpm dev:api`）— 不要用 plain `tsx` 跑 Nest/TypeORM（legacy 装饰器）。
- 依赖安全下限、overrides 与发版清单：见 `docs/dev-notes/04-dependency-pins.md`、`docs/dev-notes/08-release-checklist.md`（目录 [`DEV_NOTES.md`](./DEV_NOTES.md)）。

## 可维护性（门面瘦身 / 按子域拆分）

Phase 1 已把臃肿域服务与巨型页面拆开；**后续功能必须沿用同一理念**，禁止把逻辑重新堆回「万能文件」。

### 原则

1. **门面稳定、实现可拆**：域对外仍是 `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService` / `ManufacturingService` / `HrService`（及财务并列的 `GlService` / `BankReconService` / `AccountingPeriodService`）。公开方法签名与 HTTP 路径尽量不变；新能力优先落在子服务 / 子面板，再由门面转发。
2. **Controller / 跨模块只注入门面**：不要让 `sales` / `mfg` / `hr` 等直接依赖兄弟模块的内部同伴服务（如 `ArInvoiceService`、`StockEngineService`）。同模块内子服务可互相协作；HTTP 可按子域拆多个 Controller（如 `Finance*Controller`），路径仍挂在原资源下。
3. **按子域落文件，忌平铺巨文件**：单文件持续膨胀（约 >800–1000 行或职责明显交叉）时，按职责拆同伴服务，并放入子目录（例：`finance/{ar-ap,gl,bank,periods}`、`manufacturing/{wo,sco,resources}`、`hr/{employees,punch,shifts,leave,payroll}`）。根目录通常只留 `*.module`、门面、必要时一个总 Controller。不新增无意义的 barrel `index.ts`。
4. **先删死代码、再抽面板/同伴**：前端巨型 `*Console` / `*-client` 先删无用块，再按标签/流程抽 `*-panel.tsx`；后端先拆清边界（查询 vs 变更、CRUD vs 履约、账户 vs 对账），再搬文件。禁止为「好看」空转重命名。
5. **纯逻辑进 `*.util.ts` + Vitest**：税率拆分、账龄天数、FIFO 过滤、薪资公式、打卡解析等无 Nest 依赖的函数放同子域 util，写单测；行为回归靠 `pnpm test` / `pnpm smoke:business`，拆分不得改变 UX/API 契约。
6. **拆分不是功能**：重构提交与功能提交分开；中文 conventional 信息说明「为何更好维护」。改完跑 `pnpm typecheck`；涉及 util 跑对应 Vitest。

现状门面 ↔ 子服务对照见 `docs/dev-notes/02-local-run.md`「域服务拆分」；架构总述见 `docs/ARCHITECTURE.md`。

## 后端（NestJS）

- 按领域一个 Nest 模块（`organization`、`rbac`、`inventory`、`purchase`、`sales`、`identity`、`finance`、`manufacturing`、`hr` 等）。
- Controller 保持薄：校验 → 派发门面/服务 → 映射响应。
- 写走 **Command**，读走 **Query**（CQRS 预留；当前可为服务直调）。
- 鉴权 / 角色 / 租户用 Guard，不要在 Controller 里散落临时权限判断。
- DTO 放模块旁，或与 Web 共享时放 `@silky/contracts`。
- 禁止日志打印密钥、token 或完整连接串。
- 优先构造注入；除高级插件场景外避免 `ModuleRef`。
- 交易与人事/制造域遵循上文「可维护性」：门面 + 子服务 + 子目录；新增逻辑勿回填巨型单文件。

## 前端（Next.js / React）

- App Router 位于 `apps/web/src/app`。
- 默认 Server Components；仅交互岛使用 `"use client"`。
- 已登录 ERP 屏通过类型化 API 客户端拉数（客户端可用 TanStack Query）。
- 遵循仓库已有 React 写法；不要默认堆 `useMemo` / `useCallback`。
- 功能 UI 按域放在 `src/features/<domain>/`；复杂控制台用多个 `*-panel.tsx`（或同级子组件）分担标签页/流程，路由壳保持薄。API 客户端按域放 `lib/api/` barrel，忌单文件堆积全部 endpoint。

### Tailwind 类名

- 使用 **Tailwind CSS v4** 标准刻度类，优先采纳 IntelliSense `suggestCanonicalClasses` 建议。
- 间距/尺寸任意值若等于默认刻度（`1` = `0.25rem` = `4px`），写成刻度类：例如 `min-w-[220px]` → `min-w-55`，`min-w-[96px]` → `min-w-24`。
- 仅当刻度无法表达时才用任意值：视口单位（如 `min-h-[40vh]`）、`calc(...)`、一次性精确色值等。
- 颜色与主题优先语义 token（`bg-primary`、`text-muted-foreground`），避免散落原始色。

## 共享包

- `@silky/contracts`：仅类型与 DTO — **禁止** Nest / React import。
- `@silky/common`：纯工具、枚举、错误码。
- `@silky/config`：仅环境解析。
- `@silky/database`：实体、迁移、DataSource 工厂。
- `@silky/ui`：展示组件与设计 token — 不含 API 密钥。

## 错误处理

- API 抛出类型化领域 / HTTP 异常；映射为 `@silky/common` 稳定 `error.code`。
- 前端展示用户可读文案；技术细节只进日志。

## 测试

- 单元测 handler 与纯工具。
- 仓库层集成测尽量打 SQLite。
- 关键认证 / 租户隔离路径发版前要有自动化覆盖。

## Git 与评审

- 小步、聚焦提交；偏好 conventional（`feat:`、`fix:`、`docs:`、`chore:`）。
- 勿提交 `.env`、凭据或本地 SQLite 库文件。
- 新增公开 API 须同步更新 `@silky/contracts`。
