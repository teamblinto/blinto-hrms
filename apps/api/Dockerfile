# syntax=docker/dockerfile:1.19
# ----------------------------------------------------------------------------
# Production image for the NestJS API (@repo/api).
#
# Layout: deps -> build -> prune -> runner. Dependency installation is keyed on
# the manifests alone, so editing application source reuses the install layer
# instead of re-resolving the whole workspace.
#
# The final stage carries only the pruned production closure produced by
# `pnpm deploy --prod`: no pnpm, no compilers, no dev dependencies, no source.
# ----------------------------------------------------------------------------

ARG NODE_VERSION=24-alpine

# ---------------------------------------------------------------- base --------
FROM node:${NODE_VERSION} AS base

# CI=true keeps corepack from prompting when it fetches the pnpm version pinned
# by the root package.json's `packageManager` field.
ENV CI=true
RUN corepack enable
WORKDIR /workspace

# ---------------------------------------------------------------- deps --------
FROM base AS deps

# argon2 is a native addon and publishes no musl prebuild, so it is compiled
# here. These toolchains stay in this stage and never reach the runtime image.
RUN apk add --no-cache build-base python3

# Manifests only, so a source edit does not invalidate the install layer. Every
# workspace member is listed explicitly: a package added without a line here
# makes `--frozen-lockfile` fail at build time rather than drift silently.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json                   apps/api/
COPY apps/web/package.json                   apps/web/
COPY packages/eslint-config/package.json     packages/eslint-config/
COPY packages/prettier-config/package.json   packages/prettier-config/
COPY packages/types/package.json             packages/types/
COPY packages/typescript-config/package.json packages/typescript-config/
COPY packages/utils/package.json             packages/utils/

# A cache mount keeps the pnpm store warm across builds; --frozen-lockfile
# makes the resolution reproducible and fails loudly on a stale lockfile.
RUN --mount=type=cache,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

# --------------------------------------------------------------- build --------
FROM deps AS build

COPY . .
# `@repo/api...` builds the workspace dependencies (types, utils) first.
RUN pnpm --filter @repo/api... build

# --------------------------------------------------------------- prune --------
FROM build AS prune

# Resolves the workspace links into a real, production-only node_modules tree.
RUN pnpm --filter @repo/api deploy --prod --legacy /output/api \
    && rm -rf /output/api/node_modules/.cache

# Workspace packages are the exception: `deploy --legacy` leaves each one as a symlink
# back into /workspace, which the runner stage does not carry, so the link dangles. That
# was invisible while `@repo/types` was type-only and nothing ever required it at runtime;
# the moment it exported a value, the API died on its first `require`. Each link is
# replaced with a real copy of the built package (everything but its own node_modules,
# which holds only build tooling).
RUN set -eu; \
    for link in /output/api/node_modules/@repo/*; do \
      [ -L "$link" ] || continue; \
      target="$(readlink -f "$link")"; \
      rm "$link"; mkdir -p "$link"; \
      tar --exclude=./node_modules -C "$target" -cf - . | tar -C "$link" -xf -; \
    done; \
    node -e "require('/output/api/node_modules/@repo/types')"

# -------------------------------------------------------------- runner --------
FROM node:${NODE_VERSION} AS runner

# tini reaps zombies and forwards SIGTERM, so Nest's shutdown hooks actually run
# and a rolling deploy drains instead of being killed.
RUN apk add --no-cache tini

ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps \
    PORT=3000 \
    HOST=0.0.0.0

WORKDIR /app

# A fixed uid/gid, so ownership is predictable regardless of the host.
RUN addgroup -S -g 1001 app && adduser -S -u 1001 -G app app

# Owned by root and not writable by the runtime user: the application cannot
# rewrite its own code even if it is compromised.
COPY --from=prune --chown=root:root --chmod=0555 /output/api ./

USER 1001:1001
EXPOSE 3000

# Self-describing liveness probe. Compose and the deploy script both rely on it.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
    CMD wget --quiet --tries=1 --spider http://127.0.0.1:3000/api/v1/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
