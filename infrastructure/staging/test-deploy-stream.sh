#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
script=infrastructure/staging/deploy-main.sh
workflow=.github/workflows/staging-auto-deploy.yml

# The final invocation is the same contract used by the SSH-streamed script.
# Substitute the function body in an isolated fixture; do not call Staging.
invocation="$(tail -n 1 "$script")"
test "$invocation" = 'main "$@" </dev/null'
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cat > "$tmp/fixture.sh" <<'FIXTURE'
set -Eeuo pipefail
main() {
  cat >/dev/null
  test "$1" = 0123456789012345678901234567890123456789
  printf 'STAGING_DEPLOY_VERIFIED=%s\n' "$1"
}
FIXTURE
printf '%s\n' "$invocation" 'echo AFTER_MAIN' >> "$tmp/fixture.sh"
bash -s -- 0123456789012345678901234567890123456789 < "$tmp/fixture.sh" > "$tmp/result.log"
grep -Fxq 'STAGING_DEPLOY_VERIFIED=0123456789012345678901234567890123456789' "$tmp/result.log"
grep -Fxq 'AFTER_MAIN' "$tmp/result.log"

# Control: an unprotected command can consume the rest of the incoming script.
printf 'cat >/dev/null\nprintf "UNREACHABLE\\n"\n' | bash -s > "$tmp/control.log"
test ! -s "$tmp/control.log"

# The runner must reject a successful SSH exit without the exact final marker.
gate() { grep -Fxq "STAGING_DEPLOY_VERIFIED=$1" "$2"; }
printf 'migration successful\n' > "$tmp/incomplete.log"
if gate 0123456789012345678901234567890123456789 "$tmp/incomplete.log"; then
  echo 'Incomplete deployment was accepted' >&2
  exit 1
fi
grep -Fq 'grep -Fxq "STAGING_DEPLOY_VERIFIED=$GITHUB_SHA"' "$workflow"
grep -Fq 'if: github.event_name == '\''push'\'' && github.ref == '\''refs/heads/main'\''' "$workflow"
grep -Fq 'git archive "$expected" | tar -x -C "$build_dir"' "$script"
grep -Fq 'Pending migration requires separate reviewed Staging approval' "$script"
grep -Fq 'STAGING_ROLLBACK_VERIFIED' "$script"
printf 'PASS: SSH stdin isolation, exact completion marker, and Staging-only workflow contract\n'
