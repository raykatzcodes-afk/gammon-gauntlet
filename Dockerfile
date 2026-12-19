# syntax=docker/dockerfile:1
# Two images from one build:
#   runtime   the backend (default target): the MES server, and with another command a
#             headless production line, the database failover controller or the analytics
#             loader. Node 24 runs the TypeScript directly.
#   frontend  the built game behind nginx, which passes /api to the backend.
#
#   docker build -t gammon-gauntlet .                         # the backend
#   docker build --target frontend -t gammon-gauntlet-web .   # the front end

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine AS frontend
COPY docker/frontend/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV BACKEND_URL=http://backend:8080
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY tools ./tools
COPY src/factory ./src/factory
COPY src/telemetry ./src/telemetry
# The running logs (game-*.jsonl, db-*.jsonl); docker-compose mounts the shared folder's logs here.
RUN mkdir -p /app/logs && chown node:node /app/logs
# More lookup threads than Node's four: a database node that is gone holds one for seconds each time its name is looked up.
ENV PORT=8080 HSMS_PORT=5000 LOG_DIR=/app/logs UV_THREADPOOL_SIZE=16
EXPOSE 8080 5000
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/main.ts"]
