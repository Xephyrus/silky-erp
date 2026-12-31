# 运维笔记：Windows 开发机 → Linux 轻量服务器部署

> 通用经验，适用于本项目以及后续类似的全栈 Docker Compose 项目。
> 不记录真实 IP、账号、密码、Token、数据库连接串或 `.env` 内容。
> 本项目的具体命令见 [DEPLOYMENT_ALIYUN_LITE.md](./DEPLOYMENT_ALIYUN_LITE.md)。

## 0. 五分钟排障顺序

遇到部署失败时，按以下顺序定位，不要先猜：

1. **上传阶段失败**：看 PowerShell 报错里的本地路径/远端路径，确认是 SSH/SCP 还是脚本本身。
2. **远端 shell 报错**：看第一个错误行，优先检查 CRLF、BOM、权限和 shell 解释器。
3. **容器 unhealthy / restarting**：`docker compose ps` 后直接看目标服务日志，不要只看 `up.sh` 的健康检查结果。
4. **健康检查通过但登录失败**：区分数据库连接、用户数据、密码/租户错误；看 API 启动日志里的 SeedService / Warmup 输出。
5. **配置改了但容器行为没变**：确认是 `restart` 还是 `--force-recreate`，环境变量只在创建容器时注入。

---

## 1. Windows → Linux：最常见的换行和路径坑

### 1.1 CRLF 会让 bash 在 `set -euo pipefail` 处直接失败

Windows 上工作区文件可能是 CRLF。远端 bash 会把 `pipefail\r` 当成非法选项，典型报错：

```text
: invalid option name
line 4: set: pipefail
```

处理方式：

- 仓库增加 `.gitattributes`：

  ```gitattributes
  *.sh text eol=lf
  ```

- 部署脚本在 **SCP 上传前**，把所有文本上传内容统一转成 LF：
  - `.sh`、`.yml`、`.yaml`、`.env*`、`.example` 等文本文件
  - 镜像包 `.tar` / `.tar.gz` 必须跳过，不能改写二进制
- 不要只修一个 `up.sh`。`bootstrap-host.sh` 等同批上传的脚本也可能已经失败，只是外层用了 `-AllowFail` 或错误被吞掉。

### 1.2 不要用 Windows 的 `Split-Path` 处理远端 POSIX 路径

PowerShell 会把：

```text
/opt/app/docker-compose.yml
```

当作 Windows 路径，`Split-Path -Parent` 的结果可能变成：

```text
\opt\app
```

随后 `scp` 可能生成 `optapp` 之类的错误路径。典型报错：

```text
scp: optapp: No such file or directory
```

正确做法是写专用的远端路径拆分函数：

```powershell
$normalized = $Path.Replace('\', '/')
$index = $normalized.LastIndexOf('/')
# 目录 = $normalized.Substring(0, $index)
# 文件名 = $normalized.Substring($index + 1)
```

同时规范远端根目录：

- 确保以 `/` 开头
- 去掉末尾多余的 `/`
- 拼接统一使用 `/`

### 1.3 Posh-SSH 的 Host key 警告

```text
Warning: Host key for <IP> is not being verified since the Force switch was used.
```

- 这是**安全警告**，不是 SCP 失败的原因。
- 含义是脚本用了 `-AcceptKey` / 自动接受主机密钥，跳过了 known_hosts 校验。
- 真正部署前建议从可信渠道核对服务器指纹，再写入已知主机；生产环境应固定 host key。
- 演示/临时环境可以使用 `-AcceptKey`，但要在笔记中明确这是有中间人风险的便利开关。

---

## 2. Docker Compose 与 `.env` 的隐蔽问题

### 2.1 `$` 被 Compose 当变量插值

`env_file` / `--env-file` 读入的某些值中如果包含 `$`，Compose 可能把它当变量引用并替换成空字符串，还会出现：

```text
The "SomePartOfSecret" variable is not set. Defaulting to a blank string.
```

典型场景：`JWT_SECRET`、数据库密码、带 `$` 的第三方密钥。

处理方式：

- Compose 即使未传 `--env-file`，也会自动读取项目根目录的 `.env`；其中**未参与 compose 插值**的键（例如本次的 `ALIYUN_SSH_PASSWORD`）只要值里有 `$m`，同样可能出现 `The "m" variable is not set` 警告。用单引号包住该值；生成 `.env.docker` 时也按下面规则保护。
- 生成 `.env.docker` 时，对含 `$` 或引号的值做保护
- Docker Compose 的 `env_file` 中，**单引号值按字面量处理**，不进行变量插值：

  ```dotenv
  JWT_SECRET='literal$value'
  ```

