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

## Database and first sign-in

The API needs PostgreSQL. Point it at a local installation through `apps/api/.env`:

```ini
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your-password
DB_DATABASE=blinto_hrms
DB_SYNCHRONIZE=true
```

Create the database once, then start the API and seed the first administrator:

```bash
createdb -U postgres blinto_hrms          # or: psql -U postgres -c "CREATE DATABASE blinto_hrms"
pnpm --filter @repo/api db:seed
```

Persistence uses TypeORM. Entity classes under `apps/api/src/database/entities` are the
schema: with `DB_SYNCHRONIZE=true` the API derives the tables from them on boot, so
adding a column means adding a property. That convenience is refused in production --
configuration validation fails if `DB_SYNCHRONIZE` is true while `NODE_ENV=production`
-- because an automatic `ALTER` nobody reviewed can drop a column.

Generate a real signing secret before starting the API, and put it in `apps/api/.env`:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Public registration always creates an `EMPLOYEE`, so the seed script is the only way the
first `ADMIN` comes into existence. Leave `SEED_ADMIN_PASSWORD` unset and the script
generates one and prints it once.

| Command   | Purpose                                          |
| --------- | ------------------------------------------------ |
| `db:sync` | Apply the entity definitions to the database     |
| `db:seed` | Provision the initial administrator (idempotent) |

## Authentication and authorization

Roles are `ADMIN`, `HR`, and `EMPLOYEE`. Sign-in issues a short-lived access JWT plus a
rotating opaque refresh token, both delivered as `httpOnly` cookies; an
`Authorization: Bearer` header is also accepted so Swagger and service clients work.
Replaying an already-rotated refresh token is treated as theft and ends every session
descended from that login.

| Method | Path                | Access                     |
| ------ | ------------------- | -------------------------- |
| POST   | `/auth/register`    | Public (always `EMPLOYEE`) |
| POST   | `/auth/login`       | Public                     |
| POST   | `/auth/refresh`     | Refresh cookie             |
| POST   | `/auth/logout`      | Refresh cookie             |
| POST   | `/auth/logout-all`  | Authenticated              |
| GET    | `/auth/me`          | Authenticated              |
| GET    | `/users`            | `ADMIN`, `HR`              |
| GET    | `/users/:id`        | Self, or `ADMIN`/`HR`      |
| PATCH  | `/users/:id/role`   | `ADMIN`                    |
| PATCH  | `/users/:id/status` | `ADMIN`                    |
| GET    | `/api-keys`         | `api-key:manage`           |
| POST   | `/api-keys`         | `api-key:manage`           |
| DELETE | `/api-keys/:id`     | `api-key:manage`           |

**Every route is protected by default.** Authentication and the two authorization guards
are registered globally, so a new endpoint requires a valid session unless it is
explicitly marked `@Public()`. Authorize new endpoints with capabilities rather than
roles:

```ts
@Get('reports')
@Permissions(Permission.USER_LIST)
findReports(@CurrentUser() user: RequestUser) {}
```

Permissions are defined in `src/modules/rbac/permission.ts` and mapped to roles in
`role-permissions.ts`. Granting an existing capability to another role is a one-line
change there, and no endpoint needs touching.

The design and its trade-offs are recorded in
[`docs/superpowers/specs/2026-08-17-auth-rbac-design.md`](docs/superpowers/specs/2026-08-17-auth-rbac-design.md).
That document predates the move from Prisma to TypeORM; its authorization reasoning still
holds, but the persistence snippets no longer match the code.

## API keys for other systems

Another system that needs to read from HRMS -- a performance system pulling the monthly
attendance and leave scores, say -- gets an **API key** rather than an employee's password.
An administrator mints one under **Settings -> Integrations**, names the system, and ticks
what it may read; the key is shown once and the server keeps only its SHA-256.

The other system sends it on every request as a bearer token:

```bash
curl 'https://hrms.blinto.co/api/v1/attendance/scores?month=2026-09' \
  -H 'Authorization: Bearer hrms_ak_...'
```

Four rules keep a key narrower than a session, and all four are enforced on the server:

