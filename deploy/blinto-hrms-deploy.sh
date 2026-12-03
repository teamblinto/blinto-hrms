#!/usr/bin/env bash
# ----------------------------------------------------------------------------
# Server-side deployment entrypoint for Blinto HRMS.
#
# Installed at /usr/local/bin/blinto-hrms-deploy (root-owned, 0755) and wired
# as the FORCED COMMAND for the CI key in ~deploy/.ssh/authorized_keys. The
# pipeline therefore cannot run an arbitrary shell on this host: whatever it
# sends arrives as $SSH_ORIGINAL_COMMAND and is dispatched below, and anything
# not matching a known subcommand is refused.
#
# Subcommands
#   deploy <api-image-ref> <web-image-ref> [git-sha]
#       Pull both images, restart the stack, wait for health, and roll back to
#       the previous refs automatically if health is not reached. A deploy that
#       would apply schema migrations is refused unless the operator allowed it
#       in .env (ALLOW_SCHEMA_MIGRATIONS); see "Schema migrations" in README.md.
#       After a schema change it never rolls the image back: it stops the API
#       and points at the pre-migration dump instead.
#   start
#       Start the deployed refs after a held migration (HOLD_API_AFTER_MIGRATE),
#       once the operator has finished the cut-over. No rollback on failure.
#   rollback
#       Manually return to the previous refs. Refused when the database holds
#       migrations the previous image does not know (restore the dump instead).
#   status
#       Print stack and router state. Read-only.
#
# A short-lived GHCR token is read from stdin for `deploy` so it never appears
# in a process list, an argument vector, or a CI log.
# ----------------------------------------------------------------------------
set -Eeuo pipefail

readonly STACK_DIR=/opt/blinto-hrms
readonly COMPOSE_FILE="${STACK_DIR}/docker-compose.prod.yml"
readonly SECRET_ENV="${STACK_DIR}/.env"
# The only directory this script may write to. /opt/blinto-hrms itself is
# root-owned and not group-writable, so neither the compose file nor the secrets
# can be replaced by whoever holds the CI key -- only the image pointers can.
readonly STATE_DIR="${STACK_DIR}/state"
readonly IMAGE_ENV="${STATE_DIR}/images.env"
readonly PREVIOUS_ENV="${STATE_DIR}/images.env.previous"
readonly LOG_FILE=/var/log/blinto-hrms-deploy.log
# Pre-migration database dumps (pg_dump -Fc). Production rollback after a schema
# change is "restore the dump", not "redeploy the previous image" alone.
readonly BACKUP_DIR=/var/backups/blinto-hrms
readonly BACKUPS_KEPT=14
# Present while a migration is held (HOLD_API_AFTER_MIGRATE): no deploy may start
# the API until the operator runs `start`.
readonly HOLD_MARKER="${STATE_DIR}/migration-held"
# Path of the dump taken by this run, for the operator instructions.
LAST_DUMP=''

# How long to wait for every service to report healthy before giving up and
# rolling back. Generous enough for a cold start plus migrations.
readonly HEALTH_TIMEOUT_SECONDS=180
readonly HEALTH_INTERVAL_SECONDS=5

# How long to wait for the public route to answer once the containers are
# healthy. Sized for a first-deploy Let's Encrypt issuance on a brand-new host.
readonly VERIFY_TIMEOUT_SECONDS=120
readonly VERIFY_INTERVAL_SECONDS=5

log() {
  # Deploy output is both streamed back to the pipeline and kept on the host,
  # so a failure can be investigated without re-running anything.
  printf '%s [deploy] %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" | tee -a "$LOG_FILE"
}

die() {
  log "ERROR: $*"
  exit 1
}

compose() {
  # Both env files are passed on every invocation: secrets live in .env (which
  # this script never writes) and the image refs in images.env (which it does).
  docker compose \
    --project-directory "$STACK_DIR" \
    --env-file "$SECRET_ENV" \
    --env-file "$IMAGE_ENV" \
    -f "$COMPOSE_FILE" \
    "$@"
}

# Read a value out of the secret env without sourcing the whole file.
public_origin() {
  sed -n 's/^PUBLIC_ORIGIN=//p' "$SECRET_ENV" | tail -1
}