- 不要简单把 `$` 改成 `$$` 后认为所有场景都会还原成一个 `$`；不同 Compose 输入位置行为不同。最稳妥的是：上传前用单引号，或者通过实际容器内环境变量验证。
- 验证时不要打印密钥本身，只打印长度、哈希或包含关系：

  ```bash
  docker compose config >/dev/null   # 看是否还有 warning
  # 在容器内只输出 boolean / length / sha256，不要输出 secret
  ```

### 2.2 环境变量改了，容器却没变

- `docker compose up -d` 在 Compose 配置未变时，可能不会因 `.env.docker` 内容变化而自动重建容器。
- `docker compose restart` 不会重新读取新的 `env_file`。
- 修改环境变量后，用**重建**：

  ```bash
  docker compose -f docker-compose.yml -f docker-compose.lite.yml \
    --env-file .env.docker up -d --force-recreate api
  ```

- 只重建受影响的服务；不要因为改了一个 API 环境变量就重启整个数据库或无关服务。

---

## 3. 轻量镜像与 Node/PNPM 入口脚本

### 3.1 pnpm 依赖不是扁平放在 `/app/node_modules`

pnpm 会把包的依赖链接到对应 workspace 的 `node_modules`，例如：

```text
/app/apps/api/node_modules/@swc-node/register
```

如果从 `/app` 根目录执行：

```bash
node --import @swc-node/register/esm-register ...
```

Node 可能找不到该包，报：

```text
ERR_MODULE_NOT_FOUND: Cannot find package '@swc-node/register' imported from /app/
```

修复原则：

- 在依赖所属 workspace 目录（如 `/app/apps/api`）运行 Node，或
- 先解析到绝对路径再传入 `--import`

### 3.2 入口脚本必须同时考虑迁移和启动的工作目录

本项目之前的入口脚本先在 `/app` 下执行迁移，再 `cd /app/apps/api` 启动 API；迁移阶段的 `--import` 因此解析失败。

修正模式：

```sh
cd /app/apps/api
node --import @swc-node/register/esm-register "$TYPEORM_CLI" migration:run -d ...
exec node --import @swc-node/register/esm-register src/main.ts
```

### 3.3 已上传镜像的紧急修复：挂载入口脚本

如果镜像已上传且不想重新打包，可以：

```yaml
services:
  api:
    image: app/api:lite
    volumes:
      - ./scripts/api-entrypoint.sh:/app/scripts/api-entrypoint.sh:ro
```

前提：

- 入口脚本也在宿主机上，并被上传/更新
- 宿主机文件有执行权限
- 文件使用 LF 换行
- 后续更新镜像时应把同一修复打进镜像，不要让挂载成为永久补丁

---

## 4. 容器 unhealthy 的排查

### 4.1 标准命令

```bash
cd /opt/app

docker compose -f docker-compose.yml -f docker-compose.lite.yml \
  --env-file .env.docker ps

docker logs <api-container> --tail 160 2>&1

docker compose -f docker-compose.yml -f docker-compose.lite.yml \
  --env-file .env.docker up -d --no-build
```

### 4.2 本次遇到的真实故障模式

| 现象                                        | 根因                                                                 | 修复                                                    |
| ------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------- |
| `set: pipefail` 非法选项                    | Windows 上传的 `.sh` 是 CRLF                                         | 仓库转 LF + 上传前统一文本规范化                        |
| `scp: optapp: No such file or directory`    | `Split-Path` 把远端 `/opt/app` 转成 `\opt\app`                       | 使用 POSIX 路径拆分/拼接函数                            |
| `Cannot find package '@swc-node/register'`  | Node 从 `/app` 运行，但 pnpm 依赖链接在 `/app/apps/api/node_modules` | 在 `apps/api` 目录运行迁移和启动，或改挂载修正入口      |
| 日志提示变量未设置、密钥异常                | `.env` 值包含 `$`，Compose 进行插值                                  | 单引号保护、重新生成 env、强制重建容器                  |
| `/api/v1/health` 通过但登录 401 / 0 tenants | 生产默认不创建用户，需显式 bootstrap 或 demo seed                    | 配置 `BOOTSTRAP_ADMIN_*`，演示环境才用 `SEED_DEMO=true` |