- **Read-only.** A key may carry only the capabilities in `API_KEY_PERMISSIONS`
  (`packages/types/src/permissions.ts`): attendance history, the late report, the workforce
  board, leave history, the directory, profiles, and the audit log. Nothing that writes,
  because a key has no person behind it to be named on an audit line.
- **Never wider than its maker.** Whoever mints a key can only give it capabilities they hold
  themselves, so somebody delegated the "manage API keys" switch and nothing else cannot mint
  their way to the audit log.
- **Explicit routes only.** A key is refused (`API_KEY_OUT_OF_SCOPE`) on any endpoint that
  does not name a capability -- the announcement feed, the bell, `/auth/me`. Those are open to
  "any signed-in person", and a key is not one.
- **No key can manage keys.** `api-key:manage` is outside the allowlist, so a leaked key cannot
  mint a replacement or revoke its siblings.

Revoking takes effect on the next request. The row is kept, marked revoked, so the audit
trail (`API_KEY_CREATED`, `API_KEY_REVOKED`) can still point at it. `last_used_at` is written
at most once a minute, so a polling integration does not turn every read into a write.

## Shift reminders and clock-in alerts

Four Telegram messages a day -- shift starting, no clock-in yet, shift over, still clocked in
-- to whoever has connected a chat from their own profile. Nothing goes out on a holiday, a
day off, or to somebody on approved leave, and the times come from the attendance policy
rather than from a second copy of the working day.

Separately, each clock-in and clock-out is announced: to a Telegram group if an administrator
has connected one, naming the person and the time, and to the person themselves as a receipt.
The group is never told how late anybody was -- that stays with HR and on the employee's own
card, which is where the figure means something.

