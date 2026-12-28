#!/usr/bin/env bash
# Exercise only the local configuration transformation; no network or Docker access.
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")"
dir="$(mktemp -d)"
trap 'rm -rf -- "$dir"' EXIT
awk '/^  python3 - "\$envfile" <<\x27PY\x27$/ { inside=1; next } /^PY$/ && inside { exit } inside { print }' enable-recovery-pilot.sh > "$dir/edit.py"
test -s "$dir/edit.py"
export RECOVERY_PILOT_ID=fixture-only-id
export RECOVERY_PILOT_SECRET=fixture-only-secret
cat > "$dir/staging.env" <<'ENV'
# Existing configuration stays unchanged.
AWS_REGION=eu-central-1
AWS_ACCESS_KEY_ID=fixture-s3-id
AWS_SECRET_ACCESS_KEY=fixture-s3-secret
JWT_SECRET=fixture-jwt-key
JWT_REFRESH_SECRET=fixture-refresh-key
PASSWORD_RECOVERY_ENABLED=false
PASSWORD_RECOVERY_SECRET=
PASSWORD_RECOVERY_FROM_EMAIL=
PASSWORD_RECOVERY_WEB_ORIGIN=https://staging.amarok-ce.com
PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID=
PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY=
ENV
chmod 600 "$dir/staging.env"
cp "$dir/staging.env" "$dir/before"
python3 "$dir/edit.py" "$dir/staging.env"
python3 - "$dir/before" "$dir/staging.env" <<'PY'
import re
import sys
from pathlib import Path
before, after = (Path(p) for p in sys.argv[1:])
untouched = lambda p: [l for l in p.read_bytes().splitlines() if not l.startswith(b"PASSWORD_RECOVERY_")]
assert untouched(before) == untouched(after)
values = dict(line.split(b"=", 1) for line in after.read_bytes().splitlines() if line.startswith(b"PASSWORD_RECOVERY_"))
assert values[b"PASSWORD_RECOVERY_ENABLED"] == b"true"
assert values[b"PASSWORD_RECOVERY_FROM_EMAIL"] == b"yonathan@amarok-ce.com"
assert values[b"PASSWORD_RECOVERY_WEB_ORIGIN"] == b"https://staging.amarok-ce.com"
assert values[b"PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID"] == b"fixture-only-id"
assert values[b"PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY"] == b"fixture-only-secret"
assert re.fullmatch(rb"[0-9a-f]{64}", values[b"PASSWORD_RECOVERY_SECRET"])
assert after.stat().st_mode & 0o777 == 0o600
PY
cp "$dir/staging.env" "$dir/enabled"
if python3 "$dir/edit.py" "$dir/staging.env"; then exit 1; fi
cmp "$dir/staging.env" "$dir/enabled"
cp "$dir/before" "$dir/staging.env"
printf 'PASSWORD_RECOVERY_ENABLED=false\n' >> "$dir/staging.env"
cp "$dir/staging.env" "$dir/duplicate"
if python3 "$dir/edit.py" "$dir/staging.env"; then exit 1; fi
cmp "$dir/staging.env" "$dir/duplicate"
cp "$dir/before" "$dir/staging.env"
sed -i 's/^PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID=$/PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID=fixture-existing/' "$dir/staging.env"
cp "$dir/staging.env" "$dir/existing"
if python3 "$dir/edit.py" "$dir/staging.env"; then exit 1; fi
cmp "$dir/staging.env" "$dir/existing"
echo 'RECOVERY_CONFIGURATION_FIXTURE_VERIFIED'
