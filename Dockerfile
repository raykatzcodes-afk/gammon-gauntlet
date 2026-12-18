# syntax=docker/dockerfile:1
# One image for both roles: the MES server (default) and a headless production
# line (`node tools/line.ts`). Node 24 runs the TypeScript directly.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY tools ./tools
COPY src/factory ./src/factory
COPY src/telemetry ./src/telemetry
# The running log (game-YYYY-MM-DD.jsonl); docker-compose mounts ./logs here.
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV PORT=8080 HSMS_PORT=5000 STATIC_DIR=dist LOG_DIR=/app/logs
EXPOSE 8080 5000
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/main.ts"]
