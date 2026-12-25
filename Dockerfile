# Один образ: сервер и собранный клиент
FROM node:26-alpine AS base
RUN npm install -g pnpm@12.30.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
COPY packages/contracts/package.json packages/contracts/
COPY packages/engine/package.json packages/engine/
COPY packages/fair/package.json packages/fair/

FROM base AS web
RUN pnpm install --frozen-lockfile --filter '@domino/web...'
COPY tsconfig*.json ./
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter @domino/web build

FROM base
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN pnpm install --frozen-lockfile --prod --filter '@domino/server...'
COPY packages packages
COPY apps/server apps/server
COPY apps/ads apps/ads
COPY --from=web /app/apps/web/dist apps/web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/health/live || exit 1
CMD ["node", "apps/server/src/main.ts"]
