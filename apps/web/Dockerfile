# syntax=docker/dockerfile:1.19
# ----------------------------------------------------------------------------
# Production image for the React SPA (@repo/web).
#
# Vite inlines every VITE_* value at build time, so the API URL, application
# name and Google client ID are build arguments rather than runtime environment.
# Changing one of them requires a new image, which is why they are recorded in
# the image tag's provenance rather than injected on the server.
#
# The runtime stage is nginx-unprivileged: it listens on 8080 and runs as uid
# 101 out of the box, so no capability to bind a privileged port is needed.
# ----------------------------------------------------------------------------

ARG NODE_VERSION=24-alpine
ARG NGINX_VERSION=1.29-alpine

# ---------------------------------------------------------------- deps --------
FROM node:${NODE_VERSION} AS deps

ENV CI=true
RUN corepack enable
WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json                   apps/api/
COPY apps/web/package.json                   apps/web/
COPY packages/eslint-config/package.json     packages/eslint-config/
COPY packages/prettier-config/package.json   packages/prettier-config/
COPY packages/types/package.json             packages/types/
COPY packages/typescript-config/package.json packages/typescript-config/
COPY packages/utils/package.json             packages/utils/

RUN --mount=type=cache,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

# --------------------------------------------------------------- build --------
FROM deps AS build

COPY . .

# Empty VITE_API_URL means "same origin", which is correct behind the reverse
# proxy that serves the SPA and the API from one hostname.
ARG VITE_API_URL=""
ARG VITE_APP_NAME="Blinto HRMS"
# Public OAuth client identifier, not a secret. Blank hides the Google button.
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_API_URL=${VITE_API_URL} \
    VITE_APP_NAME=${VITE_APP_NAME} \
    VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}

RUN pnpm --filter @repo/web... build

# -------------------------------------------------------------- runner --------
FROM nginxinc/nginx-unprivileged:${NGINX_VERSION} AS runner

# Back to root only to lay down the config, then straight back to the image's
# unprivileged default user.
USER root
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
# Validate the config at build time so a typo fails the pipeline rather than
# crash-looping in production. `nginx -t` runs as root here and leaves behind a
# root-owned /tmp/nginx.pid, which the unprivileged runtime user could not then
# write -- so it is removed in the same layer that created it.
RUN nginx -t && rm -f /tmp/nginx.pid
COPY --from=build --chown=root:root /workspace/apps/web/dist /usr/share/nginx/html
USER 101

EXPOSE 8080

# Probes this container only, so an API outage does not mark the SPA unhealthy
# and trigger a pointless restart.
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
    CMD wget --quiet --tries=1 --spider http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
