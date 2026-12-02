#!/usr/bin/env bash
# shellcheck disable=SC2016,SC2329 # check() evals its single-quoted conditions on purpose
# Control-flow test for blinto-hrms-deploy.sh with docker, curl and sleep faked.
# It never touches a real stack, but the script under test writes to
# /opt/blinto-hrms and /var/log, so run it as root on a throwaway machine (CI does)
# or in a container:
#
#   docker run --rm -v "$PWD/deploy:/deploy:ro" ubuntu:24.04 bash /deploy/test/deploy-script.test.sh
set -uo pipefail

SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/blinto-hrms-deploy.sh"
FAKE=/tmp/fake
STACK=/opt/blinto-hrms
OLD=ghcr.io/x/api:sha-old
NEW=ghcr.io/x/api:sha-new
fails=0

mkdir -p "$FAKE/bin" "$STACK/state" /var/backups/blinto-hrms /var/log
touch "$STACK/docker-compose.prod.yml"

# docker: answers what the script asks, from files in $FAKE, and logs each call.
cat > "$FAKE/bin/docker" <<'EOF'
#!/usr/bin/env bash
F=/tmp/fake
echo "docker $*" >> "$F/calls"
[[ "$1" == compose ]] || exit 0
shift
while [[ "$1" == --project-directory || "$1" == --env-file || "$1" == -f ]]; do shift 2; done
img=$(sed -n 's/^API_IMAGE=//p' /opt/blinto-hrms/state/images.env)
case "$1" in
  ps)
    if [[ "$*" == *--services* ]]; then [[ -f "$F/db_running" ]] && echo db; exit 0; fi
    [[ "$*" == *Health* ]] && cat "$F/health"; exit 0 ;;
  run)
    if [[ "$*" == *"node -e"* ]]; then
      # The image's view of the schema: new knows "m2", old knows only "m1".
      state=$(cat "$F/schema")
      if [[ "$img" == "$NEW_IMAGE" ]]; then [[ "$state" == "1:m1" ]] && echo "pending m2"
      else [[ "$state" == "2:m2" ]] && echo "unknown m2"; fi
      exit 0
    fi
    [[ -f "$F/migrate_fails" ]] && exit 1
    echo "2:m2" > "$F/schema"; exit 0 ;;
  up)
    echo "up $img" >> "$F/calls"
    if [[ "$img" == "$NEW_IMAGE" ]]; then
      [[ -f "$F/migrate_fails" ]] && exit 1
      echo "2:m2" > "$F/schema"
    fi
    exit 0 ;;
  exec)
    if [[ "$*" == *pg_dump* ]]; then echo PGDMP; exit 0; fi
    if [[ "$*" == *"pg_restore -l"* ]]; then cat > /dev/null; exit 0; fi
    if [[ "$*" == *to_regclass* ]]; then echo t; exit 0; fi
    cat "$F/schema"; exit 0 ;;
esac
exit 0
EOF
printf '#!/bin/sh\ncat /tmp/fake/http\n' > "$FAKE/bin/curl"
printf '#!/bin/sh\nexit 0\n' > "$FAKE/bin/sleep"
chmod +x "$FAKE/bin/"*
export PATH="$FAKE/bin:$PATH" NEW_IMAGE="$NEW"

