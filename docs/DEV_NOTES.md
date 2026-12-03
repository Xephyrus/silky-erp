# Silky ERP — 开发笔记

记录脚手架阶段已确认的技术决策、踩坑与依赖安全处理，供后续迭代对照。日期以仓库内实际落地为准（约 2026-03）。

---

## 1. 产品与架构基线

| 项 | 结论 |
| --- | --- |
| 路径 | **1B**：借鉴 Ever Gauzy 架构，**不拷贝**其源码（避免 AGPL 与巨型 Yarn monorepo 包袱） |
| 前端 | React + Next.js App Router（`apps/web`） |
| 后端 | NestJS + TypeORM + CQRS 预留（`apps/api`） |
| 包管理 | **pnpm** workspaces（`packageManager` 已钉死） |
| 首期模块 | 组织/RBAC、库存、采购、销售 |
| 多租户 | 共享 schema + `tenantId`；租户来自 JWT，禁止裸信 `x-tenant-id` |
| 数据库 | Neon PostgreSQL（`DB_TYPE=postgres`）+ sql.js SQLite 本地快启 |

权威文档：`ARCHITECTURE.md`、`CODING_STANDARDS.md`、`NAMING_CONVENTIONS.md`、`UI_GUIDELINES.md`、`SECRETS.md`。

---

## 2. 本地运行要点

### API 必须用 SWC，不要用 plain `tsx`

TypeORM / Nest **legacy decorators** 与 `tsx`（esbuild）不兼容，会在实体装饰器处报错（`constructor` undefined）。

```bash
pnpm dev:api   # node --watch --import @swc-node/register/esm-register
```

配置见 `apps/api/.swcrc`（`legacyDecorator` + `decoratorMetadata`）。

### 环境变量加载顺序

实体装饰器在 import 时就会读 `DB_TYPE`（`dateTimeType()`）。`main.ts` 必须先 `loadEnv()`，再动态 `import('./app.module.js')`。

`.env` 放在仓库根；从 `apps/api` 启动时由 `@silky/config` 回退查找 `../../.env`。

### 双库列类型

sql.js 不支持 Postgres 的 `timestamp` / `uuid` 列类型声明；Postgres 不支持 `datetime`。统一用：

- ID 外键：`varchar(36)`
- 时间：`dateTimeType()` → postgres=`timestamptz`，sqlite=`datetime`

见 `packages/database/src/column-types.ts`。

### 演示账号（Seed）

API 启动时若库空则写入（`SeedService`）：

| 项 | 值 |
| --- | --- |
| tenant slug | `demo` |
| email | `admin@silky.local` |
| password | `admin123456` |
| warehouse | `MAIN` |

仅用于本地 / 演示，上线前必须改密并关闭或替换默认种子。

---

## 3. 业务接口备忘（Phase 1）

| 能力 | 路由 | 说明 |
| --- | --- | --- |
| 登录 | `POST /api/v1/auth/login` | 返回 Bearer JWT；body 可带 `tenantSlug`（默认 `demo`） |
| 当前用户 | `GET /api/v1/auth/me` | 需 JWT |
| 健康检查 | `GET /api/v1/health` | `@Public()` |
| 采购收货 | `POST /api/v1/purchase-orders/:id/receive` | `{ warehouseId }` → 入库流水 + 水位 ↑ |
| 销售出货 | `POST /api/v1/sales-orders/:id/ship` | `{ warehouseId }` → 出库；不足则 `409 INSUFFICIENT_STOCK` |

冒烟脚本：

```bash
pnpm smoke:neon        # 仅测 DATABASE_URL 连通（不打印密钥）
pnpm smoke:business    # 登录 → 采购收货 → 销售出货 → 库存断言
```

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
- **Nginx 必须钉 `nginx:1.30.8-alpine`**（修 CVE-2026-132779 等）；禁止 `latest` / 浮动 `alpine`/`stable`。说明见 [`DEPLOYMENT.md`](./DEPLOYMENT.md)
- GitHub Actions：`.github/workflows/ci.yml`（typecheck、npmjs audit、web build、三镜像构建 + `nginx -v` 断言 1.30.8）
- Web 生产镜像依赖 `next.config` 的 `output: 'standalone'` + `outputFileTracingRoot`
- API 容器继续用 `@swc-node/register` 跑 TS 源（已放进 `dependencies`）

---

## 7. 后续开发检查清单（建议每次发版前）

- [ ] `pnpm audit --registry https://registry.npmjs.org` 干净或已评估残留
- [ ] `pnpm typecheck`
- [ ] `pnpm --filter @silky/web build`
- [ ] `DB_TYPE=postgres` 时 API 可启动；`pnpm smoke:business`（需 API 在跑）
- [ ] 未把真实 `DATABASE_URL` / JWT 写进文档或提交
- [ ] 新增实体使用可移植列类型，并注册到 `ALL_ENTITIES`
- [ ] 租户作用域接口使用 `RequestContext` / JWT，不恢复 `x-tenant-id`
- [ ] nginx Dockerfile 仍为已打补丁的精确版本（当前 `1.30.8-alpine`）

---

## 8. 相关路径速查

| 路径 | 用途 |
| --- | --- |
| `pnpm-workspace.yaml` | workspaces + overrides + allowBuilds |
| `packages/config/src/env.ts` | 环境校验（Zod 4） |
| `packages/database/src/column-types.ts` | 双库时间列 |
| `apps/api/src/auth/*` | JWT |
| `apps/api/src/bootstrap/seed.service.ts` | 演示种子 |
| `scripts/smoke-business-flow.mjs` | 业务冒烟 |
| `scripts/test-neon-connection.mjs` | Neon 连通性 |
| `deploy/nginx/Dockerfile` | nginx **1.30.8-alpine** 安全钉扎 |
| `docs/DEPLOYMENT.md` | 容器部署说明 |
| `.github/workflows/ci.yml` | CI |
