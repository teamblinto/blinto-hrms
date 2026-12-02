# Production deployment

Blinto HRMS runs on a single host, `209.126.83.109`, behind a shared Traefik
instance that was already there. Everything below is what the CD pipeline
relies on; nothing in this directory is an input to an application build.

`hrms.blinto.co` is **proxied by Cloudflare** (orange cloud), so the address the
world resolves is Cloudflare's and the A record behind it is what selects the
origin host. Two consequences worth keeping in mind: moving this deployment to a
different server is a Cloudflare DNS change and not only a pipeline change, and
Let's Encrypt's HTTP-01 challenge reaches Traefik _through_ Cloudflare on :80,
so port 80 has to stay open and unredirected at the edge. It also means the
API's client IP depends on Traefik trusting Cloudflare (see
[Client IP](#client-ip-cloudflare--traefik--api)).

## Architecture

```
                         internet
                            │  :443 (TLS, Let's Encrypt HTTP-01)
                            ▼
                    ┌───────────────┐
                    │    traefik    │  shared, /srv/growsell/traefik
                    │   v3.6, :80   │  proxy-network, exposedByDefault=false
                    │        :443   │  redirects :80 → :443
                    └───────┬───────┘
                            │  Host(hrms.blinto.co)
            ┌───────────────┴────────────────┐
   PathPrefix(/api)                     everything else
   priority 1000                        priority 900
            │                                │
            ▼                                ▼
     ┌────────────┐                   ┌────────────┐
     │    api     │◄──── /api/ ───────│    web     │   nginx-unprivileged
     │  :3000     │  (lazy-resolved   │   :8080    │   serves the Vite build
     │  NestJS    │   fallback only)  │            │
     └──────┬─────┘                   └────────────┘
            │  backend_net (internal: true — no route off-host)
            ▼
      ┌───────────┐        ┌──────────────────────────────┐
      │    db     │◄───────│ migrate (one-shot, runs once  │
      │ postgres  │        │ per deploy: migrations only)  │
      │   :5432   │        └──────────────────────────────┘
      └───────────┘
       no published port
```

Both `api` and `web` sit on `proxy-network` so Traefik can reach them, and on
`backend_net` so they can reach the database. `backend_net` is marked
`internal: true`, so the database has no route off the host at all; the API
still reaches Cloudflare R2 and Google because it is also on `proxy-network`.

The router priorities (1000 / 900) matter only relative to each other here: the
API rule has to be tried before the catch-all, or `/api` would be served the
SPA. They are also deliberately high, which is what made an earlier cutover
deterministic when a second stack advertised the same hostname — Traefik picks
by priority, and equal priorities would have made it a coin flip.

## What runs where

| Path                                         | Contents                                                   |
| -------------------------------------------- | ---------------------------------------------------------- |
| `/opt/blinto-hrms/docker-compose.prod.yml`   | the stack, `root:deploy` `0640`                            |
| `/opt/blinto-hrms/.env`                      | secrets, `root:deploy` `0640` — CI cannot read or write it |
| `/opt/blinto-hrms/state/images.env`          | current image digests, written by the deploy script        |
| `/opt/blinto-hrms/state/images.env.previous` | prior digests, the rollback target                         |
| `/usr/local/bin/blinto-hrms-deploy`          | deploy entrypoint, `root:root` `0755`                      |
| `/var/log/blinto-hrms-deploy.log`            | deploy history, rotated weekly, 8 kept                     |

## How a push to `main` reaches production

1. **`quality`** — `lint`, `typecheck`, `test`, `build`. Nothing
   is pushed to a registry until this is green.
2. **`images`** — builds both images with Buildx, layer cache in the GitHub
   Actions cache under per-image scopes, pushes to GHCR with provenance and an
   SBOM. Tags are `sha-<full-sha>` and `latest`; the job then emits each image
   pinned **by digest**.
3. **`deploy`** — opens SSH to the `deploy` user and asks it to deploy those two
   digests. The GHCR token travels on **stdin**, so it is never an argument, a
   log line, or an entry in the server's process list.
4. The server-side script pulls first (a registry problem fails while the old
   revision is still serving), starts the stack, waits for every container's own
   healthcheck, then re-checks `/api/v1/health` and `/` **through Traefik over
   TLS**, with the hostname pinned to `127.0.0.1` via `curl --resolve`. Any
   failure at any of those points rolls back to the previous digests and exits
   non-zero — unless that deploy migrated the schema: then the previous image
   cannot run, so the script stops the API, prints the pre-migration dump and
   exits non-zero for an operator to restore it (below).

   Before anything is written, the script asks the new image which migrations the
   database lacks. None (the normal case): the deploy runs unattended as above.
   Some: it is **refused** with the running revision untouched, unless the
   operator allowed exactly those migrations in `.env` (see
   [Schema migrations](#schema-migrations)). An image older than the schema is
   refused too.

5. The workflow then verifies the public endpoint again **from the runner**,
   following real DNS.

Those two checks are not redundant, and neither can replace the other. The
pinned one proves _this host_ holds a valid certificate for the real hostname
and routes it to the containers that were just started — true even when DNS
still points somewhere else, which is exactly the case midway through a server
move. The runner-side one proves DNS, the CDN and the public route work for a
client that is not the server. Before the pin was added the server-side check
followed public DNS too, so a brand-new host could pass it on the strength of
the _old_ host's answer.

Deploys are serialised (`concurrency: cd-production`) and never cancelled
mid-flight, because interrupting `docker compose up` is how a half-migrated
stack happens.

## Least privilege

The CI SSH key is pinned to a **forced command** in
`~deploy/.ssh/authorized_keys`:

```
restrict,command="/usr/local/bin/blinto-hrms-deploy" ssh-ed25519 AAAA...
```

`restrict` removes port, agent and X11 forwarding and pty allocation. The
forced command means whatever the client asks for arrives as
`$SSH_ORIGINAL_COMMAND` and is dispatched against a four-item allowlist —
`deploy`, `start`, `rollback`, `status`. Anything else is refused. `start` only
starts the revision already deployed (after a held migration). Verified:

```
$ ssh deploy@host "whoami"                  → ERROR: unknown command: 'whoami'
$ ssh deploy@host "cat /opt/blinto-hrms/.env" → ERROR: unknown command: 'cat'
$ ssh deploy@host "status; cat /etc/shadow"  → ERROR: unknown command: 'status;'
```

`deploy` is in the `docker` group, which is root-equivalent on the host — that
is unavoidable for a Docker deploy. The forced command is what makes it
acceptable: the key cannot use that group membership for anything except
running this one reviewed script.

Container hardening: every service runs `no-new-privileges` with **all
capabilities dropped**; `api`, `web` and `migrate` run `read_only` with tmpfs
only where a write is genuinely required. `web` runs as uid 101 and `api` as uid
1001, and the API's application files are root-owned and mode `0555`, so a
compromised process cannot rewrite its own code. Every service has a memory and
CPU limit and capped JSON log rotation.

## Secrets and variables

Application secrets live **only** in `/opt/blinto-hrms/.env` on the server.
GitHub holds nothing but what is needed to reach the host.

**Repository secrets**

| Name                     | Purpose                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `DEPLOY_SSH_PRIVATE_KEY` | ed25519 private key for the `deploy` user. Dedicated to CI.                                   |
| `DEPLOY_SSH_KNOWN_HOSTS` | Pinned host keys. Host verification stays on, so the deploy cannot be machine-in-the-middled. |

`GITHUB_TOKEN` is used for GHCR — repository-scoped, `packages: write` in the
build job and `packages: read` in the deploy job, and it expires with the run.
No long-lived registry credential exists anywhere.

**Repository variables**

| Name                    | Value                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DEPLOY_HOST`           | `209.126.83.109`                                                                                                                      |
| `DEPLOY_USER`           | `deploy`                                                                                                                              |
| `PUBLIC_ORIGIN`         | unset — the public host is committed in `cd.yml`                                                                                      |
| `VITE_API_URL`          | unset — empty means "same origin", which is correct here                                                                              |
| `VITE_GOOGLE_CLIENT_ID` | `133864967467-…apps.googleusercontent.com` — must equal the API's `DEFAULT_GOOGLE_CLIENT_ID`; `cd.yml` fails the build if it does not |

`VITE_*` values are inlined by Vite at build time, so they belong to the image,
not to the server. Changing one requires a new image.

## Runbook

```bash
# What is deployed right now
ssh deploy@209.126.83.109 status

# Roll back to the previous digests (refused if the schema is newer than that image)
ssh deploy@209.126.83.109 rollback

# Start the deployed revision after a held migration
ssh deploy@209.126.83.109 start

# Deploy history
ssh root@209.126.83.109 'tail -50 /var/log/blinto-hrms-deploy.log'

# Logs
ssh root@209.126.83.109 'cd /opt/blinto-hrms && \
  docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml logs --tail 100 api'

# psql (the database publishes no port)
ssh root@209.126.83.109 'cd /opt/blinto-hrms && \
  docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml exec db psql -U hrms -d blinto_hrms'
```

Re-deploying a known-good revision without an empty commit: run the **CD**
workflow via `workflow_dispatch`.

### Schema migrations

A merge to `main` never changes the schema on its own. Before it writes
anything, the deploy script runs the new image's migration list against the
database (read-only):

| Database vs. new image                              | What the deploy does                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| nothing pending                                     | the normal unattended deploy                                                     |
| pending, `.env` has no matching flag                | **refused**, nothing written, old revision keeps serving; the log names the flag |
| pending, `ALLOW_SCHEMA_MIGRATIONS=<newest pending>` | dump → migrate → start (or hold, below)                                          |
| the database has migrations the image lacks         | **refused** (an older image on a newer schema)                                   |

The flag lives in `/opt/blinto-hrms/.env`, which CI cannot read or write, and it
must name the newest pending migration exactly, so it allows one known set of
migrations and goes stale by itself when a newer one ships. Two keys:

```bash
ALLOW_SCHEMA_MIGRATIONS=V2CalendarAndNotifications1796194071087   # the newest pending migration
HOLD_API_AFTER_MIGRATE=true   # optional: migrate with api/web stopped and leave them stopped
```

With `HOLD_API_AFTER_MIGRATE=true` the deploy stops `api` and `web`, takes the
dump, runs only the `migrate` service, writes `state/migration-held` and exits 0
("API HELD"; CD skips its public check). Every later deploy is refused until the
operator runs `ssh deploy@209.126.83.109 start`, which checks the image and the
schema agree, starts the stack, waits for health and the pinned public check,
and clears the hold. Remove both keys from `.env` once the release is done.

**Cut-over runbook** (V2, and any release that needs work between migrate and
first request). Full detail, expected diffs and go/no-go:
`apps/api/scripts/cutover/README.md`.

1. **Maintenance.** Block users at **Cloudflare** (a WAF rule that allows only the
   operator's IP), not at Traefik, so the server's own pinned checks still pass.
2. **Oracle.** With V1 still serving the operator, export V1's balances
   (`oracle.mjs export`, cut-over kit). Stop V1's `api`.
3. **Backup.** `verify.sql` → `verify-before.txt`. Set
   `ALLOW_SCHEMA_MIGRATIONS=<newest V2 migration>` and `HOLD_API_AFTER_MIGRATE=true`
   in `.env`.
4. **Gated migrate.** Merge (or run CD via `workflow_dispatch`). The deploy dumps,
   migrates and holds; it prints the dump path. Copy the dump off the host and
   restore-test it (next section, steps 2–3, into a scratch name).
5. **Cut-over script** (`cutover.sql`, cut-over kit), then **verify**
   (`verify.sql`, diffs as documented).
6. **Start and smoke.** `ssh deploy@… start`; run the smoke checks and the
   oracle comparison (`oracle.mjs compare`, a go/no-go line) as the operator.
7. **Open.** Remove the Cloudflare rule and both `.env` keys. No-go at any step:
   restore the dump (next section).

### Pre-migration backups and rollback

Every deploy runs `pg_dump -Fc` of the live database into
`/var/backups/blinto-hrms/pre-migrate-<UTC timestamp>.dump` **before** the
`migrate` service runs, checks the archive reads back (`pg_restore -l`), keeps
the newest 14, and aborts the deploy (with nothing changed) if the dump fails —
including when the `db` service is not running, because `up` would otherwise
start it and migrate with no dump. The dump stays on this host: copy it off
(e.g. `scp`) before any release that migrates.

A brand-new host has no running database yet; start it once by hand
(`$C up -d db`, with `state/images.env` from the first refused deploy) and deploy
again with `ALLOW_SCHEMA_MIGRATIONS` set.

`rollback` and the automatic rollback only repoint the images, and both refuse
when the database holds migrations the previous image does not know: the old
code would run on the new schema (V1 on V2 writes statuses the new constraints
reject). The deploy then stops the API, prints the dump to restore and exits
non-zero. Restore it as below, then `rollback`.

### Restoring the pre-migration dump

Never `pg_restore --clean` into the migrated database: V2's tables and foreign
keys survive it and the result is neither V1 nor V2. Restore into a **new**
database, verify it, then swap names. Nothing is dropped; the migrated database
stays as `<db>_failed_<timestamp>` until you remove it by hand.

```bash
ssh root@209.126.83.109
cd /opt/blinto-hrms
C="docker compose --env-file .env --env-file state/images.env -f docker-compose.prod.yml"
DUMP=/var/backups/blinto-hrms/pre-migrate-<timestamp>.dump   # printed by the deploy

# 1. Stop the app (db keeps running).
$C stop api web

# 2. Restore into a fresh database next to the live one.
$C exec -T db pg_restore -l < "$DUMP" > /dev/null && echo readable
$C exec -T db sh -c 'createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"'
$C exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" --no-owner --exit-on-error -d "${POSTGRES_DB}_restore"' < "$DUMP"

# 3. Verify: must equal the verify.sql output taken before the release.
$C exec -T db sh -c 'psql -X -v ON_ERROR_STOP=1 -P pager=off -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore"' \
  < verify.sql > verify-restored.txt
diff verify-before.txt verify-restored.txt && echo "restored copy matches"

# 4. Swap: the live name now points at the restored copy.
$C exec -T db sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -v db="$POSTGRES_DB"' <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN (:'db', :'db' || '_restore') AND pid <> pg_backend_pid();
SELECT :'db' || '_failed_' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') AS failed, :'db' || '_restore' AS restored \gset
ALTER DATABASE :"db" RENAME TO :"failed";
ALTER DATABASE :"restored" RENAME TO :"db";
SQL

# 5. Start the previous image (accepted now that the schema is the old one again).
ssh deploy@209.126.83.109 rollback
```

`verify.sql` is `apps/api/scripts/cutover/verify.sql`; copy it to the host first.
Rehearsed on a copy of production (2026-12-02 dump, 42 tables): after
migrate + cut-over, steps 2–4 gave a `verify.sql` output identical to the one
taken before migrating (every table checksum, 38 migrations, `public` only).
Anything written between the dump and the restore is lost (it survives in the
`_failed_` database); that is why the cut-over window is frozen.

### Client IP (Cloudflare → Traefik → API)

The API trusts `TRUST_PROXY_HOPS=2` proxies (compose default). For `req.ip` to
be the real client (rate limits, sign-in lockout keys, session audit), the
shared Traefik — **outside this repo**, `/srv/growsell/traefik` static config —
must trust Cloudflare's `X-Forwarded-For` on the `websecure` entry point:

```yaml
entryPoints:
  websecure:
    forwardedHeaders:
      trustedIPs: # https://www.cloudflare.com/ips/ — keep in sync
        - 173.245.48.0/20
        - 103.21.244.0/22
        - 103.22.200.0/22
        - 103.31.4.0/22
        - 141.101.64.0/18
        - 108.162.192.0/18
        - 190.93.240.0/20
        - 188.114.96.0/20
        - 197.234.240.0/22
        - 198.41.128.0/17
        - 162.158.0.0/15
        - 104.16.0.0/13
        - 104.24.0.0/14
        - 172.64.0.0/13
        - 131.0.72.0/22
        - 2400:cb00::/32
        - 2606:4700::/32
        - 2803:f800::/32
        - 2405:b500::/32
        - 2405:8100::/32
        - 2a06:98c0::/29
        - 2c0f:f248::/32
```

Trust only Cloudflare's ranges (never `insecure`). Until this is set, Traefik
replaces the header with the Cloudflare edge address and the API sees that, as
before — the setting is safe either way. Also outside the repo: the shared
`rate-limit@docker` middleware keys on the peer address (Cloudflare's) unless its
`sourceCriterion` uses `requestHeaderName: CF-Connecting-IP` or an `ipStrategy`
depth; and optionally firewall :443 to Cloudflare's ranges so nobody reaches the
origin directly.

### First administrator

The seed never runs during a deploy. On a brand-new database only, create the
first administrator once (the password must have 12+ characters, 1 uppercase
letter and 1 number; it is never printed, and must be changed at first sign-in):

```bash
$C run --rm -e SEED_ADMIN_EMAIL=<email> -e SEED_ADMIN_PASSWORD=<password> \
  migrate node dist/database/seed.js
```

It does nothing ("Seed skipped.") when any user already exists. Roles, password
resets and API keys are managed with the scripts in `apps/api/scripts`.

### Rotating a secret

Secrets are not in GitHub, so rotation is a server-side edit:

```bash
ssh root@209.126.83.109
vi /opt/blinto-hrms/.env          # stays root:deploy 0640
cd /opt/blinto-hrms && docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml up -d
```

Rotating `JWT_ACCESS_SECRET` invalidates every issued access token, so all
users are signed out — expected, and the refresh cookie path will re-issue.

## The previous host

This deployment was moved here from `62.84.187.212` as a **fresh** install: no
database, volume or `.env` was carried across. Every secret on this host —
`POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`, `SEED_ADMIN_PASSWORD` — was generated
during provisioning and has never existed on the old machine, and the CI SSH key
is a new keypair that the old host does not trust. So the two deployments share
no credential: neither can be used to reach the other.

Read `SEED_ADMIN_PASSWORD` out of `/opt/blinto-hrms/.env` once to sign in, then
treat it as rotated. The seeded account is created with must-change-password set,
so the first sign-in has to replace it anyway.

`62.84.187.212` is still running and **must stay running**: it is not a
dedicated HRMS box. It also hosts `baios-app` (web, backend, postgres) and a
`growsell` stack behind its own Traefik, and powering the machine down to
decommission this deployment would take those with it.

What can be retired there is the HRMS stack alone:

```bash
ssh root@62.84.187.212 'cd /opt/blinto-hrms && docker compose --env-file .env   --env-file state/images.env -f docker-compose.prod.yml down'
```

Leave its `blinto-hrms_postgres_data` volume until you are sure nothing is
wanted from the old database — it is the only copy. Until the stack is stopped
it stays a working rollback target: repointing the Cloudflare A record back to
`62.84.187.212` restores the old deployment with its data, which is the fastest
way out if something here proves wrong. It is also a live second copy of
production answering on :443 to anyone who knows the address, so it should not be
left in that state indefinitely. Nothing in the pipeline references it any more.

## Known issue: formatting debt

`pnpm format:check` currently fails on 54 files that predate this pipeline,
mostly under `apps/web/src`. It is therefore not part of the CD quality gate —
formatting debt should not be able to block a production deploy — but it does
still run on pull requests via `ci.yml`.

To clear it and re-enable the check in `cd.yml`:

```bash
pnpm format
# then add back to .github/workflows/cd.yml, in the quality job:
#   - name: Check formatting
#     run: pnpm format:check
```

It is left as a separate decision because reformatting 54 application files is
a large diff that belongs in its own commit, not in a deployment change.
