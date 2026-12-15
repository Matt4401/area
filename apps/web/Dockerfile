# syntax=docker/dockerfile:1
# Web client image: Vite build, then static files served by unprivileged nginx.
# Build context is the repository root (pnpm workspace): see compose.yaml.

# Keep in sync with .nvmrc (checked by scripts/compose-smoke.sh).
ARG NODE_VERSION=26
ARG NGINX_VERSION=1.31.7

FROM node:${NODE_VERSION}-alpine AS build
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    CI=true
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /repo

# Node 25+ no longer ships corepack: install the pnpm version pinned in package.json.
COPY package.json ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"

# Install from the manifests only, so this layer stays cached until a
# dependency changes. (No `pnpm fetch` + `--offline`: pnpm's supply-chain
# check needs registry metadata that the offline store does not keep.)
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# Patched dependencies (pnpm-workspace.yaml) must exist before install.
COPY patches/ patches/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/vitest-config/package.json packages/vitest-config/
# --ignore-scripts: the root `prepare` runs lefthook (git hooks), and the image has no git.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@area/web..."

COPY . .
RUN pnpm --filter @area/contracts build && pnpm --filter @area/ui build && pnpm --filter @area/web build

FROM nginxinc/nginx-unprivileged:${NGINX_VERSION}-alpine AS runtime
COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
