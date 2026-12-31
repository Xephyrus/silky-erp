# 阿里云轻量 2C2G — 整栈 IP 验证部署

> 适用：Alibaba Cloud Linux 3 · Docker 26.x · **2 核 2G / 40G 盘** · 域名未备案（用公网 IP）
> 数据库：Aiven（不在本机跑 Postgres）

中文 · 总览见 [DEPLOYMENT.md](./DEPLOYMENT.md)

> 通用排障（CRLF、Windows 远端路径、Compose `$` 插值、pnpm/SWC 入口、首次登录 401、跳过镜像重部署）见 [OPS_NOTES.md](./OPS_NOTES.md)。

## 为什么不能在服务器上 build

| 步骤                   | 约需内存      | 2G 机器      |
| -------------------- | --------- | ---------- |
| `pnpm install` 全仓    | 1G+       | 易 OOM      |
| Next.js `next build` | 1.5–2.5G  | **必挂**     |
| 运行 api+web+nginx     | ~1.1–1.3G | 可行（需 swap） |

结论：**开发机或 CI 构建镜像 → 传到轻量机 → 只 `up`，禁止 `--build`。**

## 内存规划（运行时）

| 进程           | mem_limit  | Node heap                  |
| ------------ | ---------- | -------------------------- |
| api          | 640MB      | `--max-old-space-size=448` |
| web          | 448MB      | `--max-old-space-size=320` |
| nginx        | 48MB       | —                          |
| OS + dockerd | ~450–550MB | —                          |
| **swap**     | **2GB**    | 防迁移/尖峰                     |

连接池：`DB_POOL_MAX=5`（见 `docker-compose.lite.yml`）。

## 一、开发机：构建并打包

```powershell
# Windows 仓库根目录
powershell -ExecutionPolicy Bypass -File scripts/aliyun-lite-pack-images.ps1
# 产物：dist/silky-erp-lite-images.tar.gz（api 仅装 @silky/api 依赖树；体积随依赖版本变化，
# 当前仅 api 时镜像约 315MB、压缩包约 102MB；全栈另含 web、nginx）
```

### 基础镜像与国内网络

首次构建（或清理过 Docker 缓存）前，需要本地存在以下基础镜像：

| 用途 | 镜像 |
| --- | --- |
| api/web 构建阶段 | `node:24-bookworm-slim` |
| web 运行阶段 | `node:24-alpine` |
| nginx | `nginx:1.30.9-alpine-slim` |

打包脚本会检查本地镜像；缺失时自动从 `docker.m.daocloud.io` 拉取并打回官方标签。镜像站不可达时可用 `-BaseImageMirror <镜像站主机>` 指定其他镜像站，或手动执行：

```powershell
docker pull docker.m.daocloud.io/library/node:24-bookworm-slim
docker tag  docker.m.daocloud.io/library/node:24-bookworm-slim node:24-bookworm-slim
docker pull docker.m.daocloud.io/library/node:24-alpine
docker tag  docker.m.daocloud.io/library/node:24-alpine node:24-alpine
docker pull docker.m.daocloud.io/library/nginx:1.30.9-alpine-slim
docker tag  docker.m.daocloud.io/library/nginx:1.30.9-alpine-slim nginx:1.30.9-alpine-slim
```

注意：`--pull=false` 只避免**已有本地基础镜像**被重新拉取；基础镜像不在本地时，BuildKit 仍会访问 Docker Hub 获取元数据。因此若出现 `failed to fetch oauth token` / `dial tcp ...:443`，先检查上述镜像是否齐全，而不是 Dockerfile/Compose 语法。

或手动（Linux/macOS/Git Bash，有 `gzip`）：

```bash
mkdir -p dist
docker compose -f docker-compose.yml -f docker-compose.lite.yml build
docker save silky-erp/api:lite silky-erp/web:lite silky-erp/nginx:lite | gzip > dist/silky-erp-lite-images.tar.gz
```

仅改后端、且前端已走 Netlify 时，**不必打 web 镜像**（省本机内存/时间）。只构建并打包 `api:lite`，上传后 `docker load` 只会刷新 API，服务器上已有的 `web:lite`/`nginx:lite` 可继续用：

