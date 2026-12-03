# Blinto HRMS

Blinto's internal HR system: attendance (clock in/out, corrections, office time, monthly
awards), leave (requests, line-manager and HR/Admin/Owner approval, balances, leave rules),
team members and department leads, a company calendar, notifications and dashboards.

V2 is a rewrite that implements the approved prototype screen for screen. The implementation
spec is [`docs/v2/SPEC.md`](docs/v2/SPEC.md); production deployment is described in
[`deploy/README.md`](deploy/README.md).

## Requirements

- Node.js 24 or newer, with Corepack
- PostgreSQL 18 (local install, or the `postgres` service in `compose.yaml`)
- Docker with Compose (optional)

## Quick start

```bash
corepack enable
pnpm install
cp apps/api/.env.example apps/api/.env      # PowerShell: Copy-Item
cp apps/web/.env.example apps/web/.env
docker compose up -d postgres               # or point DB_* at your own server
pnpm --filter @repo/api migration:run
pnpm dev
```

The web app runs at `http://localhost:5173` (Vite proxies `/api` to the API), the API at
`http://localhost:3000/api/v1`, and Swagger UI at `http://localhost:3000/api/docs` when
`SWAGGER_ENABLED=true`.

Generate a real `JWT_ACCESS_SECRET` for `apps/api/.env`:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Nest validates server variables at startup; Vite validates public `VITE_*` variables when the
bundle loads. Never put secrets in `VITE_*` variables: Vite embeds them in browser assets.

## Database

The schema is owned by hand-written migrations in `apps/api/src/database/migrations`
(`DB_SYNCHRONIZE` must stay false; production refuses it). The V2 migrations convert a V1
database in place; V1 tables V2 no longer uses stay untouched until the contract migration in
`apps/api/src/database/migrations-contract` (not registered; it moves them to schema
`archive_v1` in a later release).

| Command (`pnpm --filter @repo/api …`) | Purpose                                                                |
| ------------------------------------- | ---------------------------------------------------------------------- |
| `migration:run` / `migration:revert`  | Apply / revert migrations                                              |
| `db:seed`                             | First administrator on an empty database (`SEED_ADMIN_EMAIL/PASSWORD`) |
| `db:seed-demo`                        | Fictional demo organisation (`DEMO_PASSWORD`; refused in production)   |
| `exec tsx scripts/<name>.ts …`        | Admin scripts: `set-password`, `set-role`, `suspend-member`,           |
|                                       | `add-department`, `load-holidays`, `create-api-key`, `revoke-api-key`  |

## Sign-in and access

People sign in with Google or email and password. Sign-in issues a short-lived access JWT and
a rotating refresh token in `httpOnly` cookies. Roles are `OWNER`, `ADMIN`, `HR` and
`EMPLOYEE`; a department lead is an employee who leads a department. What each person may see
and do is decided by the policy functions in `packages/domain/src/policy.ts`, used by both the
API and the web app. Every route requires a session unless marked `@Public()`.

Other systems read the monthly scores with an API key (`Authorization: Bearer hrms_ak_…`),
created with `scripts/create-api-key.ts`; the server keeps only its SHA-256:

- `GET /api/v1/attendance/scores?month=YYYY-MM` (scope `attendance:read:any`)
- `GET /api/v1/leave/scores?month=YYYY-MM` (scope `leave:read:any`)

## Workspace layout

```text
apps/
  api/                 NestJS API (TypeORM, PostgreSQL)
  web/                 React + Vite client (prototype CSS, React Query, react-hook-form)
packages/
  domain/              Business rules shared by API and web (time, policy, attendance, leave)
  types/               API contracts
  utils/               Small runtime helpers
  eslint-config/       Shared flat ESLint configurations
  prettier-config/     Shared formatting policy
  typescript-config/   Shared strict TypeScript configurations
```

Package versions live in the pnpm catalog in `pnpm-workspace.yaml`; internal dependencies use
`workspace:*`. Turbo builds upstream packages before their consumers.

## Commands

| Command          | Purpose                                                    |
| ---------------- | ---------------------------------------------------------- |
| `pnpm dev`       | Start all applications and watch shared packages           |
| `pnpm build`     | Build every package in dependency order                    |
| `pnpm lint`      | Run ESLint across the workspace                            |
| `pnpm typecheck` | Run strict TypeScript checks                               |
| `pnpm test`      | Run unit tests                                             |
| `pnpm test:it`   | API integration tests against Postgres (`IT_DATABASE_URL`) |
| `pnpm format`    | Format with Prettier                                       |
| `pnpm check`     | Format check, lint, typecheck, test and build              |

## Containers

```bash
JWT_ACCESS_SECRET=$(node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))") docker compose up --build
```

Open `http://localhost:8080`. Nginx serves the web build and proxies `/api` to the API. A
one-shot `migrate` job applies migrations before the API starts (and seeds the first
administrator when `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are exported). Production
needs `FILES_DRIVER=r2` with a private Cloudflare R2 bucket, `COOKIE_SECURE=true` and a real
`JWT_ACCESS_SECRET`; see [`deploy/README.md`](deploy/README.md).
