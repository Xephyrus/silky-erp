# Silky ERP — Docker 部署

> 中文（默认） · [English](./DEPLOYMENT_EN.md)

容器栈：`api`（Nest）+ `web`（Next standalone）+ **nginx 反向代理**。

## 安全版 NGINX（必须钉死）

反向代理镜像固定为官方 **`nginx:1.30.9-alpine-slim`**（见 `deploy/nginx/Dockerfile`）。

| 项   | 说明                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 镜像 | `nginx:1.30.9-alpine-slim`（stable alpine slim）                                                                                                                    |
| 原因 | 含 CVE-2026-137663 / CVE-2026-141128 / CVE-2026-141132 / CVE-2026-141133 / CVE-2026-141135 / CVE-2026-141138 等 1.30.9 修复（并覆盖此前 1.30.8 的 CVE-2026-132779） |
| 禁止 | `nginx:latest`、`nginx:alpine`、`nginx:stable` 等浮动 tag                                                                                                           |
| 公告 | https://nginx.org/en/security_advisories.html                                                                                                                       |
| 校验 | `docker run --rm <image> nginx -v` 应显示 `nginx/1.30.9`                                                                                                            |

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

容器内建议 `DB_TYPE=postgres` + Neon / Aiven 等托管 Postgres。不要把真实连接串写进仓库。

## 阿里云轻量整栈验证（2C2G · IP 访问）

域名未备案时，可把 **api + web + nginx** 全部放在一台轻量机，经公网 IP 验证；**Postgres 仍用 Aiven**。
2G 内存**禁止在服务器上 build**，须本机/CI 打好 `*:lite` 镜像再上传。完整步骤：[DEPLOYMENT_ALIYUN_LITE.md](./DEPLOYMENT_ALIYUN_LITE.md)。

## 混合托管拓扑（Netlify 前端 + 阿里云后端）

| 层  | 托管                  | 说明                                                                                  |
| --- | --------------------- | ------------------------------------------------------------------------------------- |
| Web | **Netlify**           | Next.js（`apps/web`）；`netlify.toml` 将同源 `/api/*` 代理到阿里云 Nginx 80           |
| API | **阿里云轻量 / 容器** | Nest（`deploy/api`）；只暴露 Nginx 80；环境变量指向 Aiven；入口已跑 `migration:run`   |
| DB  | **Aiven PostgreSQL**  | `DB_TYPE=postgres` + `DB_SSL=true` + `DATABASE_URL`；在 Aiven 控制台放行阿里云出口 IP |

要点：

1. **同源代理**：浏览器只访问 `https://<site>.netlify.app/api/v1/*`，Netlify 服务端转发到 `http://<ALIYUN_IP>/api/:splat`（Nginx 80）。HTTPS 页面不要直接请求 HTTP 后端，否则会被 mixed-content 拦截。
2. **服务器端口**：只需公网 80（Nginx）；不需要开放 3333/3000，也不需要重打或多传后端镜像。
3. **frontend env**：`NEXT_PUBLIC_API_URL` 可不设或设为 `/api/v1`；非 localhost 的 HTTPS 页面会使用同源 `/api/v1`，本地开发仍走 `http://localhost:3333/api/v1`。
4. **CORS**：经 Netlify 同源代理时浏览器不触发跨域；若改回浏览器直连 API 域名，才需将 `CORS_ORIGIN` / `WEB_URL` 设为站点源（如 `https://xxx.netlify.app`），生产勿用 `*`。
5. **JWT / 密钥**：仅放在阿里云环境变量 / 密钥管理；勿写进 Netlify 公开 env（除 `NEXT_PUBLIC_*`）。
6. **种子**：生产 `SEED_DEMO=false`，用 `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD`（可选 `BOOTSTRAP_TENANT_SLUG`）首启；纯演示环境可设置 `SEED_DEMO=true`（会创建 demo 租户/管理员，仅用于非生产）。
7. **延迟**：Aiven 区域尽量靠近阿里云（如同属亚太）；本机跨洋测到数秒 RTT 属正常。
8. **初始化空库**：本机配置好 `.env` 后执行 `pnpm smoke:neon` → `pnpm migration:run`（已支持 Aiven TLS）。
9. **登录健康检查**：`apps/web` 的 `/health/ready` 最多 3 次（2.5s 超时、750ms 间隔），不是无限循环。

## 生产数据库与种子

- **禁止**在生产依赖 TypeORM `synchronize`（`NODE_ENV=production` 时已关闭）。
- API 容器入口 [`scripts/api-entrypoint.sh`](../scripts/api-entrypoint.sh) 在启动 Nest 前执行 TypeORM `migration:run`（Postgres 基准迁移见 `packages/database/src/migrations/`）。
- 本地/CI：`pnpm migration:run`（要求 `DB_TYPE=postgres` + `DATABASE_URL`）。
- **`SEED_DEMO`**：生产默认 `false`（见 `.env.docker.example`）；为 `true` 时才创建演示租户与 `admin@silky.local`。
- 生产首启管理员：设置 `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD`（可选 `BOOTSTRAP_TENANT_SLUG`）；仅在账号不存在时创建一次，**日志不打印密码**。
- 权限目录（`ensurePermissions`）在任意种子模式下都会同步。

## 镜像路径

| 服务  | Dockerfile                                         |
| ----- | -------------------------------------------------- |
| API   | `deploy/api/Dockerfile`                            |
| Web   | `deploy/web/Dockerfile`                            |
| Nginx | `deploy/nginx/Dockerfile` ← **1.30.9-alpine-slim** |

编排：`docker-compose.yml`。

## GitHub CI

工作流：`.github/workflows/ci.yml`

1. `pnpm install` → `typecheck` → `pnpm audit --registry https://registry.npmjs.org`
2. Docker 矩阵并行构建 api / web / nginx（Next 编译在 web 镜像步骤完成，避免与 quality 重复 build），并断言 nginx 钉扎 **1.30.9**

## 运维注意

- 跨项目复用的 Windows→Linux 部署/排障经验见 [OPS_NOTES.md](./OPS_NOTES.md)。
- 密钥仅放在 `.env.docker` / 平台 Secret；轮换曾暴露过的凭据。
- 演示种子仅本地：`SEED_DEMO=true`；生产用 `SEED_DEMO=false` + `BOOTSTRAP_ADMIN_*`。
- 空 Postgres 必须先跑迁移再启 API；勿指望生产 `synchronize` 建表。
- API 运行时依赖 SWC（`@swc-node/register`），勿改成 plain `tsx`/裸 `node` 跑装饰器实体。
- TLS 终止可在更外层 LB；若在本 nginx 开启 `ssl_early_data`，务必继续使用 ≥1.30.9 的钉扎镜像。
