# syntax=docker/dockerfile:1
# Core server image: build the workspace packages and core, then ship only the
# production dependencies. Build context is the repository root (pnpm workspace):
# see compose.yaml.

# Keep in sync with .nvmrc (checked by scripts/compose-smoke.sh).
ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-alpine AS build
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    CI=true
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /repo

# Node 25+ no longer ships corepack: install the pnpm version pinned in package.json.
COPY package.json ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"

# Install from the manifests only, so this layer stays cached until a dependency changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# Patched dependencies (pnpm-workspace.yaml) must exist before install.
COPY patches/ patches/
COPY apps/core/package.json apps/core/
COPY packages/auth-kit/package.json packages/auth-kit/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/messaging/package.json packages/messaging/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/vitest-config/package.json packages/vitest-config/
# --ignore-scripts: the root `prepare` runs lefthook (git hooks), and the image has no git.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@area/core..."

COPY . .
# The runtime entry of the workspace packages is dist: build them before core.
RUN pnpm --filter @area/contracts --filter @area/config --filter @area/db --filter @area/auth-kit build \
    && pnpm --filter @area/messaging build \
    && pnpm --filter @area/core build \
    && pnpm --filter @area/core deploy --legacy --prod /out

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 3000
# Readiness (SYS-HEALTH): unhealthy while PostgreSQL, RabbitMQ or the scheduler is down, so
# Traefik stops routing to it. /api/ping stays the liveness check.
HEALTHCHECK --interval=10s --timeout=2s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
# `core-migrate` runs `node dist/migrate.js` from this image; the migrations stay under src/.
CMD ["node", "dist/main.js"]
