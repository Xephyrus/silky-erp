# 4. 依赖安全与版本钉扎（重要）

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/04-dependency-pins.md)

---

### 4.1 前端安全下限（RSC 相关 CVE）

App Router 使用 React Server Components，需满足官方补丁线：

| 包                    | 仓库下限  | 说明                                          |
| --------------------- | --------- | --------------------------------------------- |
| `next`                | `^15.5.9` | 覆盖 RCE（≥15.5.7）与 DoS/源码泄露（≥15.5.9） |
| `react` / `react-dom` | `^19.2.2` | 与 RSC 补丁线对齐                             |

参考：[Next.js Security Update 2025-12-11](https://nextjs.org/blog/security-update-2025-12-11)、CVE-2025-55182 等。

**不要**仅因为 `pnpm outdated` 显示 Next 16 / React 更新就盲目大版本升级；先确认安全公告与迁移成本。

### 4.2 TypeORM

- 钉在 **`0.3.31`**（已修 CVE-2026-73651：`migration:generate` 模板注入）。
- `outdated` 可能显示 `1.x`：那是另一条主线，**不要**误当成 0.3 的补丁升级。

### 4.3 已处理的废弃包

| 包                | 处理                        |
| ----------------- | --------------------------- |
| `@types/bcryptjs` | 删除；`bcryptjs@3` 自带类型 |
| `@types/uuid`     | 删除；`uuid@14` 自带类型    |

### 4.4 Zod

- `@silky/config` 使用 **Zod 4**（`^4.6.6`，已装 4.6.7+），规避 Zod 3 的大集合内存耗尽类 advisory。
- 自定义 issue 使用 `code: 'custom'`（勿再依赖 `z.ZodIssueCode.custom`）。

### 4.5 pnpm overrides（传递依赖）

当前镜像源（如 npmmirror）**没有** npm audit API。审计请显式走官方源：

```bash
pnpm audit --registry https://registry.npmjs.org
```

目标状态：**No known vulnerabilities found**。

强制覆盖写在 [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml)（pnpm 12 不再读 `package.json` 的 `pnpm.overrides`）：

```yaml
overrides:
  typeorm: 0.3.31
  postcss: ^8.5.18 # next 链路 sourceMappingURL 读文件类问题
  axios: ^1.23.0 # nx 传递；CVE-2026-151520
  smol-toml: ^1.9.1 # nx 传递
  follow-redirects: ^1.16.3
  brace-expansion: ^5.1.2
  glob: ^15.0.14 # typeorm 曾拉 glob@10；规避 14.x 安全公告，需保证 glob.sync 可用
  minimatch: ^11.0.25
  semver: ^7.8.6 # nx 传递 ReDoS GHSA-rfgr-cjwv-66j6
```

当前 `glob` 由 typeorm 的 `^10.5.0` 统一覆盖到 15.x（锁文件解析到已修复版本）；升级后需验证 TypeORM 的 `glob.sync` 实体/迁移加载与 PostgreSQL 迁移。

升依赖后若 audit 又红：

1. 先 `pnpm why <pkg>` 看是谁引入。
2. 优先等上游修复；急用再加 **精确** override，并跑 `pnpm typecheck` + `pnpm --filter @silky/web build` +（可选）`pnpm smoke:business`。
3. 大版本 override（尤其 `glob`）可能影响 TypeORM 按 glob 加载实体——改完必须回归。

### 4.6 开发工具 `nx`

- 已升到 **≥22.7.9**（当前约 22.7.12），覆盖早期 Zip-Slip / 命令注入 / 本机 socket 等 advisory。
- 日常脚本以 `pnpm` 为主；nx 主要用于工作区能力。升级 nx 可能引入新的传递依赖，需要再 audit。

### 4.7 刻意未升的大版本

| 包         | 现状   | 原因                            |
| ---------- | ------ | ------------------------------- |
| NestJS     | 11.x   | 12 为功能大版本，非本轮安全刚需 |
| Next.js    | 15.5.x | 已含 RSC 补丁；升 16 需单独评估 |
| TypeScript | 5.x    | 勿跟 outdated 跳到 7            |
| dotenv     | 16.x   | 非紧急                          |