public_host() {
  sed -n 's/^PUBLIC_HOST=//p' "$SECRET_ENV" | tail -1
}

env_value() {
  sed -n "s/^${1}=//p" "$SECRET_ENV" | tail -1
}

# ---------------------------------------------------------------- schema ------
db_running() {
  compose ps --status running --services 2>/dev/null | grep -qx db
}

# One read-only query in the db container; the credentials never leave it.
db_query() {
  # shellcheck disable=SC2016 # expanded by the container's shell, on purpose
  compose exec -T db sh -c 'psql -XAtq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$0"' "$1"
}

# "<rows>:<newest migration>" of the migrations table, "0:" on an empty database.
schema_state() {
  local exists
  exists=$(db_query "SELECT to_regclass('public.migrations') IS NOT NULL") || return 1
  [[ "$exists" == 't' ]] || { echo '0:'; return 0; }
  db_query "SELECT count(*) || ':' || COALESCE((SELECT name FROM migrations ORDER BY timestamp DESC, id DESC LIMIT 1), '') FROM migrations"
}

# Asks the API image that images.env points at which of its migrations the
# database lacks ("pending <name>", oldest first) and which applied migrations it
# does not know ("unknown <name>": an image older than the schema). Read-only.
readonly MIGRATION_PLAN_JS='
const { dataSource: d } = require("./dist/database/data-source.js");
const ts = (n) => Number(/(\d{13})$/.exec(n)?.[1] ?? 0);
d.initialize().then(async () => {
  const [{ t }] = await d.query("SELECT to_regclass(\x27public.migrations\x27) IS NOT NULL AS t");
  const done = t ? (await d.query("SELECT name FROM migrations")).map((r) => r.name) : [];
  const known = d.migrations.map((m) => m.name ?? m.constructor.name);
  for (const n of known.filter((n) => !done.includes(n)).sort((a, b) => ts(a) - ts(b))) console.log("pending " + n);
  for (const n of done.filter((n) => !known.includes(n))) console.log("unknown " + n);
  await d.destroy();
}).catch((e) => { console.error(e.message); process.exit(1); });'

migration_plan() {
  compose run --rm --no-deps -T migrate node -e "$MIGRATION_PLAN_JS"
}

# Called instead of an image rollback once the schema has moved on: the previous
# image would boot on a schema it does not understand and write data the new
# constraints reject. Stop the API and hand over to the operator.
refuse_image_rollback() {
  log "REFUSING the image rollback: $1"
  log "The previous image cannot run on this schema. Stopping the API; the database is left as it is."
  compose stop api || true
  log "Pre-migration dump: ${LAST_DUMP:-the newest ${BACKUP_DIR}/pre-migrate-*.dump}"
  log "Restore it with deploy/README.md, 'Restoring the pre-migration dump', then run 'rollback'."
}

# ---------------------------------------------------------------- health ------
# A service is only considered up when Docker's own healthcheck says so. The
# API's probe covers the database too, because it cannot answer without it.
services_healthy() {
  local expected="api web" service state
  for service in $expected; do
    state=$(compose ps --format '{{.Health}}' "$service" 2>/dev/null | head -1)
    [[ "$state" == 'healthy' ]] || return 1
  done
  return 0
}

wait_for_health() {
  local waited=0
  while (( waited < HEALTH_TIMEOUT_SECONDS )); do
    if services_healthy; then
      log "all services report healthy after ${waited}s"
      return 0
    fi
    sleep "$HEALTH_INTERVAL_SECONDS"
    waited=$(( waited + HEALTH_INTERVAL_SECONDS ))
  done
  log "services did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s"
  compose ps || true
  return 1
}