# One scenario: schema state, db up?, health, http code, .env extras.
setup() {
  rm -rf "${FAKE:?}/"{calls,db_running,migrate_fails} "$STACK/state/"* /var/backups/blinto-hrms/*
  echo "$1" > "$FAKE/schema"
  [[ "$2" == up ]] && touch "$FAKE/db_running"
  echo "$3" > "$FAKE/health"
  echo "$4" > "$FAKE/http"
  printf 'POSTGRES_USER=u\nPOSTGRES_PASSWORD=p\nPOSTGRES_DB=d\nJWT_ACCESS_SECRET=s\nPUBLIC_HOST=h\nPUBLIC_ORIGIN=https://h\nR2_ACCOUNT_ID=a\nR2_ACCESS_KEY_ID=a\nR2_SECRET_ACCESS_KEY=a\nR2_BUCKET=a\n%s\n' "${5:-}" > "$STACK/.env"
  printf 'API_IMAGE=%s\nWEB_IMAGE=ghcr.io/x/web:sha-old\n' "$OLD" > "$STACK/state/images.env"
}

deploy() { bash "$SCRIPT" deploy "$NEW" ghcr.io/x/web:sha-new abc < /dev/null > "$FAKE/out" 2>&1; }

check() { # name, condition
  if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails + 1)); sed 's/^/     /' "$FAKE/out"; fi
}
image_is() { grep -q "^API_IMAGE=$1\$" "$STACK/state/images.env"; }
called() { grep -q -- "$1" "$FAKE/calls"; }
dumps() { find /var/backups/blinto-hrms -name 'pre-migrate-*.dump' | wc -l; }

setup 2:m2 up healthy 200
check 'no migrations: deploys automatically' 'deploy && image_is "$NEW" && called "up $NEW"'

setup 1:m1 up healthy 200
check 'pending migrations without the flag: refused before any write' \
  '! deploy; image_is "$OLD" && ! called "^up" && [[ $(dumps) -eq 0 ]] && grep -q "ALLOW_SCHEMA_MIGRATIONS=m2" "$FAKE/out"'

setup 1:m1 up healthy 200 ALLOW_SCHEMA_MIGRATIONS=m1
check 'a flag naming another migration does not allow it' '! deploy && image_is "$OLD" && ! called "^up"'

setup 1:m1 up healthy 200 ALLOW_SCHEMA_MIGRATIONS=m2
check 'allowed migrations: dump, migrate, serve' 'deploy && image_is "$NEW" && [[ $(dumps) -eq 1 ]]'

setup 1:m1 up unhealthy 200 ALLOW_SCHEMA_MIGRATIONS=m2
check 'unhealthy after migrating: no image rollback, api stopped, dump named' \
  '! deploy; image_is "$NEW" && ! called "up $OLD" && called "stop api" && grep -q "REFUSING" "$FAKE/out" && grep -q "pre-migrate-.*\.dump" "$FAKE/out"'

setup 1:m1 up healthy 502 ALLOW_SCHEMA_MIGRATIONS=m2
check 'unreachable after migrating: no image rollback' '! deploy; ! called "up $OLD" && grep -q REFUSING "$FAKE/out"'

setup 2:m2 up unhealthy 200
check 'unhealthy without migrations: image rollback' '! deploy; image_is "$OLD" && called "up $OLD"'

setup 1:m1 up unhealthy 200 ALLOW_SCHEMA_MIGRATIONS=m2; touch "$FAKE/migrate_fails"
check 'migration failed (rolled back by its transaction): image rollback' '! deploy; called "up $OLD" && image_is "$OLD"'

setup 1:m1 down healthy 200 ALLOW_SCHEMA_MIGRATIONS=m2
check 'db not running: refused, nothing written' '! deploy; image_is "$OLD" && ! called "^up" && [[ $(dumps) -eq 0 ]]'

setup 1:m1 up healthy 200 $'ALLOW_SCHEMA_MIGRATIONS=m2\nHOLD_API_AFTER_MIGRATE=true'
check 'held migration: migrated, api not started' \
  'deploy && image_is "$NEW" && ! called "^up" && called "stop api web" && [[ -f "$STACK/state/migration-held" ]] && grep -q "API HELD" "$FAKE/out"'
check 'held: the next deploy is refused' '! deploy && grep -q "held migration" "$FAKE/out"'
check 'held: start brings it up and clears the hold' \
  'bash "$SCRIPT" start > "$FAKE/out" 2>&1 && called "up $NEW" && [[ ! -f "$STACK/state/migration-held" ]]'

# Manual rollback after a migrated deploy: the previous image does not know m2.
setup 1:m1 up healthy 200 ALLOW_SCHEMA_MIGRATIONS=m2; deploy > /dev/null
check 'manual rollback onto a newer schema: refused' \
  '! bash "$SCRIPT" rollback > "$FAKE/out" 2>&1; image_is "$NEW" && ! called "up $OLD" && grep -q REFUSING "$FAKE/out"'
echo "1:m1" > "$FAKE/schema" # the operator restored the pre-migration dump
check 'manual rollback after the restore: allowed' 'bash "$SCRIPT" rollback > "$FAKE/out" 2>&1 && image_is "$OLD" && called "up $OLD"'

setup 2:m2 up healthy 200; printf 'API_IMAGE=%s\nWEB_IMAGE=w:sha-1\n' "$NEW" > "$STACK/state/images.env"
check 'an image older than the schema is refused' \
  '! bash "$SCRIPT" deploy "$OLD" ghcr.io/x/web:sha-old x < /dev/null > "$FAKE/out" 2>&1; image_is "$NEW" && ! called "^up" && grep -q "older than the schema" "$FAKE/out"'

echo "${fails} failure(s)"
exit $((fails > 0))