### 4.3 日志脱敏

读取远端日志、SSH 命令结果、Compose 输出时，先对以下内容做脱敏：

- `DATABASE_URL`
- `postgresql://...` / `postgres://...`
- `JWT_SECRET`
- `BOOTSTRAP_ADMIN_PASSWORD`
- `*_PASSWORD` / `*_SECRET` / `*_TOKEN`
- Authorization bearer token

只打印状态、长度、哈希或布尔结果，不把完整 secret 贴到对话或文档中。

---

## 5. 首次登录：用户数据到底有没有写入

### 5.1 先看启动日志

API 启动日志中查找：

```text
[SeedService] ...
[ReferenceDataWarmupService] Reference caches warmed for N tenant(s)
```

常见情况：

- `SEED_DEMO=false and no BOOTSTRAP_ADMIN_* — synced permissions only`
- `Reference caches warmed for 0 tenant(s)`
- 健康检查正常，但登录必然 401：数据库连通、权限表有同步，但没有租户/管理员。

### 5.2 两条互斥路径

#### 方案 A：正式/长期环境推荐 Bootstrap

在本地 `.env`（或部署机的环境配置中）设置：

```env
BOOTSTRAP_ADMIN_EMAIL=admin@example.com
BOOTSTRAP_ADMIN_PASSWORD=<至少 8 位强密码>
BOOTSTRAP_TENANT_SLUG=demo
```

约束：

- 邮箱必须合法
- 密码至少 8 位
- 邮箱和密码必须成对出现
- `tenantSlug` 要与登录表单/API 请求一致，否则会找不到租户

修改后需要重新生成/上传 env，并**重建 API 容器**，不能只 `restart`。

启动日志应出现类似：

```text
Created bootstrap tenant (demo)
Created bootstrap admin ...
```

#### 方案 B：演示项目可以启用 demo seed

```env
SEED_DEMO=true
```

- 会自动创建 demo 租户、admin、viewer、仓库、组织、假期政策等种子数据
- 仅适用于演示/内网测试环境
- 公网环境请勿长期保留默认演示密码
- 如果生产安全默认是 `SEED_DEMO=false`，这是正确设计，不是 bug

### 5.3 登录验证

不要只看健康检查：

```bash
curl -i -X POST http://<SERVER_IP>/api/v1/auth/login \
  -H 'content-type: application/json' \
  --data '{"email":"<EMAIL>","password":"<PASSWORD>","tenantSlug":"<SLUG>"}'
```

成功应为 `200` 或 `201`，并返回 access/refresh token。随后：

```bash
curl -H "authorization: Bearer <TOKEN>" http://<SERVER_IP>/api/v1/auth/me
```

验证邮箱、租户、角色和权限数量，再访问 `/dashboard/summary` 等受保护接口。

---

## 6. 两种重新部署模式

### 6.1 完整部署（含镜像）

```powershell
pwsh -File scripts/aliyun-lite-upload.ps1
```

流程：本机打包 → 上传镜像和文本 → 远端 load → bootstrap → up → 健康检查。

上传前脚本会用 `tar` 校验归档是有效的 docker save 包（包含 `manifest.json`），同时支持 `.tar.gz` 与未压缩 `.tar`。不要对 `.tar` 执行 `tar -czf` 再包一层（会得到“tar 里套 tar”，远端 `docker load` 报 `dist/json: no such file or directory`）。

### 6.2 只更新文本配置（不重传镜像）

当镜像已经在远端且只改了脚本、Compose、env 时：

```powershell
pwsh -File scripts/aliyun-lite-upload.ps1 -SkipImageUpload -SkipLoadImages
```

- 只上传 `docker-compose*.yml`、`deploy/aliyun/*`、`scripts/api-entrypoint.sh`、生成的 `.env.docker`
- 不要求本地存在镜像归档
- 不执行 `docker load`
- 仍然执行 bootstrap 与 `up.sh`

如果改了 env 或 compose 里的容器配置，确认容器被重建（`up -d` 输出出现 `Recreate`），必要时显式：

```bash
docker compose -f docker-compose.yml -f docker-compose.lite.yml \
  --env-file .env.docker up -d --force-recreate api
```

