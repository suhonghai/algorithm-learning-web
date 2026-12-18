# 部署说明 —— 算法模式速学

本站是纯静态 Vue3 + Vite 站点（hash 路由），**没有后端**。它不单独部署，
而是挂在 customerService 的 `w11-erp` Docker Compose 栈里，**共用外层 nginx 容器**。

## 架构

```
浏览器 https://suhhai.cn/          ← 裸域证书（Let's Encrypt，certbot 容器自动续期）
        │
        ▼
w11-erp-prod-nginx (80/443)        ← customerService 的外层 nginx，不另起容器
        │  proxy_pass http://algo-learning-web:80
        ▼
w11-erp-prod-algo-learning-web     ← 本项目容器：nginx:stable-alpine 托管 vite 的 dist/
```

- 服务定义在 **customerService 仓库**的 `docker-compose.prod.yml`（`algo-learning-web` 服务）
- 外层反代规则在 **customerService 仓库**的 `deploy/nginx/prod.conf`（裸域 server 的兜底 `location /`）
- 本仓库提供的是 `Dockerfile`（多阶段：node 构建 → nginx 托管）+ `nginx.conf`（容器内 SPA 配置）

## 日常更新

```bash
DEPLOY_HOST=ubuntu@182.254.244.242 bash deploy/deploy.sh
```

脚本做四件事：rsync 源码 → 栈内 build/up 该服务 → `nginx -t && nginx -s reload` → 冒烟检查。

改了外层 nginx 规则（`prod.conf`）时，需要先在 **customerService 仓库**提交并同步到服务器，
再跑上面的脚本；只改本仓库的代码不需要动 nginx。

## 目录约定

| 位置 | 内容 |
|---|---|
| 服务器 `/opt/w11-erp/algo-learning-web/` | 本仓库源码（rsync 落点，非 git 仓库） |
| 镜像 | `algo-learning-web:production` |
| 容器 | `w11-erp-prod-algo-learning-web`（`${COMPOSE_PROJECT_NAME}-algo-learning-web`） |
| 网络 | `w11-erp-prod-net`（外层 nginx 同网络，用容器名/服务名互相解析） |

## 注意事项

- 容器**不绑 host 端口**（只 `expose: 80`），与栈内其它服务一致；对外入口只有 nginx 的 80/443。
- 站点用 hash 路由（`/#/pattern/xxx`），所以挂在裸域根路径不需要任何 rewrite，
  也不需要改 vite 的 `base`。
- `/babyTao/` 路径仍反代到兄弟项目 baobaotao，未受影响。
- 裸域 `location /` 从 404 改成了反代，**根路径现在是本站**；`/babyTao/` 优先级更长，仍然命中 baobaotao。
