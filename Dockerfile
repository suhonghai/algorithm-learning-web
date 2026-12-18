# ---------------------------------------------------------------------------
# 算法模式速学 —— 生产镜像
#
# 多阶段构建（与 customerService/erp-admin-frontend 同一套模式）：
#   builder: node:20-alpine 装依赖 + vite build，产物在 /app/dist
#   runner : nginx:stable-alpine 直接托管 dist，自带 SPA fallback
#
# 构建：docker build -t algo-learning-web:production .
# 运行：容器只 expose 80，不绑 host 端口，由外层 nginx（w11-erp-prod-nginx）
#       通过 w11-erp-prod-net 网络反代进来
# ---------------------------------------------------------------------------
FROM node:20-alpine AS builder

WORKDIR /app

# 先只拷依赖清单，命中 Docker 层缓存
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM nginx:stable-alpine

RUN rm -rf /usr/share/nginx/html/*
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
