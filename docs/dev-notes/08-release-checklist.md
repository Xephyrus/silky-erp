# 8. 后续开发检查清单（建议每次发版前）

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/08-release-checklist.md)

---

- [ ] `pnpm audit --registry https://registry.npmjs.org` 干净或已评估残留
- [ ] `pnpm typecheck`
- [ ] `pnpm --filter @silky/web build`
- [ ] `DB_TYPE=postgres` 时 API 可启动；`pnpm smoke:business`（需 API 在跑）
- [ ] 未把真实 `DATABASE_URL` / JWT 写进文档或提交
- [ ] 新增实体使用可移植列类型，并注册到 `ALL_ENTITIES`
- [ ] 租户作用域接口使用 `RequestContext` / JWT，不恢复 `x-tenant-id`
- [ ] nginx Dockerfile 仍为已打补丁的精确版本（当前 `1.30.9-alpine-slim`）
