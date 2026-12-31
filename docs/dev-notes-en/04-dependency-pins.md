# 4. Dependency security & pins (important)

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/04-dependency-pins.md)

---

### 4.1 Frontend security floor (RSC CVEs)

| Package               | Repo floor | Notes                                       |
| --------------------- | ---------- | ------------------------------------------- |
| `next`                | `^15.5.9`  | RCE (≥15.5.7) and DoS/source leak (≥15.5.9) |
| `react` / `react-dom` | `^19.2.2`  | Aligned with RSC patch line                 |

Do **not** jump to Next 16 / newer React just because `pnpm outdated` says so — check advisories and migration cost first.

### 4.2 TypeORM

- Pin **`0.3.31`** (CVE-2026-73651).
- `outdated` may show `1.x` — that is a different major line; do not treat as a 0.3 patch.

### 4.3 Removed dead type packages

| Package           | Action                            |
| ----------------- | --------------------------------- |
| `@types/bcryptjs` | Removed; `bcryptjs@3` ships types |
| `@types/uuid`     | Removed; `uuid@14` ships types    |

### 4.4 Zod

- `@silky/config` uses **Zod 4** (`^4.6.6`).
- Custom issues use `code: 'custom'`.

### 4.5 pnpm overrides

Mirror registries often lack npm audit API. Audit via:

```bash
pnpm audit --registry https://registry.npmjs.org
```

Overrides live in [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) (pnpm 12 no longer reads `package.json` `pnpm.overrides`), including `axios: ^1.23.0` (nx transitive; CVE-2026-151520), `semver: ^7.8.6` for the nx transitive ReDoS advisory. `glob` is pinned to `^15.0.14` (typeorm asks for `^10.5.0`; 14.x audit advisories require 15.0.14+) and `minimatch` to `^11.0.25`. After changing them, verify TypeORM's `glob.sync` entity/migration loading and run the PostgreSQL migration check.

### 4.6 `nx`

- ≥22.7.9 (≈22.7.12). Day-to-day scripts use `pnpm`; nx is workspace tooling.

### 4.7 Intentionally not upgraded

| Package    | Status | Why                                                  |
| ---------- | ------ | ---------------------------------------------------- |
| NestJS     | 11.x   | Nest 12 is a feature major                           |
| Next.js    | 15.5.x | Already on RSC patches; 16 needs separate evaluation |
| TypeScript | 5.x    | Do not chase outdated into 7                         |
| dotenv     | 16.x   | Non-urgent                                           |
