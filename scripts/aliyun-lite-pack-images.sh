#!/usr/bin/env bash
# 在开发机构建并打包 lite 镜像（勿在 2G 服务器上执行）
#   bash scripts/aliyun-lite-pack-images.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${ROOT}"
mkdir -p dist
OUT="dist/silky-erp-lite-images.tar.gz"

echo "==> docker compose build (lite tags)"
docker compose -f docker-compose.yml -f docker-compose.lite.yml build

echo "==> docker save → ${OUT}"
docker save silky-erp/api:lite silky-erp/web:lite silky-erp/nginx:lite | gzip -c > "${OUT}"
ls -lh "${OUT}"
echo "上传到服务器后：gunzip -c ${OUT##*/} | docker load"