Setting it up is one paste: create a bot with [@BotFather](https://t.me/BotFather) and put
its token into **Settings -> Reminders**, which an administrator can do without touching the
server. It is checked with Telegram before being stored, and nothing needs restarting.
`TELEGRAM_BOT_TOKEN` in the API environment remains the fallback. HR sets how long to wait
before chasing somebody on the same screen; the token stays with an administrator, because it
can message every employee who has connected a chat.

[`docs/shift-reminders.md`](docs/shift-reminders.md) covers the connect exchange, why the
scheduler catches up rather than matching the minute, and why the bot polls instead of
running a webhook.

## Polls

A question put to the organisation from the **Polls** tab, with two to ten answers and a bar
per answer showing the percentage. HR and administrators open, close, and withdraw a poll;
everybody sees it and answers it, since a poll its own employees could not answer would
measure nothing. Every poll names who asked it.

Three decisions are worth knowing before changing anything there:

- **One vote per person, held by a unique key** on `(poll_id, user_id)`. Changing your mind
  updates that row, so the total is the number of people who answered rather than the number
  of times somebody clicked.
- **Percentages are computed on the server by largest remainder**, so the answers of a poll
  with any votes sum to exactly 100. Rounding each share independently is what produces the
  99% and 101% totals that make a result look broken. `poll-tally.ts` is pure and tested on
  its own.
- **Individual answers are never published.** The API returns counts, plus the caller's own
  answer so the screen can show it. A workplace poll whose individual answers are visible to
  management measures what people will be seen saying rather than what they think.

A poll is frozen once anybody votes -- rewording an answer already chosen would change what
that vote meant, and nothing in the result would show it had happened. Withdrawing archives
the poll rather than deleting it, so the question and the answers survive.

## Cancelling approved leave

An employee can ask to cancel leave at any time, including leave that has already started or
finished. They cannot cancel it themselves: the days were granted, so releasing them is a
decision, and it goes to whoever holds `leave:approve` — HR and administrators.

Withdrawing a request nobody has decided yet is different in kind and stays immediate. Nobody
agreed to anything, so taking it back needs no permission.

Three things are worth knowing before changing that area:

- **The ask does not move the balance.** The days stay spent until somebody rules on it.
  Otherwise the approval would be a formality that could be skipped by never coming back for
  it.
- **The stored status stays `APPROVED`** while a cancellation is outstanding, because that is
  what the leave still is — it holds its days, shows on the calendar, marks the person away,
  and keeps the shift reminders off them. `CANCELLATION_REQUESTED` is derived on the way out
  by `cancellation-state.ts`. Four places outside the leave module decide behaviour from
  `status = 'APPROVED'`, and a stored status would have had to be threaded through every one,
  each omission being a silent bug.
- **Both kinds of decision share one queue.** A request waiting for approval and an approved
  leave waiting on its cancellation both need answering, and the employee is waiting either
  way. The buttons are named for what they do — "Cancel leave" rather than "Approve", which
  over a cancellation would read as the opposite of its effect.

A refusal is kept on the row rather than reverting it silently, so the person who asked can
see they were told no and why. They may ask again; the audit trail holds every attempt.

## The two Telegram groups

**One bot, two chats.** A Telegram bot can be a member of any number of groups and every send
names the chat it is for, so a second token would buy nothing and add a credential to look
after. The separation is two chat ids, and the code reading one never reads the other.

| Group         | Gets                                                          | Read by              |
| ------------- | ------------------------------------------------------------- | -------------------- |
| Clock-in feed | every clock-in and clock-out, naming the person and the time  | `ClockAlertService`  |
| Leave summary | one message each morning listing whoever is on leave that day | `LeaveDigestService` |

Connecting the same chat to both is **refused** in the chat, by name, so the two feeds cannot
be crossed by accident. A leave summary posted into a room filling up with arrivals would be
missed by exactly the people who needed it, which is the whole reason there are two.

The summary goes out at the shift start of the policy in force that day — the same policy the
reminders read, so moving the shift moves the summary with it. It is **one message**, numbered
and sorted by name, with half days marked, and **nothing is sent on a day nobody is away**: a
channel that posts "nobody is on leave today" every morning is one people mute.

Who is away is read from the per-day leave rows rather than from a request's span, which is
what makes weekends and public holidays fall out for free — those days are stored with a zero
fraction. `telegram_digest_deliveries` claims the day before the message is sent, so a
scheduler catching up on a missed minute cannot post the list twice.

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

## Web client

`apps/web` implements the Blinto HR management screens. It is styled with Tailwind CSS v4; every
colour, font and layout value in the design lives as a token in the `@theme` block of
`src/styles.css`, so components reference `bg-brand-700` or `text-ink-400` rather than raw hex.

```text
src/
  app/                 Routing, role-aware navigation, route guards
  assets/icons/        SVGs exported from the Figma file
  components/layout/   Sidebar, top bar, profile banner, application shell
  components/ui/       Button, Card, Modal, DataTable, Field, Badge, Pagination…
  data/                Domain types and the fixture data the screens render
  features/            One directory per screen area (dashboard, leaves, payroll…)
  lib/                 Class-name joiner and date/currency formatters
```

The design ships employee, HR and admin variants of most screens. Roles drive both the
navigation (`src/app/navigation.ts`) and the guards (`src/app/require-role.tsx`); the sign-in form
carries an extra "Sign in as" control so all three can be demonstrated without a backend.

Screens currently read from typed fixtures in `src/data/fixtures.ts`. Those fixtures are the only
place the UI touches data, so wiring the real endpoints means replacing that module with React
Query hooks that return the same shapes from `src/data/types.ts` — no screen needs to change.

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

`JWT_ACCESS_SECRET` has no default in Compose, so set it before bringing the stack up:

```bash
JWT_ACCESS_SECRET=$(node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))") docker compose up --build
```

The schema is applied by a one-shot `migrate` job that the API waits on, so several API
replicas can never race each other altering tables. The API service itself runs with
`DB_SYNCHRONIZE=false`, which is the only setting configuration accepts in production.

For a real deployment, disable Swagger when it should not be public, set explicit CORS origins, provide secrets through the target platform, terminate TLS at the ingress/load balancer, and attach any required persistence or observability services. The API refuses to start in production if `COOKIE_SECURE` is false or `JWT_ACCESS_SECRET` is still the example value.

## Adding packages

Create packages under `packages/`, give them an `@repo/*` name, and add them with the workspace protocol:

```bash
pnpm --filter @repo/web add @repo/new-package@workspace:*
```

Add third-party versions to the root pnpm catalog, then reference them as `"catalog:"` from package manifests. This keeps dependency policy centralized without putting application dependencies in the root package.
