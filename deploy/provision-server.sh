#!/usr/bin/env bash
# ----------------------------------------------------------------------------
# One-time bootstrap of a production host for Blinto HRMS. Idempotent: re-run it
# and it repairs ownership and permissions without touching an existing .env.
#
# Run as root on the target host:
#   scp deploy/docker-compose.prod.yml deploy/blinto-hrms-deploy.sh \
#       deploy/provision-server.sh root@HOST:/root/
#   ssh root@HOST 'bash /root/provision-server.sh /root/ci_key.pub'
#
# Expects, in the same directory as itself:
#   docker-compose.prod.yml
#   blinto-hrms-deploy.sh
# and the CI SSH *public* key at the path given as $1.
#
# Assumes Docker, Docker Compose and a Traefik instance on an external
# `proxy-network` are already present; it creates the network if missing but
# does not install or configure Traefik.
#
# What it deliberately does NOT do: nothing here ever writes a secret to a
# place the CI key can read. /opt/blinto-hrms is root-owned and the deploy user
# gets write access to the state/ subdirectory only.
# ----------------------------------------------------------------------------
set -Eeuo pipefail

readonly CI_PUBKEY="${1:?usage: provision-server.sh /path/to/ci_key.pub}"
readonly SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly STACK_DIR=/opt/blinto-hrms
readonly PUBLIC_HOST="${PUBLIC_HOST:-hrms.blinto.co}"

[[ $EUID -eq 0 ]] || { echo "must run as root" >&2; exit 1; }
[[ -r "$CI_PUBKEY" ]] || { echo "cannot read ${CI_PUBKEY}" >&2; exit 1; }
for f in docker-compose.prod.yml blinto-hrms-deploy.sh; do
  [[ -r "${SRC_DIR}/${f}" ]] || { echo "missing ${SRC_DIR}/${f}" >&2; exit 1; }
done

# Generates a URL-safe random string of $1 characters.
random() { head -c "$(( $1 * 2 ))" /dev/urandom | base64 | tr -d '\n=+/' | cut -c1-"$1"; }

echo "== deploy user =="
if ! id deploy >/dev/null 2>&1; then
  # A shell is required because the forced command runs through it, but the
  # account can never authenticate with a password.
  adduser --system --group --shell /bin/bash --home /home/deploy deploy
fi
passwd --lock deploy >/dev/null
# Root-equivalent on the host, and unavoidable for a Docker deploy. The forced
# command below is what keeps it acceptable.
usermod -aG docker deploy
install -d -o deploy -g deploy -m 0750 /home/deploy
install -d -o deploy -g deploy -m 0700 /home/deploy/.ssh

echo "== stack layout =="
# root owns the directory: the deploy user may read the compose file and the
# secrets, and may write nothing here.
install -d -o root -g deploy -m 0750 "$STACK_DIR"
install -o root -g deploy -m 0640 "${SRC_DIR}/docker-compose.prod.yml" \
  "${STACK_DIR}/docker-compose.prod.yml"
# ...except state/, which holds the image pointers the deploy script maintains.
install -d -o deploy -g deploy -m 0750 "${STACK_DIR}/state"

echo "== deploy entrypoint =="
install -o root -g root -m 0755 "${SRC_DIR}/blinto-hrms-deploy.sh" \
  /usr/local/bin/blinto-hrms-deploy
bash -n /usr/local/bin/blinto-hrms-deploy

echo "== deploy log =="
touch /var/log/blinto-hrms-deploy.log
chown deploy:deploy /var/log/blinto-hrms-deploy.log
chmod 0640 /var/log/blinto-hrms-deploy.log
cat > /etc/logrotate.d/blinto-hrms-deploy <<'ROT'
/var/log/blinto-hrms-deploy.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
  create 0640 deploy deploy
}
ROT

echo "== secrets =="
if [[ -f "${STACK_DIR}/.env" ]]; then
  echo "${STACK_DIR}/.env exists; left untouched"
else
  umask 027
  cat > "${STACK_DIR}/.env" <<ENVEOF
# Blinto HRMS production configuration. Generated during provisioning.
# Root-owned, readable by the deploy group only. CI never reads or writes this.
# See deploy/.env.production.example for what each key means.

PUBLIC_HOST=${PUBLIC_HOST}
PUBLIC_ORIGIN=https://${PUBLIC_HOST}

POSTGRES_USER=hrms
POSTGRES_PASSWORD=$(random 40)
POSTGRES_DB=blinto_hrms

JWT_ACCESS_SECRET=$(random 56)

LOG_LEVEL=info
SWAGGER_ENABLED=false
COOKIE_SAME_SITE=strict

# Because this password is set, the idempotent seed prints no credential, so
# nothing sensitive can reach a deploy log. The account is created with
# must-change-password set.
SEED_ADMIN_EMAIL=admin@blinto.co
SEED_ADMIN_PASSWORD=$(random 24)aA1!
SEED_ADMIN_FIRST_NAME=System
SEED_ADMIN_LAST_NAME=Administrator

RESEND_API_KEY=
MAIL_FROM=Blinto HRMS <onboarding@resend.dev>
# Blank is correct: the API image carries the project client id and treats an
# empty value as "use it". Set this only for a different Google project, and it
# must then match the web image's VITE_GOOGLE_CLIENT_ID build argument.
GOOGLE_CLIENT_ID=
ENVEOF
  echo "wrote ${STACK_DIR}/.env -- read SEED_ADMIN_PASSWORD from it once, then treat it as rotated"
fi
chown root:deploy "${STACK_DIR}/.env"
chmod 0640 "${STACK_DIR}/.env"

echo "== CI key, pinned to a forced command =="
# `restrict` drops port, agent and X11 forwarding and pty allocation. The forced
# command means this key cannot run anything but the deploy entrypoint, whatever
# the client asks for; the request arrives as $SSH_ORIGINAL_COMMAND and is
# matched against a three-item allowlist.
{
  echo "# GitHub Actions CD. Forced command: this key can only invoke the deploy entrypoint."
  printf 'restrict,command="/usr/local/bin/blinto-hrms-deploy" %s\n' "$(cat "$CI_PUBKEY")"
} > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 0600 /home/deploy/.ssh/authorized_keys

echo "== proxy network =="
docker network inspect proxy-network >/dev/null 2>&1 || docker network create proxy-network

echo "== verification =="
id deploy
ls -la "$STACK_DIR"
su -s /bin/bash -c "test -w ${STACK_DIR}/state" deploy \
  && echo "ok: deploy can write state/"
su -s /bin/bash -c "test -w ${STACK_DIR}" deploy \
  && echo "WARNING: deploy can write ${STACK_DIR}" \
  || echo "ok: deploy cannot write ${STACK_DIR}"

echo
echo "provisioning complete. Remaining steps live in GitHub:"
echo "  secrets:   DEPLOY_SSH_PRIVATE_KEY, DEPLOY_SSH_KNOWN_HOSTS"
echo "  variables: DEPLOY_HOST, DEPLOY_USER, PUBLIC_ORIGIN, VITE_APP_NAME"
echo "  known hosts: ssh-keyscan -t ed25519,rsa <host>"
