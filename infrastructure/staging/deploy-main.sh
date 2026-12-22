#!/usr/bin/env bash
# Staging only. All deployment commands run with stdin detached from the SSH script.
set -Eeuo pipefail

main() {
  local expected="$1"
  [[ "$expected" =~ ^[a-f0-9]{40}$ ]]
  umask 077
  cd /home/ubuntu/amarok-one
  test "$(git branch --show-current)" = main
  git diff --quiet HEAD
  git fetch --no-tags origin main
  test "$(git rev-parse origin/main)" = "$expected"
  git merge --ff-only "$expected"
  test "$(git rev-parse HEAD)" = "$expected"

  compose() {
    sudo -n docker compose --env-file infrastructure/staging/staging.env \
      -f infrastructure/staging/docker-compose.yml "$@"
  }

  scalar() {
    compose exec -T postgres sh -ec \
      'PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15000" psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' \
      sh -c "$1"
  }

  api_health() {
    local result
    result="$(curl -fsS --max-time 10 https://staging-api.amarok-ce.com/health)" &&
      grep -Fq '"database":"connected"' <<< "$result" &&
      grep -Fq '"status":"ok"' <<< "$result"
  }

  wait_healthy() {
    local svc="$1" cid
    for i in $(seq 1 30); do
      cid="$(compose ps -q "$svc")"
      if [[ -n "$cid" ]] &&
        [[ "$(sudo -n docker inspect --format '{{.State.Health.Status}}' "$cid" 2>/dev/null || true)" == healthy ]]; then
        if [[ "$svc" == api ]]; then
          api_health && return 0
        else
          curl -fsS --max-time 10 https://staging.amarok-ce.com/health >/dev/null && return 0
        fi
      fi
      sleep 4
    done
    return 1
  }

  verify_migration_history() {
    local applied migration file
    test "$(scalar 'SELECT current_database()')" = amarok_one || return 1
    test "$(scalar 'SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL')" = 0 || return 1
    applied="$(scalar 'SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')" || return 1
    for file in apps/api/prisma/migrations/*/migration.sql; do
      test -f "$file" || return 1
      migration="$(basename "$(dirname "$file")")"
      if ! grep -Fxq "$migration" <<< "$applied"; then
        echo "Pending migration requires separate reviewed Staging approval: $migration" >&2
        return 1
      fi
    done
  }

  compose config --quiet
  api_health
  curl -fsS --max-time 10 https://staging.amarok-ce.com/health >/dev/null
  verify_migration_history
  local customers_before db_before old_api old_web api_old_id web_old_id
  customers_before="$(scalar 'SELECT count(*) FROM public.customers WHERE "deletedAt" IS NULL')"
  db_before="$(compose ps -q postgres)"
  old_api="$(compose ps -q api)"
  old_web="$(compose ps -q web)"
  [[ -n "$db_before" && -n "$old_api" && -n "$old_web" ]]
  api_old_id="$(sudo -n docker inspect --format '{{.Image}}' "$old_api")"
  web_old_id="$(sudo -n docker inspect --format '{{.Image}}' "$old_web")"
  sudo -n docker image inspect "$api_old_id" >/dev/null
  sudo -n docker image inspect "$web_old_id" >/dev/null
  local stamp api_rollback web_rollback
  stamp="$(date -u +%Y%m%d%H%M%S)-${expected:0:12}"
  api_rollback="amarok-one-staging-api:rollback-$stamp"
  web_rollback="amarok-one-staging-web:rollback-$stamp"
  sudo -n docker image tag "$api_old_id" "$api_rollback"
  sudo -n docker image tag "$web_old_id" "$web_rollback"
  echo "STAGING_ROLLBACK_IMAGES=$api_rollback,$web_rollback"
  local free_kb
  free_kb="$(df -Pk "$PWD" | awk 'NR==2 {print $4}')"
  test "$free_kb" -ge 8388608

  # Archive tracked source only: no live .env, private backups, or local files.
  build_dir="$(mktemp -d /tmp/amarok-staging-build.XXXXXX)"
  trap 'if [[ "${build_dir:-}" == /tmp/amarok-staging-build.* ]]; then rm -rf -- "$build_dir"; fi' EXIT
  git archive "$expected" | tar -x -C "$build_dir"
  test ! -e "$build_dir/backups"
  test ! -e "$build_dir/.env"
  test ! -e "$build_dir/infrastructure/staging/staging.env"

  local api_candidate web_candidate api_new_id web_new_id
  api_candidate="amarok-one-staging-api:candidate-${expected:0:12}"
  web_candidate="amarok-one-staging-web:candidate-${expected:0:12}"
  sudo -n docker build --label "org.opencontainers.image.revision=$expected" \
    -f "$build_dir/infrastructure/docker/Dockerfile.api" -t "$api_candidate" "$build_dir"
  sudo -n docker build --label "org.opencontainers.image.revision=$expected" \
    -f "$build_dir/infrastructure/docker/Dockerfile.web" \
    --build-arg VITE_API_URL=https://staging-api.amarok-ce.com \
    --build-arg "BUILD_SHA=$expected" -t "$web_candidate" "$build_dir"
  sudo -n docker run --rm --network none --entrypoint sh \
    -e DATABASE_URL=postgresql://fixture:fixture@localhost:5432/fixture \
    "$api_candidate" -ec 'prisma validate --schema=/app/prisma/schema.prisma'
  sudo -n docker run --rm --network none --entrypoint sh "$web_candidate" \
    -ec 'test "$(cat /usr/share/nginx/html/version.txt)" = "$1"; nginx -t' sh "$expected"
  api_new_id="$(sudo -n docker image inspect --format '{{.Id}}' "$api_candidate")"
  web_new_id="$(sudo -n docker image inspect --format '{{.Id}}' "$web_candidate")"
  for image in "$api_candidate" "$web_candidate"; do
    test "$(sudo -n docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" = "$expected"
  done

  # Re-check before switching: another change or pending migration must stop this run.
  test "$(compose ps -q api)" = "$old_api"
  test "$(compose ps -q web)" = "$old_web"
  test "$(compose ps -q postgres)" = "$db_before"
  verify_migration_history
  echo 'STAGING_PREFLIGHT_VERIFIED'

  if sudo -n docker image tag "$api_candidate" amarok-one-staging-api:latest &&
    sudo -n docker image tag "$web_candidate" amarok-one-staging-web:latest &&
    compose up -d --no-deps --no-build --pull never --force-recreate api &&
    wait_healthy api &&
    test "$(sudo -n docker inspect --format '{{.Image}}' "$(compose ps -q api)")" = "$api_new_id" &&
    compose up -d --no-deps --no-build --pull never --force-recreate web &&
    wait_healthy web &&
    test "$(sudo -n docker inspect --format '{{.Image}}' "$(compose ps -q web)")" = "$web_new_id" &&
    test "$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' https://staging.amarok-ce.com/version.txt)" = "$expected" &&
    test "$(compose ps -q postgres)" = "$db_before" &&
    verify_migration_history &&
    test "$(scalar 'SELECT count(*) FROM public.customers WHERE "deletedAt" IS NULL')" = "$customers_before"; then
    echo "STAGING_ACTIVE_CUSTOMERS=$customers_before"
    echo "STAGING_DEPLOY_VERIFIED=$expected"
  else
    echo 'Staging verification failed; restoring previous application images only.' >&2
    if sudo -n docker image tag "$api_rollback" amarok-one-staging-api:latest &&
      sudo -n docker image tag "$web_rollback" amarok-one-staging-web:latest &&
      compose up -d --no-deps --no-build --pull never --force-recreate api web &&
      wait_healthy api && wait_healthy web &&
      test "$(sudo -n docker inspect --format '{{.Image}}' "$(compose ps -q api)")" = "$api_old_id" &&
      test "$(sudo -n docker inspect --format '{{.Image}}' "$(compose ps -q web)")" = "$web_old_id"; then
      echo 'STAGING_ROLLBACK_VERIFIED'
    else
      echo 'STAGING_ROLLBACK_NOT_VERIFIED' >&2
    fi
    return 1
  fi
}

# Bash must parse the entire function before any child can consume stdin.
# This works both as a local file and as an SSH-streamed script.
main "$@" </dev/null