```powershell
docker compose -f docker-compose.yml -f docker-compose.lite.yml build api
mkdir -Force dist | Out-Null
docker save silky-erp/api:lite -o dist/silky-erp-lite-images.tar
# PowerShell 通常没有 gzip：上传脚本直接支持未压缩 .tar，无需压缩。
# 不要用 tar -czf 去包 .tar（会再套一层 tar，远端 docker load 报 dist/json 不存在）。
# 若要 .tar.gz，请运行 scripts/aliyun-lite-pack-images.ps1（自动用 gzip/python/.NET 压缩）。
# 若已存在旧的 dist/silky-erp-lite-images.tar.gz，先删除它，避免上传脚本优先选中旧包。
# 再：pwsh -File scripts/aliyun-lite-upload.ps1
# 建议远端显式重建 api：
# docker compose -f docker-compose.yml -f docker-compose.lite.yml --env-file .env.docker \
#   up -d --no-build --force-recreate api
```

把 `silky-erp-lite-images.tar.gz`（或未压缩的 `.tar`）传到服务器（scp / OSS），或用本机 **pwsh7** 一键上传：

```powershell
# 在仓库根目录 .env 中配置（见 .env.example）：
#   ALIYUN_SSH_HOST=公网IP
#   ALIYUN_SSH_PASSWORD=SSH密码
#   ALIYUN_SSH_USER=root          # 可选
# 以及已有的 DATABASE_URL / JWT_SECRET / BOOTSTRAP_* 等
pwsh -File scripts/aliyun-lite-upload.ps1
```

脚本会安装/使用 `Posh-SSH`，从 `.env` 生成远程 `.env.docker`（CORS/WEB 默认 `http://ALIYUN_SSH_HOST`，可用 `ALIYUN_CORS_ORIGIN`/`ALIYUN_WEB_URL` 覆盖；`SILKY_HTTP_PORT` 默认 80），上传镜像 + compose + `deploy/aliyun`，远程 `docker load` 并执行 `up.sh`。上传前会用 `tar` 校验归档包含 `manifest.json`，拒绝“tar 里套 tar”的无效包。

### 只更新脚本 / Compose / env（不重传镜像）

镜像已经在服务器上时，不需要重复打包、上传或 `docker load`：

```powershell
pwsh -File scripts/aliyun-lite-upload.ps1 -SkipImageUpload -SkipLoadImages
```

脚本仍会上传 `docker-compose*.yml`、`deploy/aliyun/*`、`scripts/api-entrypoint.sh` 和根据本地 `.env` 重新生成的 `.env.docker`，然后执行 bootstrap 与 `up.sh`。

注意：

- 所有文本上传统一转 LF；镜像归档跳过不改写

- 上传脚本同时支持 `.tar.gz` 和未压缩 `.tar`；若两者都存在会优先使用 `.tar.gz`，旧包请先删除或重新生成

- 远端路径按 POSIX `/` 拆分，不使用 Windows `Split-Path`

- 含 `$` 的 env 值（如 `JWT_SECRET`）用单引号保护，避免 Compose 变量插值

- 修改 `.env.docker` 后需确认 API 容器被 **Recreate**；只 `restart` 不会重读环境变量

  ```bash
  docker compose -f docker-compose.yml -f docker-compose.lite.yml \
    --env-file .env.docker up -d --force-recreate api
  ```

### API 镜像入口的挂载修复

`docker-compose.lite.yml` 将宿主机 `scripts/api-entrypoint.sh` 只读挂载到 `/app/scripts/api-entrypoint.sh`，因此入口脚本修复可以随文本部署生效，不必重建已上传镜像。长期仍应把相同修复打进新的 `api:lite` 镜像。

## 二、服务器：一次性准备

```bash
# 1) swap + 目录
sudo bash deploy/aliyun/bootstrap-host.sh
# 或先把仓库/脚本放到 /opt/silky-erp 再执行

# 2) 安全组 / 防火墙放行 TCP 80（及你 SSH 的端口）

# 3) Aiven 控制台 → Allowed IP 加入「轻量服务器公网 IP」
```

推荐布局：

```text
/opt/silky-erp/
  docker-compose.yml
  docker-compose.lite.yml
  deploy/
  .env.docker          # 从 env.docker.lite.example 复制并改 IP/密钥
```

可用 `git clone` 整仓（只要不在机上 build），或只同步 compose + deploy + env。

## 三、服务器：加载镜像并启动

