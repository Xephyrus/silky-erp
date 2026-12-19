#!/usr/bin/env bash
# 在阿里云轻量 Alibaba Cloud Linux 3（2C2G）上执行一次：swap + 目录
#   sudo bash deploy/aliyun/bootstrap-host.sh
set -euo pipefail

SWAP_MB="${SWAP_MB:-2048}"
SWAP_FILE="${SWAP_FILE:-/swapfile}"
APP_DIR="${APP_DIR:-/opt/silky-erp}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 执行：sudo bash $0" >&2
  exit 1
fi

echo "==> 应用目录 ${APP_DIR}"
mkdir -p "${APP_DIR}"

if ! swapon --show | grep -q .; then
  if [[ ! -f "${SWAP_FILE}" ]]; then
    echo "==> 创建 ${SWAP_MB}MB swap（2G 内存必备）"
    # fallocate 在部分云盘可用；失败则 dd
    if ! fallocate -l "${SWAP_MB}M" "${SWAP_FILE}" 2>/dev/null; then
      dd if=/dev/zero of="${SWAP_FILE}" bs=1M count="${SWAP_MB}" status=progress
    fi
    chmod 600 "${SWAP_FILE}"
    mkswap "${SWAP_FILE}"
  fi
  swapon "${SWAP_FILE}"
  if ! grep -q "${SWAP_FILE}" /etc/fstab; then
    echo "${SWAP_FILE} none swap sw 0 0" >> /etc/fstab
  fi
else
  echo "==> swap 已存在，跳过"
fi

free -h
swapon --show
echo "==> 完成。接下来：放入 .env.docker 与镜像，再 docker compose … up -d"
