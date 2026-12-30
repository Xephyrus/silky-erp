# 9. Path cheat sheet

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/09-path-cheatsheet.md)

---

| Path                                     | Purpose                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                    | workspaces + overrides + allowBuilds                                   |
| `packages/config/src/env.ts`             | env validation (Zod 4)                                                 |
| `packages/database/src/column-types.ts`  | dual-DB time columns                                                   |
| `packages/ui/src/styles/globals.css`     | shadcn + Silky tokens                                                  |
| `packages/ui/src/components/*`           | shadcn component sources                                               |
| `.cursor/skills/shadcn/`                 | official shadcn Cursor skill                                           |
| `apps/api/src/auth/*`                    | JWT                                                                    |
| `apps/api/src/bootstrap/seed.service.ts` | permission sync + `SEED_DEMO` / `BOOTSTRAP_ADMIN_*`                    |
| `packages/database/src/migrations/`      | Postgres baseline migrations                                           |
| `scripts/api-entrypoint.sh`              | production migrate-then-start                                          |
| `scripts/smoke-business-flow.mjs`        | business smoke                                                         |
| `scripts/test-neon-connection.mjs`       | Neon connectivity                                                      |
| `scripts/bench-neon-latency.mjs`         | Neon real RTT (`pnpm smoke:neon:latency`)                              |
| `scripts/reinit-postgres.mjs`            | Wipe Neon `public` schema (destructive; then `pnpm dev:api` sync+seed) |
| `deploy/nginx/Dockerfile`                | nginx **1.30.9-alpine-slim** pin                                       |
| `docs/DEPLOYMENT.md`                     | container deploy notes                                                 |
| `.github/workflows/ci.yml`               | CI                                                                     |
