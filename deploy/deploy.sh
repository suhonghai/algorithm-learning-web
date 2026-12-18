#!/usr/bin/env bash
#
# 算法学习站 — 一键构建 + 上传 + 重载 Nginx
#
# 用法:
#   DEPLOY_HOST=me@1.2.3.4 DEPLOY_PATH=/var/www/algorithm-site bash deploy/deploy.sh
#
# 前提（本地）:
#   node -v  &&  cd <本项目根目录> && npm install && npm run build
# 前提（服务器）:
#   nginx 已装，站点 root 目录已存在且属于部署用户
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$REPO_ROOT"

: "${DEPLOY_HOST:?请设置 DEPLOY_HOST，例如 me@1.2.3.4}"
: "${DEPLOY_PATH:?请设置 DEPLOY_PATH，例如 /var/www/algorithm-site}"

echo "==> 构建前端"
cd "$WEB_DIR"
[ -d node_modules ] || npm install
npm run build

DIST="$WEB_DIR/dist"
[ -d "$DIST" ] || { echo "构建产物不存在: $DIST" >&2; exit 1; }

echo "==> 上传到 $DEPLOY_HOST:$DEPLOY_PATH"
ssh "$DEPLOY_HOST" "mkdir -p '$DEPLOY_PATH'"

# 先传到临时目录再原子替换，避免上传中途站点处于半残状态
ssh "$DEPLOY_HOST" "rm -rf '$DEPLOY_PATH.new' && mkdir -p '$DEPLOY_PATH.new'"
rsync -az --delete "$DIST/" "$DEPLOY_HOST:$DEPLOY_PATH.new/"
ssh "$DEPLOY_HOST" "rm -rf '$DEPLOY_PATH.old' && mv '$DEPLOY_PATH' '$DEPLOY_PATH.old' && mv '$DEPLOY_PATH.new' '$DEPLOY_PATH' && rm -rf '$DEPLOY_PATH.old'"

echo "==> 重载 Nginx"
ssh "$DEPLOY_HOST" "sudo nginx -t && sudo nginx -s reload"

echo "==> 完成: http://$(ssh "$DEPLOY_HOST" 'hostname' 2>/dev/null || echo '你的域名')/"
