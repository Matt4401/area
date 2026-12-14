# syntax=docker/dockerfile:1
# connector-template image: TypeScript build, then a production-only bundle made
# by `pnpm deploy`. Build context is the repository root (pnpm workspace): see
# this connector's compose.yaml.

# Keep in sync with .nvmrc.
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
COPY apps/connector-template/package.json apps/connector-template/
COPY packages/config/package.json packages/config/
COPY packages/connector-kit/package.json packages/connector-kit/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/messaging/package.json packages/messaging/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/vitest-config/package.json packages/vitest-config/
# --ignore-scripts: the root `prepare` runs lefthook (git hooks), and the image has no git.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@area/connector-template..."

COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter "@area/connector-template..." build \
    && pnpm --filter @area/connector-template deploy --prod --ignore-scripts /out

FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
# Read by dist/migrate.js (the *-migrate service): SQL is not compiled.
COPY --from=build /out/src/db/migrations ./src/db/migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=2s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
# The connector-template-migrate service runs the same image with `node dist/migrate.js`.
CMD ["node", "dist/main.js"]