# Proves the deployed revision is reachable the way a user reaches it: through
# Traefik, over TLS, on the real hostname. Container health alone would not
# catch a broken router label or a missing certificate.
verify_public_endpoint() {
  local origin host status waited=0

  origin=$(public_origin)
  [[ -n "$origin" ]] || die "PUBLIC_ORIGIN is not set in ${SECRET_ENV}"
  host=$(public_host)
  [[ -n "$host" ]] || die "PUBLIC_HOST is not set in ${SECRET_ENV}"

  # --resolve pins the hostname to THIS host instead of following public DNS.
  #
  # Unpinned, this check proves nothing while a migration is in flight: the name
  # sits behind a CDN, so the request leaves the box, reaches whichever origin
  # DNS currently points at, and can return 200 from a machine that is not this
  # one. A freshly provisioned host would report a successful deploy while its
  # own Traefik held no certificate and its own containers served nothing.
  #
  # Pinned, a pass means this host terminated TLS with a publicly trusted
  # certificate for the real hostname and routed to the containers just started.
  # The runner-side check in cd.yml is the one that still follows public DNS;
  # between them they cover both halves, and neither can stand in for the other.
  local -a pin=(--resolve "${host}:443:127.0.0.1")

  # A first deploy onto a new host has no certificate yet: Traefik requests one
  # on demand when the router appears, and that ACME round-trip outlives the gap
  # between "containers healthy" and this check. Retry rather than roll back a
  # deployment that is only still warming up.
  while :; do
    status=$(curl -sS "${pin[@]}" -o /dev/null -w '%{http_code}' --max-time 15 "${origin}/api/v1/health" 2>/dev/null || echo 000)
    [[ "$status" == '200' ]] && break
    if (( waited >= VERIFY_TIMEOUT_SECONDS )); then
      log "health endpoint at ${origin} (pinned to this host) returned ${status} after ${waited}s"
      return 1
    fi
    (( waited == 0 )) && log "waiting for this host's certificate and route"
    sleep "$VERIFY_INTERVAL_SECONDS"
    waited=$(( waited + VERIFY_INTERVAL_SECONDS ))
  done
  log "GET ${origin}/api/v1/health -> 200 (from this host, after ${waited}s)"

  status=$(curl -sS "${pin[@]}" -o /dev/null -w '%{http_code}' --max-time 15 "${origin}/" 2>/dev/null || echo 000)
  [[ "$status" == '200' ]] || { log "SPA at ${origin} (pinned to this host) returned ${status}"; return 1; }
  log "GET ${origin}/ -> 200 (from this host)"
}

# --------------------------------------------------------- configuration ------
# Every key the stack cannot run without.
#
# Compose already refuses to start when most of these are missing, but it fails
# on the first one it meets and its message names the variable without saying
# where to put it. Checking here instead reports the whole list at once, before
# anything is pulled, and the text arrives in the pipeline log -- which is where
# whoever broke it is looking.
#
# GOOGLE_CLIENT_ID is deliberately absent: the API image carries the public
# client id and treats a blank value as "use it", so a host that never sets it
# still gets a working Google sign-in. Setting it in .env overrides that, for a
# different Google project.
readonly REQUIRED_KEYS=(
  POSTGRES_USER
  POSTGRES_PASSWORD
  POSTGRES_DB
  JWT_ACCESS_SECRET
  PUBLIC_HOST
  PUBLIC_ORIGIN
  R2_ACCOUNT_ID
  R2_ACCESS_KEY_ID
  R2_SECRET_ACCESS_KEY
  R2_BUCKET
)

