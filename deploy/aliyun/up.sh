#!/usr/bin/env bash
# 服务器上启动（镜像已 load，.env.docker 已配好）
#   cd /opt/silky-erp && sudo bash deploy/aliyun/up.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "${ROOT}"

if [[ ! -f .env.docker ]]; then
  echo "缺少 .env.docker — 参考 deploy/aliyun/env.docker.lite.example" >&2
  exit 1
fi

if grep -q 'YOUR.PUBLIC.IP' .env.docker; then
  echo "请先把 .env.docker 里的 YOUR.PUBLIC.IP 换成公网 IP" >&2
  exit 1
fi

HTTP_PORT="$(grep -E '^SILKY_HTTP_PORT=' .env.docker | tail -n1 | cut -d= -f2- | tr -d '\r' || true)"
HTTP_PORT="${HTTP_PORT:-80}"

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.lite.yml --env-file .env.docker)

echo "==> 启动（--no-build，2G 机器禁止现场编译）"
"${COMPOSE[@]}" up -d --no-build
"${COMPOSE[@]}" ps

echo
echo "==> 健康检查 http://127.0.0.1:${HTTP_PORT}/api/v1/health"
if curl -fsS "http://127.0.0.1:${HTTP_PORT}/api/v1/health"; then
  echo
  echo "OK — 浏览器打开 http://<公网IP>:${HTTP_PORT}/ （端口 80 时可省略 :80）"
else
  echo
  echo "健康检查失败：docker compose … logs api --tail 80" >&2
  exit 1
fi