### 6.3 关键验证清单

- [ ] 公网 `/api/v1/health` 返回 `status=ok`
- [ ] 公网首页返回 `200`
- [ ] API 容器 `Up (healthy)`
- [ ] Web / Nginx 容器 `Up`
- [ ] API 启动日志无 error/exception
- [ ] 登录接口返回 token
- [ ] `/auth/me` 显示预期租户、角色和权限
- [ ] 受保护接口（如 dashboard）可用

---

## 7. 通用部署检查清单

部署前：

- [ ] `.env` 只存在本地，已被 `.gitignore` 忽略
- [ ] 不把 `.env` 或生成物 `.env.docker*` 提交到 Git
- [ ] 脚本是 LF 换行（Windows 工作区尤其注意）
- [ ] 文本上传统一 LF，二进制归档跳过
- [ ] 远端目录是 POSIX 路径，统一用 `/` 而非 Windows `\`
- [ ] 需要认证的环境已配置 bootstrap 或明确选择 demo seed
- [ ] 公网 IP 的 CORS_ORIGIN / WEB_URL 与浏览器实际地址一致（含/不含端口）

部署后：

- [ ] 检查远端的 `docker compose ps`，不要只看上传脚本 exit code
- [ ] 健康检查只证明 API 存活，不证明有用户数据
- [ ] 用真实 API 登录并拉 `/auth/me`，验证租户、角色、权限
- [ ] 观察首次启动内存，2G 机器确认 swap 生效
- [ ] 日志中不输出数据库密码、JWT secret、bootstrap password 或 token

---

## 8. 本项目相关文件

| 文件                                               | 作用                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| `scripts/aliyun-lite-upload.ps1`                   | Windows 开发机上传、归档格式校验、路径修复、文本 LF 规范化、env 生成、可选跳过镜像 |
| `scripts/api-entrypoint.sh`                        | API 容器入口：迁移 + 启动，修正 workspace 依赖解析                   |
| `docker-compose.yml` / `docker-compose.lite.yml`   | 服务定义与轻量资源限制                                               |
| `deploy/aliyun/up.sh`                              | 远端 `--no-build` 启动和健康检查                                     |
| `deploy/aliyun/bootstrap-host.sh`                  | 远端 swap/目录准备                                                   |
| `deploy/api/Dockerfile`                            | API 镜像构建（生产入口应保持与入口脚本同步）                         |
| `docs/DEPLOYMENT_ALIYUN_LITE.md`                   | 本项目阿里云轻量机完整部署步骤                                       |
| `netlify.toml` / `apps/web/netlify.toml`           | Netlify 同源 `/api/*` → 阿里云 Nginx 80 代理                         |
| `apps/web/src/lib/api/`（`client.ts` / `auth.ts`） | API base 解析与登录健康检查（最多 3 次）                             |

---

## 9. Netlify 前端 + 阿里云 HTTP 后端

当前端托管在 Netlify（HTTPS），而后端只有 `http://<SERVER_IP>`（80 端口）时：

- **不要让浏览器直接请求 HTTP 后端**：HTTPS 页面调用 HTTP 接口会被 mixed-content 拦截。
- **不需要开放后端 3333/3000**：Nginx 已经监听 80，对外只暴露 80 足够。
- **不需要重建/重传镜像**：只要 Netlify 代理规则和前端 API base 更新即可。
- 在 Netlify 配置同源代理（仓库根或 base 目录的 `netlify.toml`）：

  ```toml
  [[redirects]]
    from = "/api/*"
    to = "http://<SERVER_IP>/api/:splat"
    status = 200
    force = true
  ```

- 前端在非 localhost 的 HTTPS 页面默认使用同源 `/api/v1`，由 Netlify 代理到后端 80；本地开发仍可用 `http://localhost:3333/api/v1`。
- 登录前 `/health/ready` 最多尝试 **3 次**，每次请求 2.5 秒超时，间隔 750ms；不要使用无限 `while` 轮询。
- 代理成功后，浏览器看到的 API 与页面同源；后端 CORS 配置不再是浏览器侧的必要条件（但后端仍需能响应来自 Netlify 代理的请求）。
- 验证时除了 Netlify 页面，还应从浏览器 DevTools/Network 确认 `/api/v1/health/ready` 最多 3 次，并检查 `/api/v1/auth/login` 的状态码。
