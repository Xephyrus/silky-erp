# Silky ERP 编码规范

> 中文（默认） · [English](./CODING_STANDARDS_EN.md)

## 语言与工具

- 全仓 TypeScript **`strict: true`**，禁止隐式 `any`。
- 包管理仅用 **pnpm**（钉死 `packageManager`）。不要提交 `package-lock.json` / `yarn.lock`。
- 用 Prettier 格式化（`pnpm exec prettier` / 编辑器保存时格式化）。
- 导出函数与公开类方法优先写明返回类型。
- API 包使用 NodeNext + `.js` import 说明符；`@silky/ui` 对 Next 打包使用无扩展名 import。
- API 用 SWC 启动（`pnpm dev:api`）— 不要用 plain `tsx` 跑 Nest/TypeORM（legacy 装饰器）。
- 依赖安全下限、overrides 与发版清单：见 `docs/DEV_NOTES.md`。

## 后端（NestJS）

- 按领域一个 Nest 模块（`organization`、`rbac`、`inventory`、`purchase`、`sales`、`identity`）。
- Controller 保持薄：校验 → 派发 Command/Query → 映射响应。
- 写走 **Command**，读走 **Query**（CQRS 预留；当前可为服务直调）。
- 鉴权 / 角色 / 租户用 Guard，不要在 Controller 里散落临时权限判断。
- DTO 放模块旁，或与 Web 共享时放 `@silky/contracts`。
- 禁止日志打印密钥、token 或完整连接串。
- 优先构造注入；除高级插件场景外避免 `ModuleRef`。

## 前端（Next.js / React）

- App Router 位于 `apps/web/src/app`。
- 默认 Server Components；仅交互岛使用 `"use client"`。
- 已登录 ERP 屏通过类型化 API 客户端拉数（客户端可用 TanStack Query）。
- 遵循仓库已有 React 写法；不要默认堆 `useMemo` / `useCallback`。
- 功能 UI 按域放在 `src/features/<domain>/`。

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
