# 6. Docker / CI

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/06-docker-ci.md)

---

- 编排：`docker-compose.yml` + `.env.docker.example` → 本地复制为 `.env.docker`
- 镜像：`deploy/api`、`deploy/web`、`deploy/nginx`
- **Nginx 必须钉 `nginx:1.30.9-alpine-slim`**（修 CVE-2026-132779 等）；禁止 `latest` / 浮动 `alpine`/`stable`。说明见 [`DEPLOYMENT.md`](../DEPLOYMENT.md)
- GitHub Actions：`.github/workflows/ci.yml`（typecheck、npmjs audit；Docker 矩阵并行构建 api/web/nginx + `nginx -v` 断言 1.30.9）
- Web 生产镜像依赖 `next.config` 的 `output: 'standalone'` + `outputFileTracingRoot`
- API 容器继续用 `@swc-node/register` 跑 TS 源（已放进 `dependencies`）

### 踩坑：Buildx 构建后本机 `docker run` 找不到镜像（nginx pin 校验）

现象（2026-12 CI）：「Build nginx…」绿了，「Verify nginx base image pin」却报：

```text
Unable to find image 'silky-erp-nginx:ci' locally
pull access denied for silky-erp-nginx ... exit 125
```

原因：`docker/build-push-action` 在 `push: false` 时默认只把结果留在 **Buildx 构建缓存**，**不会**加载进本机 Docker daemon 的 image store。后续 `docker run silky-erp-nginx:ci` 就会当远程仓库去拉，失败。

处理：nginx 那步必须 `load: true`（导出到本地 daemon），再 `docker image inspect` / `docker run … nginx -v` 断言 `1.30.9`。api/web 若只做「能构建」可不 load；一旦 CI 要用 `docker run` 验镜像，同样要 load。

钉扎要求不变：Dockerfile `FROM` 与运行时版本仍须是 **`nginx:1.30.9-alpine-slim`**。
