# Silky ERP — Docker deployment

> [中文](./DEPLOYMENT.md) · English

Container stack: `api` (Nest) + `web` (Next standalone) + **nginx reverse proxy**.

## Secure NGINX (must stay pinned)

The reverse-proxy image is fixed to official **`nginx:1.30.9-alpine-slim`** (see `deploy/nginx/Dockerfile`).

| Item       | Note                                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image      | `nginx:1.30.9-alpine-slim` (stable alpine)                                                                                                            |
| Why        | Includes CVE-2026-137663 / CVE-2026-141128 / CVE-2026-141132 / CVE-2026-141133 / CVE-2026-141135 / CVE-2026-141138 (and prior 1.30.8 CVE-2026-132779) |
| Forbidden  | Floating tags such as `nginx:latest`, `nginx:alpine`, `nginx:stable`                                                                                  |
| Advisories | https://nginx.org/en/security_advisories.html                                                                                                         |
| Check      | `docker run --rm <image> nginx -v` should show `nginx/1.30.9`                                                                                         |

When upgrading nginx: read official advisories → move to a **patched exact version** → update Dockerfile comments, this doc, and CI asserts.

## Quick start

```bash
cp .env.docker.example .env.docker
# Edit .env.docker: DATABASE_URL, JWT_SECRET, CORS_ORIGIN, etc. (do not commit)

docker compose --env-file .env.docker up --build
```

Default host port: `http://localhost:8080` (`SILKY_HTTP_PORT`).

- UI / same-origin API: `http://localhost:8080`
- Health: `http://localhost:8080/api/v1/health`

Routing (`deploy/nginx/nginx.conf`):

- `/api/` → `api:3333`
- `/` → `web:3000`

Prefer `DB_TYPE=postgres` + Neon (or other managed Postgres) inside containers. Never put real connection strings in the repo.

## Production database and seed

- Do **not** rely on TypeORM `synchronize` in production (`NODE_ENV=production` disables it).
- The API container entrypoint [`scripts/api-entrypoint.sh`](../scripts/api-entrypoint.sh) runs `pnpm migration:run` before Nest starts (baseline under `packages/database/src/migrations/`).
- Local/CI: `pnpm migration:run` (requires `DB_TYPE=postgres` + `DATABASE_URL`).
- **`SEED_DEMO`**: defaults to `false` in production (see `.env.docker.example`); only `true` creates the demo tenant and `admin@silky.local`.
- First-boot admin: set `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD` (optional `BOOTSTRAP_TENANT_SLUG`); creates once if missing; **passwords are never logged**.
- Permission catalog sync (`ensurePermissions`) always runs.

## Image paths

| Service | Dockerfile                                         |
| ------- | -------------------------------------------------- |
| API     | `deploy/api/Dockerfile`                            |
| Web     | `deploy/web/Dockerfile`                            |
| Nginx   | `deploy/nginx/Dockerfile` ← **1.30.9-alpine-slim** |

Compose file: `docker-compose.yml`.

## GitHub CI

Workflow: `.github/workflows/ci.yml`

1. `pnpm install` → `typecheck` → `pnpm audit --registry https://registry.npmjs.org`
2. Docker matrix builds api / web / nginx in parallel (Next compile lives in the web image job — no duplicate quality web build) and asserts nginx pin **1.30.9**

**Pitfall:** `docker/build-push-action` with `push: false` does **not** load into the local Docker daemon by default. The nginx verify step needs `load: true` or `docker run silky-erp-nginx:ci` fails with `pull access denied`. See [`dev-notes-en/06-docker-ci.md`](./dev-notes-en/06-docker-ci.md).

## Ops notes

- Reusable Windows → Linux deployment/troubleshooting notes: [OPS_NOTES.md](./OPS_NOTES.md).
- Hybrid hosting: `netlify.toml` proxies same-origin `/api/*` to Aliyun nginx port 80; do not expose 3333/3000 or rebuild the backend image for the Netlify frontend. Keep `NEXT_PUBLIC_API_URL` unset or `/api/v1` (HTTPS pages fall back to same-origin `/api/v1`). Login readiness attempts at most 3 times.
- Secrets only in `.env.docker` / platform Secrets; rotate any exposed credentials.
- Demo seed is local-only: `SEED_DEMO=true`; production uses `SEED_DEMO=false` + `BOOTSTRAP_ADMIN_*`.
- Empty Postgres must migrate before the API starts; do not expect production `synchronize` to create tables.
- API runtime depends on SWC (`@swc-node/register`); do not switch to plain `tsx` / bare `node` for decorated entities.
- TLS may terminate at an outer LB; if this nginx enables `ssl_early_data`, keep a pinned image ≥1.30.9.
