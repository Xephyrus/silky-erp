# 9. 相关路径速查

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/09-path-cheatsheet.md)

---

| 路径                                     | 用途                                                           |
| ---------------------------------------- | -------------------------------------------------------------- |
| `pnpm-workspace.yaml`                    | workspaces + overrides + allowBuilds                           |
| `packages/config/src/env.ts`             | 环境校验（Zod 4）                                              |
| `packages/database/src/column-types.ts`  | 双库时间列                                                     |
| `packages/ui/src/styles/globals.css`     | shadcn + Silky 主题 token                                      |
| `packages/ui/src/components/*`           | shadcn 组件源码                                                |
| `.cursor/skills/shadcn/`                 | 官方 shadcn Cursor skill                                       |
| `apps/api/src/auth/*`                    | JWT                                                            |
| `apps/api/src/bootstrap/seed.service.ts` | 权限同步 + `SEED_DEMO` / `BOOTSTRAP_ADMIN_*`                   |
| `packages/database/src/migrations/`      | Postgres 基准迁移                                              |
| `scripts/api-entrypoint.sh`              | 生产先 migrate 再启 API                                        |
| `scripts/smoke-business-flow.mjs`        | 业务冒烟                                                       |
| `scripts/test-neon-connection.mjs`       | Neon 连通性                                                    |
| `scripts/bench-neon-latency.mjs`         | Neon 真实 RTT（`pnpm smoke:neon:latency`）                     |
| `scripts/reinit-postgres.mjs`            | 清空 Neon `public` schema（危险；再 `pnpm dev:api` 同步+种子） |
| `deploy/nginx/Dockerfile`                | nginx **1.30.9-alpine-slim** 安全钉扎                          |
| `docs/DEPLOYMENT.md`                     | 容器部署说明                                                   |
| `.github/workflows/ci.yml`               | CI                                                             |
