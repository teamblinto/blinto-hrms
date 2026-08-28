# Production deployment

Blinto HRMS runs on a single host, `62.84.187.212`, behind a shared Traefik
instance that was already there. Everything below is what the CD pipeline
relies on; nothing in this directory is an input to an application build.

## Architecture

```
                         internet
                            │  :443 (TLS, Let's Encrypt HTTP-01)
                            ▼
                    ┌───────────────┐
                    │    traefik    │  shared, /var/www/growsell/traefik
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
      │ postgres  │        │ per deploy: migrations + seed)│
      │   :5432   │        └──────────────────────────────┘
      └───────────┘
       no published port
```

Both `api` and `web` sit on `proxy-network` so Traefik can reach them, and on
`backend_net` so they can reach the database. `backend_net` is marked
`internal: true`, so the database has no route off the host at all; the API
still reaches Resend and Google because it is also on `proxy-network`.

The router priorities (1000 / 900) sit above the superseded `hrms` stack's
(100 / 10). That made the cutover deterministic rather than a coin flip
between two equal-priority rules matching the same hostname.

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
   TLS**. Any failure at any of those points rolls back to the previous digests
   and exits non-zero.
5. The workflow then verifies the public endpoint again **from the runner**,
   which is the only check that proves DNS, TLS and routing work for a client
   that is not the server itself.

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
`$SSH_ORIGINAL_COMMAND` and is dispatched against a three-item allowlist —
`deploy`, `rollback`, `status`. Anything else is refused. Verified:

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

| Name                    | Value                                                    |
| ----------------------- | -------------------------------------------------------- |
| `DEPLOY_HOST`           | `62.84.187.212`                                          |
| `DEPLOY_USER`           | `deploy`                                                 |
| `PUBLIC_ORIGIN`         | unset — the public host is committed in `cd.yml`         |
| `VITE_APP_NAME`         | `Blinto HRMS`                                            |
| `VITE_API_URL`          | unset — empty means "same origin", which is correct here |
| `VITE_GOOGLE_CLIENT_ID` | unset — blank hides the Google button                    |

`VITE_*` values are inlined by Vite at build time, so they belong to the image,
not to the server. Changing one requires a new image.

## Runbook

```bash
# What is deployed right now
ssh deploy@62.84.187.212 status

# Roll back to the previous digests
ssh deploy@62.84.187.212 rollback

# Deploy history
ssh root@62.84.187.212 'tail -50 /var/log/blinto-hrms-deploy.log'

# Logs
ssh root@62.84.187.212 'cd /opt/blinto-hrms && \
  docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml logs --tail 100 api'

# psql (the database publishes no port)
ssh root@62.84.187.212 'cd /opt/blinto-hrms && \
  docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml exec db psql -U hrms -d blinto_hrms'
```

Re-deploying a known-good revision without an empty commit: run the **CD**
workflow via `workflow_dispatch`.

### Rotating a secret

Secrets are not in GitHub, so rotation is a server-side edit:

```bash
ssh root@62.84.187.212
vi /opt/blinto-hrms/.env          # stays root:deploy 0640
cd /opt/blinto-hrms && docker compose --env-file .env --env-file state/images.env \
  -f docker-compose.prod.yml up -d
```

Rotating `JWT_ACCESS_SECRET` invalidates every issued access token, so all
users are signed out — expected, and the refresh cookie path will re-issue.

## The superseded stack

`/opt/hrms` held a different HRMS codebase (`ghcr.io/devblinto/hrms/*`) with an
incompatible schema — 24 tables including `employees`, `punches`, `geofences`
and `company_networks`, against this application's `users`,
`attendance_sessions`, `leave_requests` and so on. Its data was therefore **not
migrated**; this stack was given a fresh database.

That stack is stopped, not deleted. Its directory and its `hrms_postgres_data`
volume are intact, so the old application and its data can be brought back:

```bash
ssh root@62.84.187.212 'cd /opt/hrms && docker compose up -d'
```

Once you are satisfied the new deployment is correct, that is the thing to
clean up — the volume is the only copy of the old application's data.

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
