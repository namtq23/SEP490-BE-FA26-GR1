# syntax=docker/dockerfile:1

# ---- deps: toàn bộ dependency (dùng để build và cho profile dev) ----
FROM node:22-alpine AS deps
WORKDIR /app
ENV SCARF_ANALYTICS=false
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- migrate: chạy migration + seed (service `migrate` trong docker-compose) ----
FROM deps AS migrate
COPY scripts ./scripts
COPY db ./db
CMD ["npm", "run", "db:migrate"]

# ---- build: biên dịch TypeScript → dist ----
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- prod-deps: chỉ dependency production ----
FROM node:22-alpine AS prod-deps
WORKDIR /app
ENV SCARF_ANALYTICS=false
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---- runtime: image chạy thật, user không phải root ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
CMD ["node", "dist/server.js"]
