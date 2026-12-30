# 8. Release checklist

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/08-release-checklist.md)

---

- [ ] `pnpm audit --registry https://registry.npmjs.org` clean or residual assessed
- [ ] `pnpm typecheck`
- [ ] `pnpm --filter @silky/web build`
- [ ] API boots with `DB_TYPE=postgres`; `pnpm smoke:business` when API is up
- [ ] No real `DATABASE_URL` / JWT in docs or commits
- [ ] New entities use portable column types and are registered in `ALL_ENTITIES`
- [ ] Tenant-scoped APIs use `RequestContext` / JWT — never restore `x-tenant-id`
- [ ] nginx Dockerfile remains the patched exact tag (`1.30.9-alpine-slim`)
