# 6. Docker / CI

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/06-docker-ci.md)

---

- Compose: `docker-compose.yml` + `.env.docker.example` → copy to `.env.docker`
- Images: `deploy/api`, `deploy/web`, `deploy/nginx`
- **Nginx must stay `nginx:1.30.9-alpine-slim`**; no floating `latest` / `alpine` / `stable`. See [`DEPLOYMENT_EN.md`](../DEPLOYMENT_EN.md)
- CI: `.github/workflows/ci.yml` (typecheck + audit; Docker matrix builds api/web/nginx in parallel)
- Nginx CI step needs `load: true` so `docker run` can assert `1.30.9` on the local daemon