```bash
cd /opt/silky-erp
# 压缩包：
gunzip -c /path/to/silky-erp-lite-images.tar.gz | docker load
# 或未压缩 tar：
# docker load -i /path/to/silky-erp-lite-images.tar

cp deploy/aliyun/env.docker.lite.example .env.docker
# 编辑：DATABASE_URL、JWT_SECRET、BOOTSTRAP_*、CORS_ORIGIN、WEB_URL
# CORS_ORIGIN=http://x.x.x.x
# WEB_URL=http://x.x.x.x
# SILKY_HTTP_PORT=80

sudo bash deploy/aliyun/up.sh
```

前端走 nginx **同源** `/api/v1`，IP 变化一般**不必重打 web 镜像**；只需改 `.env.docker` 里 CORS/WEB 后重建 api 容器：

```bash
docker compose -f docker-compose.yml -f docker-compose.lite.yml --env-file .env.docker up -d --no-build --force-recreate api
```

## 四、验证

```bash
curl -fsS http://127.0.0.1/api/v1/health
curl -fsS http://<公网IP>/api/v1/health
# 浏览器：http://<公网IP>/  → 登录页
docker stats --no-stream
free -h
```

预期：`api` RSS 约 300–500MB，`web` 约 150–350MB，`nginx` < 20MB；若 api 频繁 OOM，先确认迁移已在笔记本跑过（空库首启迁移更吃内存），或临时把 lite 里 api `mem_limit` 调到 `768m`。

## 五、常见问题

**1. 构建在服务器 OOM Killer**
不要 `compose up --build`。只用 load 好的 `:lite` 镜像。

**2. 连不上 Aiven**

- 安全组 / Aiven IP 白名单
- `.env.docker`：`DB_SSL=true`，URL 可带 `sslmode=require`（应用层会处理）
- 本机已 `pnpm migration:run` 更稳；容器入口仍会再跑一遍（应快速 no-op）

**3. 登录 CORS / 空白页**
`CORS_ORIGIN` 与 `WEB_URL` 必须是 `http://公网IP`（与浏览器地址栏一致，无 https、无尾斜杠）。

**4. 磁盘**
40G 足够运行；定期 `docker image prune`；勿在机上留 build cache（`docker builder prune`）。

**5. 登录返回 401 / 日志显示 0 tenant(s)**
这是用户数据未初始化，不是密码错误。先看 API 启动日志中的 `SeedService` / `ReferenceDataWarmupService`：

- 长期/正式环境：配置 `BOOTSTRAP_ADMIN_EMAIL`、`BOOTSTRAP_ADMIN_PASSWORD`、`BOOTSTRAP_TENANT_SLUG` 后重建 API
- 仅演示环境：本地 `.env` 设置 `SEED_DEMO=true`，重新上传并重建 API；启动日志应出现 `Created demo tenant (demo)` 和 `Seeded user ...`

**6. Compose 提示某个变量未设置**

例如 `The "m" variable is not set. Defaulting to a blank string.`：Compose 即使没有传 `--env-file .env`，也会自动读取本地 `.env` 做插值；`ALIYUN_SSH_PASSWORD` 等键虽然不参与 compose 插值，但值中的 `$m` 仍会触发警告。用单引号包住含 `$` 的值即可（上传脚本读取时会去掉外层引号，生成的 `.env.docker` 也会自动用单引号保护）。该警告本身不会导致镜像构建失败。

**7. 构建时报 `failed to fetch oauth token` / `dial tcp ...:443`**

这是 Docker Hub（`auth.docker.io`）网络超时，不是 `nginx:1.30.9-alpine-slim` 标签不存在。按「基础镜像与国内网络」一节先让三个基础镜像出现在本地，或让 Docker Hub 可达；打包脚本默认会自动从镜像站拉取缺失的基础镜像。

## 相关文件

| 文件                                      | 作用                       |
| --------------------------------------- | ------------------------ |
| `docker-compose.lite.yml`               | 内存/CPU/heap/池限制 + 镜像名    |
| `deploy/aliyun/env.docker.lite.example` | IP 访问 env 模板             |
| `deploy/aliyun/bootstrap-host.sh`       | 2G swap                  |
| `deploy/aliyun/up.sh`                   | `--no-build` 启动          |
| `scripts/aliyun-lite-pack-images.ps1`   | Windows 打包镜像             |
| `scripts/aliyun-lite-pack-images.sh`    | Linux/macOS 打包镜像         |
| `scripts/aliyun-lite-upload.ps1`        | 本机 pwsh7：填 IP/密码上传并 load |
