# Silky ERP — Docker 部署

> 中文（默认） · [English](./DEPLOYMENT_EN.md)

容器栈：`api`（Nest）+ `web`（Next standalone）+ **nginx 反向代理**。

## 安全版 NGINX（必须钉死）

反向代理镜像固定为官方 **`nginx:1.30.8-alpine`**（见 `deploy/nginx/Dockerfile`）。

| 项 | 说明 |
| --- | --- |
| 镜像 | `nginx:1.30.8-alpine`（stable alpine） |
| 原因 | 含 CVE-2026-132779（TLS 1.3 `ssl_early_data` DoS）等 1.30.8 修复 |
| 禁止 | `nginx:latest`、`nginx:alpine`、`nginx:stable` 等浮动 tag |
| 公告 | https://nginx.org/en/security_advisories.html |
| 校验 | `docker run --rm <image> nginx -v` 应显示 `nginx/1.30.8` |

升级 nginx 时：查官方安全公告 → 换到**已打补丁的精确版本** → 同步改 Dockerfile 注释、本文件与 CI 校验。

## 快速启动

```bash
cp .env.docker.example .env.docker
# 编辑 .env.docker：DATABASE_URL、JWT_SECRET、CORS_ORIGIN 等（勿提交）

docker compose --env-file .env.docker up --build
```

默认宿主机端口：`http://localhost:8080`（`SILKY_HTTP_PORT`）。

- UI / 同源 API：`http://localhost:8080`
- 健康检查：`http://localhost:8080/api/v1/health`

路由（`deploy/nginx/nginx.conf`）：

- `/api/` → `api:3333`
- `/` → `web:3000`

容器内建议 `DB_TYPE=postgres` + Neon（或其它托管 Postgres）。不要把真实连接串写进仓库。

## 生产数据库与种子

- **禁止**在生产依赖 TypeORM `synchronize`（`NODE_ENV=production` 时已关闭）。
- API 容器入口 [`scripts/api-entrypoint.sh`](../scripts/api-entrypoint.sh) 在启动 Nest 前执行 `pnpm migration:run`（Postgres 基准迁移见 `packages/database/src/migrations/`）。
- 本地/CI：`pnpm migration:run`（要求 `DB_TYPE=postgres` + `DATABASE_URL`）。
- **`SEED_DEMO`**：生产默认 `false`（见 `.env.docker.example`）；为 `true` 时才创建演示租户与 `admin@silky.local`。
- 生产首启管理员：设置 `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD`（可选 `BOOTSTRAP_TENANT_SLUG`）；仅在账号不存在时创建一次，**日志不打印密码**。
- 权限目录（`ensurePermissions`）在任意种子模式下都会同步。

## 镜像路径

| 服务 | Dockerfile |
| --- | --- |
| API | `deploy/api/Dockerfile` |
| Web | `deploy/web/Dockerfile` |
| Nginx | `deploy/nginx/Dockerfile` ← **1.30.8-alpine** |

编排：`docker-compose.yml`。

## GitHub CI

工作流：`.github/workflows/ci.yml`

1. `pnpm install` → `typecheck` → `pnpm audit --registry https://registry.npmjs.org`
2. Docker 矩阵并行构建 api / web / nginx（Next 编译在 web 镜像步骤完成，避免与 quality 重复 build），并断言 nginx 钉扎 **1.30.8**

## 运维注意

- 密钥仅放在 `.env.docker` / 平台 Secret；轮换曾暴露过的凭据。
- 演示种子仅本地：`SEED_DEMO=true`；生产用 `SEED_DEMO=false` + `BOOTSTRAP_ADMIN_*`。
- 空 Postgres 必须先跑迁移再启 API；勿指望生产 `synchronize` 建表。
- API 运行时依赖 SWC（`@swc-node/register`），勿改成 plain `tsx`/裸 `node` 跑装饰器实体。
- TLS 终止可在更外层 LB；若在本 nginx 开启 `ssl_early_data`，务必继续使用 ≥1.30.8 的钉扎镜像。
