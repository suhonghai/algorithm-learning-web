#!/usr/bin/env bash
#
# 算法模式速学 —— 一键部署到 w11-erp 栈（复用 customerService 的外层 nginx）
#
# 用法:
#   DEPLOY_HOST=ubuntu@182.254.244.242 bash deploy/deploy.sh
#   DEPLOY_HOST=ubuntu@182.254.244.242 bash deploy/deploy.sh --skip-reload
#
# 前提:
#   - 服务器 /opt/w11-erp 是 customerService 栈的落点(部署目录 ./algo-learning-web)
#   - customerService 栈的 docker-compose.prod.yml 里已声明 algo-learning-web 服务
#     (该改动在 customerService 仓库,不是本仓库)
#   - 外层 nginx(prod.conf)的裸域 server 已反代到 algo-learning-web:80
#
# 流程:
#   1. rsync 本仓库源码 → 服务器 /opt/w11-erp/algo-learning-web/
#   2. 服务器上在 w11-erp 栈内 build + up 该服务(共用 w11-erp-prod-nginx,不另起 nginx 容器)
#   3. nginx -t && nginx -s reload(校验外层反代配置)
#   4. 冒烟检查 https://suhhai.cn/
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
: "${DEPLOY_HOST:?请设置 DEPLOY_HOST，例如 ubuntu@182.254.244.242}"
: "${DEPLOY_PATH:=/opt/w11-erp/algo-learning-web}"
: "${COMPOSE_PROJECT:=w11-erp-prod}"
: "${STACK_DIR:=/opt/w11-erp}"
: "${SITE_URL:=https://suhhai.cn/}"

SKIP_RELOAD=0
[ "${1:-}" = "--skip-reload" ] && SKIP_RELOAD=1

SSH=(ssh -o BatchMode=yes "$DEPLOY_HOST")

echo "==> 同步源码到 $DEPLOY_HOST:$DEPLOY_PATH/"
rsync -az --delete \
  --exclude '.git' --exclude 'node_modules' --exclude 'dist' \
  --exclude '*.log' --exclude '.DS_Store' --exclude '.claude' \
  --exclude 'test' --exclude 'mobile-check.json' --exclude 'mobile-check-output' \
  "$REPO_ROOT/" "$DEPLOY_HOST:$DEPLOY_PATH/"

echo "==> 在 w11-erp 栈内构建并重启 algo-learning-web"
"${SSH[@]}" "cd '$STACK_DIR' && \
  docker compose --env-file .env.production \
    -f docker-compose.yml -f docker-compose.prod.yml \
    -p '$COMPOSE_PROJECT' build algo-learning-web && \
  docker compose --env-file .env.production \
    -f docker-compose.yml -f docker-compose.prod.yml \
    -p '$COMPOSE_PROJECT' up -d --no-deps algo-learning-web"

if [ "$SKIP_RELOAD" -eq 0 ]; then
  echo "==> 校验并重载外层 nginx"
  "${SSH[@]}" "docker exec '$COMPOSE_PROJECT-nginx' nginx -t && \
                docker exec '$COMPOSE_PROJECT-nginx' nginx -s reload"
fi

echo "==> 冒烟检查 $SITE_URL"
"${SSH[@]}" "docker exec '$COMPOSE_PROJECT-nginx' curl -sk -o /dev/null -w '%{http_code}' '$SITE_URL'"

echo
echo "==> 完成: $SITE_URL"
