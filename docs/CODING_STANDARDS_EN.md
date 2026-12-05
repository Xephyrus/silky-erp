# Silky ERP Coding Standards

> [中文](./CODING_STANDARDS.md) · English

## Language & tooling

- TypeScript **strict** mode everywhere (`strict: true`, no implicit `any`).
- Package manager: **pnpm** only (`packageManager` field pinned). Do not commit `package-lock.json` or `yarn.lock`.
- Format with Prettier (`pnpm exec prettier` / editor format-on-save).
- Prefer explicit return types on exported functions and public class methods.
- API packages use NodeNext + `.js` import specifiers; `@silky/ui` uses extensionless imports for Next.js bundling.
- Run the API with SWC (`pnpm dev:api`) — do not use plain `tsx` for Nest/TypeORM (legacy decorators).
- Dependency security floors, overrides, and release checklist: see `docs/DEV_NOTES_EN.md`.

## Backend (NestJS)

- One Nest module per domain (`organization`, `rbac`, `inventory`, `purchase`, `sales`, `identity`).
- Controllers stay thin: validate → dispatch Command/Query → map response.
- Business writes go through **Commands**; reads through **Queries** (CQRS reserved; services may call directly today).
- Use guards for auth / roles / tenant. Do not sprinkle ad-hoc permission checks in controllers.
- DTOs live next to the module or in `@silky/contracts` when shared with the web app.
- Never log secrets, tokens, or full connection strings.
- Prefer constructor injection; avoid `ModuleRef` except for advanced plugin cases.

## Frontend (Next.js / React)

- App Router under `apps/web/src/app`.
- Server Components by default; `"use client"` only for interactive islands.
- Data fetching for authenticated ERP screens via typed API client (TanStack Query on the client).
- Prefer modern React patterns already in the codebase; do not add `useMemo` / `useCallback` by default.
- Colocate feature UI under `src/features/<domain>/`.

### Tailwind class names

- Use **Tailwind CSS v4** scale utilities; follow IntelliSense `suggestCanonicalClasses` when offered.
- If an arbitrary spacing/sizing value matches the default scale (`1` = `0.25rem` = `4px`), write the scale class: e.g. `min-w-[220px]` → `min-w-55`, `min-w-[96px]` → `min-w-24`.
- Keep arbitrary values only when the scale cannot express them: viewport units (e.g. `min-h-[40vh]`), `calc(...)`, one-off exact colors.
- Prefer semantic color tokens (`bg-primary`, `text-muted-foreground`) over raw colors.

## Shared packages

- `@silky/contracts`: types and DTO interfaces only — **no Nest or React imports**.
- `@silky/common`: pure helpers, enums, error codes.
- `@silky/config`: env parsing only.
- `@silky/database`: entities, migrations, DataSource factory.
- `@silky/ui`: presentational components and design tokens — no API secrets.

## Error handling

- Throw typed domain / HTTP exceptions from the API; map to stable `error.code` strings from `@silky/common`.
- Frontend shows user-facing messages; keep technical detail in logs only.

## Testing

- Unit-test handlers and pure utils.
- Integration-test repositories against SQLite when possible.
- Critical auth / tenant isolation paths get automated coverage before release.

## Git & reviews

- Small, focused commits; conventional style preferred (`feat:`, `fix:`, `docs:`, `chore:`).
- Do not commit `.env`, credentials, or local SQLite DB files.
- New public APIs require contract updates in `@silky/contracts`.
