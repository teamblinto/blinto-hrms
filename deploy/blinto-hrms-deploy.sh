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
#       the previous refs automatically if health is not reached.
#   rollback
#       Manually return to the previous refs.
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

# How long to wait for every service to report healthy before giving up and
# rolling back. Generous enough for a cold start plus migrations.
readonly HEALTH_TIMEOUT_SECONDS=180
readonly HEALTH_INTERVAL_SECONDS=5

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

# Reads the public origin out of the secret env without sourcing the whole file.
public_origin() {
  sed -n 's/^PUBLIC_ORIGIN=//p' "$SECRET_ENV" | tail -1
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
  local origin status
  origin=$(public_origin)
  [[ -n "$origin" ]] || die "PUBLIC_ORIGIN is not set in ${SECRET_ENV}"

  status=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${origin}/api/v1/health" || echo 000)
  [[ "$status" == '200' ]] || { log "health endpoint at ${origin} returned ${status}"; return 1; }
  log "GET ${origin}/api/v1/health -> 200"

  status=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${origin}/" || echo 000)
  [[ "$status" == '200' ]] || { log "SPA at ${origin} returned ${status}"; return 1; }
  log "GET ${origin}/ -> 200"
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
# GOOGLE_CLIENT_ID earns its place: the API cannot verify a Google token without
# it, and Google sign-in is the only route to an account for anybody but the
# seeded administrator. A stack missing it starts, passes its healthcheck, and
# is still unusable.
readonly REQUIRED_KEYS=(
  POSTGRES_USER
  POSTGRES_PASSWORD
  POSTGRES_DB
  JWT_ACCESS_SECRET
  PUBLIC_HOST
  PUBLIC_ORIGIN
  GOOGLE_CLIENT_ID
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
  log "GOOGLE_CLIENT_ID must match the VITE_GOOGLE_CLIENT_ID the web image was"
  log "built with; it is a public OAuth client id, not a secret."
  exit 1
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

  log "starting stack"
  # --remove-orphans cleans up a service removed from the compose file.
  if ! compose up -d --remove-orphans; then
    log "compose up failed"
    rollback_to_previous
    die "deployment aborted"
  fi

  if ! wait_for_health; then
    log "--- api logs (tail) ---"; compose logs --tail 60 api || true
    log "--- migrate logs (tail) ---"; compose logs --tail 60 migrate || true
    rollback_to_previous
    die "deployment aborted: unhealthy"
  fi

  if ! verify_public_endpoint; then
    rollback_to_previous
    die "deployment aborted: not reachable through the proxy"
  fi

  # Keep the previous revision's images on disk for a fast rollback, but stop
  # the disk filling up with every revision ever shipped.
  docker image prune --force --filter 'until=168h' >/dev/null 2>&1 || true

  log "deployment of ${git_sha} succeeded"
  compose ps
}

restore_previous() {
  [[ -f "$PREVIOUS_ENV" ]] || return 0
  cp -f "$PREVIOUS_ENV" "$IMAGE_ENV"
}

rollback_to_previous() {
  if [[ ! -f "$PREVIOUS_ENV" ]]; then
    log "no previous revision recorded; leaving the stack as it is for inspection"
    return 0
  fi
  log "rolling back to the previous revision"
  restore_previous
  if compose up -d --remove-orphans && wait_for_health; then
    log "rollback succeeded; the previous revision is serving again"
  else
    log "ROLLBACK FAILED -- the stack needs manual attention"
  fi
}

do_rollback() {
  [[ -f "$PREVIOUS_ENV" ]] || die "no previous revision recorded"
  rollback_to_previous
  verify_public_endpoint || die "rollback is not reachable through the proxy"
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
  rollback) do_rollback ;;
  status)   do_status ;;
  *)        die "unknown command: '${1:-}' (expected deploy, rollback or status)" ;;
esac
