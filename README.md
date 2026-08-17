# Production Monorepo

A production-ready TypeScript workspace built with Turborepo and pnpm. It contains a NestJS API, a React + Vite web client, compiled shared packages, centralized quality tooling, tests, CI, and container builds.

## Requirements

- Node.js 24 or newer
- Corepack (included with supported Node.js installations)
- Docker with Compose (optional)

## Quick start

```bash
corepack enable
pnpm install
pnpm dev
```

The web app runs at `http://localhost:5173`, the API at `http://localhost:3000/api/v1`, and Swagger UI at `http://localhost:3000/api/docs`. Vite proxies `/api` to the local API during development.

Copy environment examples before customizing local configuration:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
```

Environment files are intentionally package-local. Nest validates server variables at startup; Vite validates public `VITE_*` variables at module initialization. Never put secrets in `VITE_*` variables because Vite embeds them in browser assets.

## Workspace layout

```text
apps/
  api/                 NestJS API
  web/                 React + Vite client
packages/
  eslint-config/       Shared flat ESLint configurations
  prettier-config/     Shared formatting policy
  types/               Compiled cross-application contracts
  typescript-config/   Shared strict TypeScript configurations
  utils/               Compiled runtime utilities
```

Package versions are maintained in the pnpm catalog in `pnpm-workspace.yaml`. Internal dependencies always use the `workspace:*` protocol. Turbo builds upstream packages before their consumers and caches deterministic outputs.

## Commands

| Command          | Purpose                                          |
| ---------------- | ------------------------------------------------ |
| `pnpm dev`       | Start all applications and watch shared packages |
| `pnpm dev:api`   | Start the API dependency graph only              |
| `pnpm dev:web`   | Start the web dependency graph only              |
| `pnpm build`     | Build every package in dependency order          |
| `pnpm lint`      | Run ESLint across the workspace                  |
| `pnpm typecheck` | Run strict TypeScript checks                     |
| `pnpm test`      | Run unit and integration tests                   |
| `pnpm format`    | Format tracked source and configuration files    |
| `pnpm check`     | Run the complete local CI sequence               |
| `pnpm clean`     | Remove package build output                      |

Pass app-specific arguments with pnpm filters, for example:

```bash
pnpm --filter @repo/api test -- --watch
pnpm --filter @repo/web preview
```

## Production containers

Build and run the complete stack:

```bash
docker compose up --build
```

Open `http://localhost:8080`. Nginx serves immutable frontend assets, provides SPA fallback routing, and proxies `/api` to the API service. The API image uses `pnpm deploy` to contain only production dependencies and compiled workspace packages.

For a real deployment, disable Swagger when it should not be public, set explicit CORS origins, provide secrets through the target platform, terminate TLS at the ingress/load balancer, and attach any required persistence or observability services.

## Adding packages

Create packages under `packages/`, give them an `@repo/*` name, and add them with the workspace protocol:

```bash
pnpm --filter @repo/web add @repo/new-package@workspace:*
```

Add third-party versions to the root pnpm catalog, then reference them as `"catalog:"` from package manifests. This keeps dependency policy centralized without putting application dependencies in the root package.
