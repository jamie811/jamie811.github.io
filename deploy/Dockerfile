FROM node:24.24.0-bookworm-slim AS base
WORKDIR /app
RUN npm install --global npm@11.21.3 --no-audit --no-fund
COPY package.json package-lock.json .npmrc ./
COPY apps/admin/package.json apps/admin/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/publisher/package.json packages/publisher/package.json

FROM base AS build
RUN npm ci --workspace @blog/admin --workspace @blog/api --include-workspace-root=false --no-audit --no-fund
COPY tsconfig.packages.json ./
COPY apps/admin/ apps/admin/
COPY apps/web/site.config.mjs apps/web/site.config.mjs
COPY apps/api/ apps/api/
COPY packages/shared/src/ packages/shared/src/
RUN npm run build:admin

FROM base AS runtime-deps
RUN npm ci --omit=dev --workspace @blog/api --include-workspace-root=false --ignore-scripts --no-audit --no-fund

FROM node:24.24.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production ADMIN_BIND=0.0.0.0
LABEL org.opencontainers.image.source="https://github.com/jamie811/jamie811.github.io"
COPY --from=runtime-deps /app/ /app/
COPY --from=build /app/apps/admin/dist/ /app/apps/admin/dist/
COPY --from=build /app/apps/web/site.config.mjs /app/apps/web/site.config.mjs
COPY --from=build /app/packages/shared/src/ /app/packages/shared/src/
COPY --from=build /app/apps/api/dist/ /app/apps/api/dist/
RUN install -d -o node -g node -m 0700 /app/data
USER node
EXPOSE 3001
CMD ["node", "apps/api/dist/index.js"]
