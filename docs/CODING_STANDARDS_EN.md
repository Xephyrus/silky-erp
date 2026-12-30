# Silky ERP Coding Standards

> [中文](./CODING_STANDARDS.md) · English

## Language & tooling

- TypeScript **strict** mode everywhere (`strict: true`, no implicit `any`).
- Package manager: **pnpm** only (`packageManager` field pinned). Do not commit `package-lock.json` or `yarn.lock`.
- Format with Prettier: root [`.prettierrc`](../.prettierrc) is the only style source (`singleQuote: true`, `semi: true`, etc.); ignore list in [`.prettierignore`](../.prettierignore). Locally: `pnpm format` / `pnpm format:check`. Editor `.vscode/settings.json` enables `formatOnSave`, so saves rewrite to that config. Undo then save will re-apply format; that is expected.
- Prefer explicit return types on exported functions and public class methods.
- API packages use NodeNext + `.js` import specifiers; `@silky/ui` uses extensionless imports for Next.js bundling.
- Run the API with SWC (`pnpm dev:api`) — do not use plain `tsx` for Nest/TypeORM (legacy decorators).
- Dependency security floors, overrides, and release checklist: see `docs/dev-notes-en/04-dependency-pins.md`, `docs/dev-notes-en/08-release-checklist.md` (index [`DEV_NOTES_EN.md`](./DEV_NOTES_EN.md)).

## Maintainability (slim facades / subdomain splits)

Phase 1 already split bloated domain services and mega pages. **Keep that discipline**: do not re-accumulate logic into “god files.”

### Principles

1. **Stable facades, swappable guts**: Domains expose `InventoryService` / `SalesService` / `PurchaseService` / `FinanceService` / `ManufacturingService` / `HrService` (plus finance peers `GlService` / `BankReconService` / `AccountingPeriodService`). Keep public method signatures and HTTP paths stable when possible; land new behavior on peer services / panels and forward from the facade.
2. **Controllers / cross-module DI inject facades only**: Do not reach into another module’s internal peers (e.g. `ArInvoiceService`, `StockEngineService`). Peers may collaborate inside their own module; HTTP may use multiple controllers per domain (e.g. `Finance*Controller`) with unchanged route prefixes.
3. **Subdomain folders, not flat mega-files**: When a file keeps growing (~>800–1000 lines or mixed responsibilities), split peers by duty and place them under subdomain folders (e.g. `finance/{ar-ap,gl,bank,periods}`, `manufacturing/{wo,sco,resources}`, `hr/{employees,punch,shifts,leave,payroll}`). Roots usually keep `*.module`, the facade, and optionally one shell controller. Skip pointless barrel `index.ts` files.
4. **Delete dead code before extracting**: On the web, drop unused blocks from giant `*Console` / `*-client` files, then extract `*-panel.tsx` by tab/flow. On the API, clarify boundaries (query vs mutate, CRUD vs fulfillment, accounts vs recon) before moving files. No cosmetic renames-only churn.
5. **Pure logic in `*.util.ts` + Vitest**: Tax split, aging days, FIFO filters, payroll formulas, punch parsers, etc. live as Nest-free utils next to the subdomain with unit tests. Regress via `pnpm test` / `pnpm smoke:business`; splits must not change UX/API contracts.
6. **Splits are not features**: Separate refactor commits from feature work; explain _why_ maintainability improved. Afterward run `pnpm typecheck` and relevant Vitest.

Facade ↔ peer inventory: `docs/dev-notes-en/02-local-run.md` (“Domain service split”). Architecture overview: `docs/ARCHITECTURE_EN.md`.

## Backend (NestJS)

- One Nest module per domain (`organization`, `rbac`, `inventory`, `purchase`, `sales`, `identity`, `finance`, `manufacturing`, `hr`, …).
- Controllers stay thin: validate → dispatch facade/service → map response.
- Business writes go through **Commands**; reads through **Queries** (CQRS reserved; services may call directly today).
- Use guards for auth / roles / tenant. Do not sprinkle ad-hoc permission checks in controllers.
- DTOs live next to the module or in `@silky/contracts` when shared with the web app.
- Never log secrets, tokens, or full connection strings.
- Prefer constructor injection; avoid `ModuleRef` except for advanced plugin cases.
- Trading / HR / manufacturing follow the maintainability rules above: facade + peers + subdomain folders; do not re-fill mega single files.

## Frontend (Next.js / React)

- App Router under `apps/web/src/app`.
- Server Components by default; `"use client"` only for interactive islands.
- Data fetching for authenticated ERP screens via typed API client (TanStack Query on the client).
- Prefer modern React patterns already in the codebase; do not add `useMemo` / `useCallback` by default.
- Colocate feature UI under `src/features/<domain>/`; complex consoles use multiple `*-panel.tsx` (or sibling components) per tab/flow with a thin route shell. Domain API clients live under `lib/api/` barrels — avoid one file owning every endpoint.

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