require_configuration() {
  local key value missing=()

  for key in "${REQUIRED_KEYS[@]}"; do
    # Read the file rather than sourcing it: sourcing production secrets into
    # this shell would put every one of them in the environment of every command
    # below, including `docker`.
    value=$(sed -n "s/^${key}=//p" "$SECRET_ENV" | tail -1)
    [[ -n "$value" ]] || missing+=("$key")
  done

  (( ${#missing[@]} == 0 )) && return 0

  log "ERROR: ${SECRET_ENV} is missing ${#missing[@]} required value(s):"
  for key in "${missing[@]}"; do
    log "  - ${key}"
  done
  log ""
  log "Set them in ${SECRET_ENV} on this host, then deploy again."
  exit 1
}

# ---------------------------------------------------------------- backup ------
# Dumps the live database before `up` runs the migrate service, keeps the newest
# BACKUPS_KEPT dumps, and fails (aborting the deploy) if the dump cannot be made
# or read back. A database that is not running is a failure too: `up` would start
# it and migrate with no dump. (A brand-new host starts `db` by hand once.)
backup_database() {
  db_running || { log "the db service is not running; refusing to migrate without a dump"; return 1; }

  [[ -d "$BACKUP_DIR" && -w "$BACKUP_DIR" ]] || { log "cannot write ${BACKUP_DIR}"; return 1; }

  local target partial
  target="${BACKUP_DIR}/pre-migrate-$(date -u '+%Y%m%dT%H%M%SZ').dump"
  partial="${target}.partial"

  log "dumping the database to ${target}"
  # The credentials stay inside the db container; nothing is passed on argv here.
  # shellcheck disable=SC2016 # expanded by the container's shell, on purpose
  if ! compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$partial" \
    || [[ ! -s "$partial" ]]; then
    rm -f "$partial"
    log "pg_dump failed"
    return 1
  fi
  # The archive must at least be readable as a whole by pg_restore.
  if ! compose exec -T db pg_restore -l < "$partial" > /dev/null; then
    rm -f "$partial"
    log "the dump is not a readable pg_restore archive"
    return 1
  fi
  mv -f "$partial" "$target"
  LAST_DUMP="$target"
  log "database dump written and listed ($(du -h "$target" | cut -f1)); copy it off this host"

  # Retention: newest first, delete everything after the first BACKUPS_KEPT.
  find "$BACKUP_DIR" -maxdepth 1 -name 'pre-migrate-*.dump' -printf '%T@ %p\n' \
    | sort -rn | tail -n +$(( BACKUPS_KEPT + 1 )) | cut -d' ' -f2- \
    | while IFS= read -r old; do rm -f -- "$old"; done
}

# ---------------------------------------------------------------- deploy ------
do_deploy() {
  local api_image="${1:-}" web_image="${2:-}" git_sha="${3:-unknown}"
  [[ -n "$api_image" && -n "$web_image" ]] \
    || die "usage: deploy <api-image-ref> <web-image-ref> [git-sha]"

  # Refuse a floating tag. Deploying :latest would make the running revision
  # unknowable and a rollback meaningless.
  local ref
  for ref in "$api_image" "$web_image"; do
    [[ "$ref" == *@sha256:* || "$ref" == *:sha-* ]] \
      || die "refusing non-immutable image reference: ${ref}"
  done

  [[ -f "$COMPOSE_FILE" ]] || die "missing ${COMPOSE_FILE}"
  [[ -r "$SECRET_ENV" ]]   || die "cannot read ${SECRET_ENV}"
  [[ -w "$STATE_DIR" ]]    || die "cannot write ${STATE_DIR}"

  # Before the registry login and the pull: a deploy that cannot possibly work
  # should cost nothing and say why.
  require_configuration
  [[ ! -f "$HOLD_MARKER" ]] \
    || die "a held migration is waiting for 'start' ($(cat "$HOLD_MARKER")); nothing was changed"

  log "deploy requested for ${git_sha}"
  log "  api: ${api_image}"
  log "  web: ${web_image}"

  # The registry token arrives on stdin. --password-stdin keeps it out of the
  # process list; the login is dropped again in the cleanup trap below.
  if [[ ! -t 0 ]]; then
    local token
    token=$(cat)
    if [[ -n "$token" ]]; then
      printf '%s' "$token" \
        | docker login ghcr.io --username "${GHCR_USERNAME:-x-access-token}" --password-stdin >/dev/null 2>&1 \
        || die "docker login to ghcr.io failed"
      unset token
      log "authenticated to ghcr.io"
      # shellcheck disable=SC2064
      trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
    fi
  fi

  # Preserve the currently deployed refs before overwriting them, so rollback
  # has somewhere to go. First deploy has no previous state, which is fine.
  if [[ -f "$IMAGE_ENV" ]]; then
    cp -f "$IMAGE_ENV" "$PREVIOUS_ENV"
    log "recorded previous revision for rollback"
  fi

  umask 027
  cat > "$IMAGE_ENV" <<EOF
# Written by blinto-hrms-deploy. Do not edit by hand.
# Revision ${git_sha} deployed at $(date -u '+%Y-%m-%dT%H:%M:%SZ')
API_IMAGE=${api_image}
WEB_IMAGE=${web_image}
DEPLOYED_SHA=${git_sha}
EOF

  # Pull before touching the running stack: a registry problem should fail the
  # deploy while the current revision is still serving traffic.
  log "pulling images"
  compose pull --quiet api web || { restore_previous; die "image pull failed"; }

  # Everything from here to the dump only reads, so any refusal leaves the
  # running revision serving exactly as before.
  db_running \
    || { restore_previous; die "the db service is not running; start it first (README.md). Nothing was changed"; }

  local plan pending unknown line last
  plan=$(migration_plan) \
    || { restore_previous; die "could not read the migration state with the new image; nothing was changed"; }
  pending=$(sed -n 's/^pending //p' <<< "$plan")
  unknown=$(sed -n 's/^unknown //p' <<< "$plan")

  if [[ -n "$unknown" ]]; then
    restore_previous
    log "the database has migrations this image does not know:"
    while IFS= read -r line; do log "  ${line}"; done <<< "$unknown"
    die "refusing to run an image older than the schema; nothing was changed"
  fi

  # Schema changes are never applied unattended: the operator names the newest
  # migration they expect in .env, which CI can neither read nor write.
  if [[ -n "$pending" ]]; then
    last=$(tail -1 <<< "$pending")
    log "$(wc -l <<< "$pending" | tr -d ' ') pending migration(s):"
    while IFS= read -r line; do log "  ${line}"; done <<< "$pending"
    if [[ "$(env_value ALLOW_SCHEMA_MIGRATIONS)" != "$last" ]]; then
      restore_previous
      log "Schema migrations need an operator. When ready (README.md, 'Schema migrations'), set"
      log "  ALLOW_SCHEMA_MIGRATIONS=${last}"
      log "in ${SECRET_ENV} and deploy again."
      die "schema migrations are not allowed for this deploy; nothing was changed"
    fi
    log "ALLOW_SCHEMA_MIGRATIONS names ${last}: migrating"
  fi

  # `up` runs the migrate service, so the dump has to exist before it.
  backup_database || { restore_previous; die "pre-migration backup failed; nothing was changed"; }

  local schema_before
  schema_before=$(schema_state) \
    || { restore_previous; die "could not read the migrations table; nothing was changed"; }

  if [[ -n "$pending" && "$(env_value HOLD_API_AFTER_MIGRATE)" == 'true' ]]; then
    hold_after_migrate "$git_sha" "$schema_before"
    return 0
  fi

  log "starting stack"
  # --remove-orphans cleans up a service removed from the compose file. A crash on
  # boot surfaces here rather than in wait_for_health, because `depends_on` reports
  # the dead dependency as unhealthy and `up` gives up on the spot.
  compose up -d --remove-orphans || fail_deploy "$schema_before" "deployment aborted: compose up failed"

  wait_for_health || fail_deploy "$schema_before" "deployment aborted: unhealthy"

  verify_public_endpoint \
    || fail_deploy "$schema_before" "deployment aborted: not reachable through the proxy"

  # Keep the previous revision's images on disk for a fast rollback, but stop
  # the disk filling up with every revision ever shipped.
  docker image prune --force --filter 'until=168h' >/dev/null 2>&1 || true

  log "deployment of ${git_sha} succeeded"
  compose ps
}

# Migrates with api and web stopped and leaves them stopped, for a release that
# needs work between the migration and the first request (the V2 cut-over).
hold_after_migrate() {
  local git_sha="$1" schema_before="$2"
  log "HOLD_API_AFTER_MIGRATE=true: stopping api and web, migrating only"
  compose stop api web || true
  if ! compose run --rm -T migrate; then
    # The migrations run in one transaction, so a failure applied nothing.
    rollback_to_previous "$schema_before" || true
    die "deployment aborted: migration failed"
  fi
  printf 'revision %s migrated at %s; dump %s\n' "$git_sha" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$LAST_DUMP" \
    > "$HOLD_MARKER"
  log "API HELD: schema migrated ($(schema_state)); api and web stay stopped."
  log "Pre-migration dump: ${LAST_DUMP}"
  log "Next: finish the runbook (cut-over script, verify), then: ssh deploy@<host> start"
}

fail_deploy() {
  log "--- api logs (tail) ---"; compose logs --tail 60 api || true
  log "--- migrate logs (tail) ---"; compose logs --tail 60 migrate || true
  rollback_to_previous "$1" || true
  die "$2"
}

restore_previous() {
  [[ -f "$PREVIOUS_ENV" ]] || return 0
  cp -f "$PREVIOUS_ENV" "$IMAGE_ENV"
}

# Returns non-zero when an image rollback would put the previous image on a schema
# it does not know. With $1 (the schema state before this deploy's migrate step)
# that is decided by comparing states; without it (manual rollback) the previous
# image itself is asked which applied migrations it does not know.
rollback_to_previous() {
  local schema_before="${1:-}" now plan='' current
  if [[ ! -f "$PREVIOUS_ENV" ]]; then
    log "no previous revision recorded; leaving the stack as it is for inspection"
    return 0
  fi

  if [[ -n "$schema_before" ]]; then
    now=$(schema_state) || now='unreadable'
    if [[ "$now" != "$schema_before" ]]; then
      refuse_image_rollback "this deploy migrated the schema (${schema_before} -> ${now})"
      return 1
    fi
  else
    current=$(mktemp)
    cp -f "$IMAGE_ENV" "$current"
    restore_previous
    if ! plan=$(migration_plan) || grep -q '^unknown ' <<< "$plan"; then
      cp -f "$current" "$IMAGE_ENV"
      rm -f "$current"
      refuse_image_rollback "the previous image does not know every applied migration (or they could not be read): $(sed -n 's/^unknown //p' <<< "$plan" | tr '\n' ' ')"
      return 1
    fi
    rm -f "$current"
  fi

  log "rolling back to the previous revision"
  restore_previous
  if compose up -d --remove-orphans && wait_for_health; then
    log "rollback succeeded; the previous revision is serving again"
  else
    log "ROLLBACK FAILED -- the stack needs manual attention"
    return 1
  fi
}

do_rollback() {
  [[ -f "$PREVIOUS_ENV" ]] || die "no previous revision recorded"
  db_running || die "the db service is not running"
  rollback_to_previous || die "rollback refused or failed; see above"
  rm -f "$HOLD_MARKER"
  verify_public_endpoint || die "rollback is not reachable through the proxy"
}

# Starts the deployed refs after a held migration. The image and the schema must
# agree; there is no automatic rollback, because the operator is at the console.
do_start() {
  [[ -f "$IMAGE_ENV" ]] || die "nothing has been deployed yet"
  db_running || die "the db service is not running"
  local plan
  plan=$(migration_plan) || die "could not read the migration state"
  [[ -z "$plan" ]] || die "the image and the schema disagree: $(tr '\n' ' ' <<< "$plan")"
  log "starting the deployed revision"
  compose up -d --remove-orphans || die "compose up failed"
  wait_for_health || die "unhealthy; left running for inspection"
  verify_public_endpoint || die "not reachable through the proxy; left running for inspection"
  rm -f "$HOLD_MARKER"
  log "started; the held migration is complete"
}

do_status() {
  echo "=== images.env ==="
  if [[ -f "$IMAGE_ENV" ]]; then
    cat "$IMAGE_ENV"
    echo "=== stack ==="
    compose ps || true
  else
    echo "(none -- nothing has been deployed yet)"
  fi
}

# -------------------------------------------------------------- dispatch ------
# Under a forced command the requested arguments arrive in SSH_ORIGINAL_COMMAND
# rather than as "$@". Splitting on whitespace is safe here because every
# argument is an image reference or a git sha, none of which contain spaces.
if [[ -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
  # shellcheck disable=SC2086
  set -- ${SSH_ORIGINAL_COMMAND}
fi

case "${1:-}" in
  deploy)   shift; do_deploy "$@" ;;
  start)    do_start ;;
  rollback) do_rollback ;;
  status)   do_status ;;
  *)        die "unknown command: '${1:-}' (expected deploy, start, rollback or status)" ;;
esac
