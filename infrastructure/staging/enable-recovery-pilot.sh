#!/usr/bin/env bash
# Staging application settings only. Run over the existing verified SSH path.
# Credentials are read from the protected workflow stream, never command arguments or logs.
set -Eeuo pipefail
umask 077

main() {
  local expected="$1"
  [[ "$expected" =~ ^[a-f0-9]{40}$ ]]
  [[ "${RECOVERY_PILOT_ID:-}" =~ ^AKIA[A-Z0-9]{16}$ ]]
  [[ "${RECOVERY_PILOT_SECRET:-}" =~ ^[A-Za-z0-9/+=]{40}$ ]]
  cd /home/ubuntu/amarok-one
  test "$(git branch --show-current)" = main
  test "$(git rev-parse HEAD)" = "$expected"
  git diff --quiet HEAD
  test "$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' https://staging.amarok-ce.com/version.txt)" = "$expected"

  local envfile=infrastructure/staging/staging.env
  test -f "$envfile" && test ! -L "$envfile"
  test "$(stat -c '%a' "$envfile")" = 600
  test -O "$envfile"

  compose() {
    sudo -n docker compose --env-file "$envfile" -f infrastructure/staging/docker-compose.yml "$@"
  }
  scalar() {
    compose exec -T postgres sh -ec \
      'PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15000" psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' \
      sh -c "$1"
  }
  health() {
    local result
    result="$(curl -fsS --max-time 10 https://staging-api.amarok-ce.com/health)" &&
      grep -Fq '"database":"connected"' <<< "$result" &&
      grep -Fq '"status":"ok"' <<< "$result"
  }
  wait_healthy() {
    local i
    for i in $(seq 1 30); do
      if health; then return 0; fi
      sleep 3
    done
    return 1
  }
  compose config --quiet
  health
  test "$(scalar 'SELECT current_database()')" = amarok_one
  local customers_before db_before api_before web_before image_before backup
  customers_before="$(scalar 'SELECT count(*) FROM public.customers WHERE "deletedAt" IS NULL')"
  [[ "$customers_before" =~ ^[0-9]+$ ]]
  db_before="$(compose ps -q postgres)"
  api_before="$(compose ps -q api)"
  web_before="$(compose ps -q web)"
  [[ -n "$db_before" && -n "$api_before" && -n "$web_before" ]]
  image_before="$(sudo -n docker inspect --format '{{.Image}}' "$api_before")"
  test "$(sudo -n docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image_before")" = "$expected"

  # Backup is private and covered by the existing .env.* Git ignore rule.
  backup="$(mktemp "$(dirname "$envfile")/.env.recovery-backup.XXXXXX")"
  cp -- "$envfile" "$backup"
  chmod 600 "$backup"
  local changed=0
  rollback() {
    local rc=$?
    trap - EXIT
    if [[ "$changed" = 1 ]]; then
      echo 'STAGING_RECOVERY_ROLLBACK_STARTED' >&2
      if mv -f -- "$backup" "$envfile" &&
        compose up -d --no-deps --no-build --pull never --force-recreate api &&
        wait_healthy; then
        echo 'STAGING_RECOVERY_ROLLBACK_VERIFIED' >&2
      else
        echo 'STAGING_RECOVERY_ROLLBACK_NOT_VERIFIED' >&2
      fi
    else
      rm -f -- "$backup"
    fi
    exit "$rc"
  }
  trap rollback EXIT

  # Refuse to overwrite any previously configured recovery credential.
  export RECOVERY_PILOT_ID RECOVERY_PILOT_SECRET
  python3 - "$envfile" <<'PY'
import os
import re
import secrets
import sys
import tempfile
from pathlib import Path

path = Path(sys.argv[1])
raw = path.read_bytes()
lines = raw.splitlines(keepends=True)
changes = {
    "PASSWORD_RECOVERY_ENABLED": "true",
    "PASSWORD_RECOVERY_SECRET": secrets.token_hex(32),
    "PASSWORD_RECOVERY_FROM_EMAIL": "yonathan@amarok-ce.com",
    "PASSWORD_RECOVERY_WEB_ORIGIN": "https://staging.amarok-ce.com",
    "PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID": os.environ["RECOVERY_PILOT_ID"],
    "PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY": os.environ["RECOVERY_PILOT_SECRET"],
}
seen = set()
out = []
for line in lines:
    match = re.match(rb"^([A-Z_][A-Z0-9_]*)=(.*?)(?:\r?\n)?$", line)
    if not match:
        out.append(line)
        continue
    name = match[1].decode("ascii")
    value = match[2].strip()
    if name not in changes:
        out.append(line)
        continue
    if name in seen:
        raise SystemExit("Duplicate recovery setting; stopped.")
    seen.add(name)
    if name == "PASSWORD_RECOVERY_ENABLED" and value not in (b"", b"false"):
        raise SystemExit("Recovery already enabled; stopped.")
    if name in ("PASSWORD_RECOVERY_SECRET", "PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID",
                "PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY") and value:
        raise SystemExit("Recovery credential already configured; stopped.")
    if name in ("PASSWORD_RECOVERY_FROM_EMAIL", "PASSWORD_RECOVERY_WEB_ORIGIN") and value not in (b"", changes[name].encode()):
        raise SystemExit("Unexpected recovery sender or origin; stopped.")
    out.append(f"{name}={changes[name]}\n".encode())
if out and not out[-1].endswith(b"\n"):
    out[-1] += b"\n"
for name, value in changes.items():
    if name not in seen:
        out.append(f"{name}={value}\n".encode())
fd, name = tempfile.mkstemp(prefix=".env.recovery-tmp-", dir=path.parent)
try:
    with os.fdopen(fd, "wb") as handle:
        os.fchmod(handle.fileno(), 0o600)
        handle.write(b"".join(out))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(name, path)
finally:
    if os.path.exists(name):
        os.unlink(name)
PY
  changed=1
  unset RECOVERY_PILOT_ID RECOVERY_PILOT_SECRET
  compose config --quiet
  compose up -d --no-deps --no-build --pull never --force-recreate api
  wait_healthy
  test "$(compose ps -q postgres)" = "$db_before"
  test "$(compose ps -q web)" = "$web_before"
  test "$(sudo -n docker inspect --format '{{.Image}}' "$(compose ps -q api)")" = "$image_before"
  test "$(scalar 'SELECT count(*) FROM public.customers WHERE "deletedAt" IS NULL')" = "$customers_before"
  compose exec -T api node -e 'const e=process.env; if(e.AWS_REGION!=="eu-central-1" || e.PASSWORD_RECOVERY_SECRET===e.JWT_SECRET || e.PASSWORD_RECOVERY_SECRET===e.JWT_REFRESH_SECRET || e.PASSWORD_RECOVERY_ENABLED!=="true" || e.PASSWORD_RECOVERY_FROM_EMAIL!=="yonathan@amarok-ce.com" || e.PASSWORD_RECOVERY_WEB_ORIGIN!=="https://staging.amarok-ce.com" || !e.PASSWORD_RECOVERY_SECRET || e.PASSWORD_RECOVERY_SECRET.length<32 || !e.PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID || !e.PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY || e.PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID===e.AWS_ACCESS_KEY_ID) process.exit(1)'
  test "$(stat -c '%a' "$envfile")" = 600
  test "$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' https://staging.amarok-ce.com/version.txt)" = "$expected"
  changed=0
  trap - EXIT
  rm -f -- "$backup"
  echo "STAGING_ACTIVE_CUSTOMERS=$customers_before"
  echo "STAGING_RECOVERY_CONFIGURATION_VERIFIED=$expected"
}
main "$@" </dev/null
