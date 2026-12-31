#!/usr/bin/env bash
# Staging only. No live data leaves the server. Never run a general migration
# without proving the sole pending migration and retaining a verified backup.
set -Eeuo pipefail

CANDIDATE='57547960123988abaca2344ef6d054924300da5c'
MIGRATION=20261229100000_service_van_details
MIGRATION_BLOB=0e1541c166fcb89a1cd3b9198df58d033fdde8de

die() { echo "$1" >&2; exit 1; }
compare_history() {
  cmp -s "$1" "$2" && return 0
  # Report schema history metadata only, never checksums, SQL, or row data.
  # The original byte-for-byte comparison remains the mandatory gate.
  echo "Migration manifest comparison failed: ${3:-fixture}" >&2
  LC_ALL=C awk -F '|' '
    NR==FNR { expected[$1]=$2; next }
    { seen[$1]++; if ($1 in expected && $2 != expected[$1]) mismatch[$1]=1 }
    END {
      for (n in expected) {
        if (n !~ /^[0-9][0-9]*_[a-zA-Z0-9_]+$/) continue
        if (!(n in seen)) print "Missing expected migration: " n
        else if (seen[n] != 1) print "Duplicate applied migration: " n
        if (n in mismatch) print "Checksum differs: " n
      }
      for (n in seen) if (!(n in expected)) unexpected++
      print "Unexpected migration names: " (unexpected+0)
    }
  ' "$1" "$2" | LC_ALL=C sort >&2
  die 'Migration manifest or checksum mismatch; no change permitted.'
}
check_arguments() {
  [[ "$1" == preflight || "$1" == apply ]] || die 'Invalid mode.'
  [[ "$2" =~ ^[a-f0-9]{40}$ && "$3" =~ ^[0-9]+-[0-9]+$ ]] || die 'Invalid run identity.'
  if [[ "$1" == apply ]]; then
    [[ "$4" =~ ^[0-9]+-[0-9]+$ && "$4" != "$3" ]] || die 'A separate verified preflight receipt is required.'
  else
    [[ -z "$4" ]] || die 'Preflight does not accept a receipt.'
  fi
}

compose() {
  sudo -n docker compose --env-file infrastructure/staging/staging.env \
    -f infrastructure/staging/docker-compose.yml "$@"
}
query() {
  compose exec -T postgres sh -ec \
    'PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' \
    sh -c "$1"
}
manifest() {
  local folder="$1" file name checksum
  for file in "$folder"/*/migration.sql; do
    test -f "$file"
    name="$(basename "$(dirname "$file")")"
    checksum="$(sha256sum "$file" | cut -d ' ' -f 1)"
    printf '%s|%s\n' "$name" "$checksum"
  done | LC_ALL=C sort
}
applied_manifest() {
  test "$(query 'SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL')" = 0
  query 'SELECT migration_name, checksum FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL' | LC_ALL=C sort
}
assert_absent() {
  test "$(query "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='inventory_locations' AND column_name IN ('vehicleModel','licensePlate','inspectionExpiresAt','lastServiceAt','lastServiceKm','serviceVanTools')")" = 0
  test "$(query "SELECT count(*) FROM pg_constraint WHERE conrelid='public.inventory_locations'::regclass AND conname='inventory_locations_service_km_non_negative'")" = 0
  test "$(query "SELECT count(*) FROM public._prisma_migrations WHERE migration_name='$MIGRATION'")" = 0
}
fingerprint() {
  # Compare all existing row values, not just counts; never print row data.
  query "SELECT 'customers|' || count(*) || '|' || md5(COALESCE(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id),'')) FROM public.customers t
    UNION ALL SELECT 'items|' || count(*) || '|' || md5(COALESCE(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id),'')) FROM public.inventory_items t
    UNION ALL SELECT 'locations|' || count(*) || '|' || md5(COALESCE(string_agg(md5((to_jsonb(t)-ARRAY['vehicleModel','licensePlate','inspectionExpiresAt','lastServiceAt','lastServiceKm','serviceVanTools'])::text), '' ORDER BY t.id),'')) FROM public.inventory_locations t
    UNION ALL SELECT 'assigned_vans|' || count(*) || '|' || md5(COALESCE(string_agg(md5(t.id::text || ':' || t.\"assignedUserId\"::text), '' ORDER BY t.id),'')) FROM public.inventory_locations t WHERE t.type='SERVICE_VAN' AND t.\"assignedUserId\" IS NOT NULL" | LC_ALL=C sort
}
backup_db() {
  local dir="$1" table
  test -d "$dir" && test ! -L "$dir" && test -O "$dir"
  test "$(stat -c %a "$dir")" = 700
  compose exec -T postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$dir/database.dump"
  test -s "$dir/database.dump"
  test "$(stat -c %a "$dir/database.dump")" = 600
  compose exec -T postgres pg_restore --list < "$dir/database.dump" > "$dir/archive.list"
  for table in customers inventory_items inventory_locations _prisma_migrations; do
    grep -Eq "TABLE DATA public $table " "$dir/archive.list" || die 'Backup missing required table.'
  done
  # Decode the entire archive without writing a database or printing data.
  compose exec -T postgres pg_restore --file=/dev/null < "$dir/database.dump"
  (cd "$dir" && sha256sum database.dump > SHA256SUMS && sha256sum -c SHA256SUMS >/dev/null)
}
verify_refs() {
  git fetch --no-tags origin refs/heads/main
  test "$(git rev-parse FETCH_HEAD)" = "$main_sha"
  git fetch --no-tags origin refs/heads/feature/service-vans-management
  test "$(git rev-parse FETCH_HEAD)" = "$CANDIDATE"
  test "$(git rev-parse HEAD)" = "$main_sha"
  test "$(git branch --show-current)" = main
  git diff --quiet HEAD
}
verify_runtime() {
  test "$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' https://staging.amarok-ce.com/version.txt)" = "$main_sha"
  curl -fsS --max-time 15 https://staging.amarok-ce.com/health >/dev/null
  local health
  health="$(curl -fsS --max-time 15 https://staging-api.amarok-ce.com/health)"
  grep -Fq '"status":"ok"' <<< "$health"
  grep -Fq '"database":"connected"' <<< "$health"
  compose config --quiet
  test "$(query 'SELECT current_database()')" = amarok_one
  test "$(query 'SELECT current_setting($$server_version_num$$)::int / 10000')" = 16
  test "$(compose ps -q postgres)" = "$db_container"
  test "$(compose ps -q api)" = "$api_container"
  test "$(sudo -n docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$db_container")" = amarok-one-staging
  test "$(sudo -n docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$db_container")" = postgres
  compose exec -T api node -e 'const u = new URL(process.env.DATABASE_URL); if(u.hostname !== "postgres" || u.pathname !== "/amarok_one" || u.searchParams.get("schema") !== "public") process.exit(1)'
}
verify_pending() {
  applied_manifest > "$work/applied.txt"
  compare_history "$work/before.txt" "$work/applied.txt" live-before
  assert_absent
}
verify_after() {
  applied_manifest > "$work/applied.txt"
  compare_history "$work/after.txt" "$work/applied.txt" live-after
  verify_columns
}
verify_columns() {
  test "$(query "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='inventory_locations' AND ((column_name IN ('vehicleModel','licensePlate') AND data_type='text' AND is_nullable='YES') OR (column_name IN ('inspectionExpiresAt','lastServiceAt') AND data_type='date' AND is_nullable='YES') OR (column_name='lastServiceKm' AND data_type='integer' AND is_nullable='YES') OR (column_name='serviceVanTools' AND data_type='ARRAY' AND udt_name='_text' AND is_nullable='NO'))")" = 6
  test "$(query "SELECT count(*) FROM pg_constraint WHERE conrelid='public.inventory_locations'::regclass AND conname='inventory_locations_service_km_non_negative' AND contype='c' AND convalidated AND regexp_replace(pg_get_expr(conbin,conrelid), '[()[:space:]]', '', 'g')='\"lastServiceKm\"ISNULLOR\"lastServiceKm\">=0'")" = 1
  test "$(query 'SELECT count(*) FROM public.inventory_locations WHERE "vehicleModel" IS NOT NULL OR "licensePlate" IS NOT NULL OR "inspectionExpiresAt" IS NOT NULL OR "lastServiceAt" IS NOT NULL OR "lastServiceKm" IS NOT NULL OR cardinality("serviceVanTools") <> 0')" = 0
}
main() {
  local mode="$1" main_sha="$2" run="$3" prior="$4"
  check_arguments "$mode" "$main_sha" "$run" "$prior"
  umask 077
  cd /home/ubuntu/amarok-one
  verify_refs
  local db_container api_container work prisma root dir receipt dbid dbsize free_kb
  db_container="$(compose ps -q postgres)"
  api_container="$(compose ps -q api)"
  test -n "$db_container" && test -n "$api_container"
  verify_runtime
  dbid="$(query 'SELECT system_identifier FROM pg_control_system()')"
  [[ "$dbid" =~ ^[0-9]+$ ]]
  work="$(mktemp -d /tmp/amarok-van-migration.XXXXXX)"
  WORK_CLEANUP="$work"
  trap 'if [[ "$WORK_CLEANUP" == /tmp/amarok-van-migration.* ]]; then rm -rf -- "$WORK_CLEANUP"; fi' EXIT
  git archive "$CANDIDATE" apps/api/prisma/schema.prisma apps/api/prisma/migrations | tar -x -C "$work"
  prisma="$work/apps/api/prisma"
  test "$(git hash-object "$prisma/migrations/$MIGRATION/migration.sql")" = "$MIGRATION_BLOB"
  manifest apps/api/prisma/migrations > "$work/before.txt"
  test "$(wc -l < "$work/before.txt")" = 32
  manifest "$prisma/migrations" > "$work/after.txt"
  test "$(wc -l < "$work/after.txt")" = 33
  grep -Fv "$MIGRATION|" "$work/after.txt" > "$work/candidate-before.txt"
  compare_history "$work/before.txt" "$work/candidate-before.txt" candidate-history
  cmp apps/api/prisma/migrations/migration_lock.toml "$prisma/migrations/migration_lock.toml"
  verify_pending
  root="$HOME/.amarok-staging-backups"
  test ! -L "$root"
  if [[ ! -d "$root" ]]; then mkdir -m 700 "$root"; fi
  test -O "$root" && test "$(stat -c %a "$root")" = 700
  if [[ "$mode" == apply ]]; then
    receipt="$root/service-vans-$prior"
    test -d "$receipt" && test ! -L "$receipt" && test -O "$receipt"
    test "$(stat -c %a "$receipt")" = 700
    printf '%s\n' "$main_sha" "$CANDIDATE" "$dbid" > "$work/expected-receipt.txt"
    cmp "$work/expected-receipt.txt" "$receipt/preflight-verified.txt"
    (cd "$receipt" && sha256sum -c SHA256SUMS >/dev/null)
  fi
  dbsize="$(query 'SELECT pg_database_size(current_database())')"
  free_kb="$(df -Pk "$root" | awk 'NR==2 {print $4}')"
  [[ "$dbsize" =~ ^[0-9]+$ && "$free_kb" =~ ^[0-9]+$ ]]
  test "$free_kb" -ge "$(( 2 * dbsize / 1024 + 1048576 ))"
  dir="$root/service-vans-$run"
  mkdir -m 700 "$dir"
  fingerprint > "$dir/before.txt"
  backup_db "$dir"
  fingerprint > "$dir/after-backup.txt"
  cmp "$dir/before.txt" "$dir/after-backup.txt" || die 'Data changed during backup; stop without migrating.'
  verify_refs
  verify_runtime
  verify_pending
  if [[ "$mode" == preflight ]]; then
    printf '%s\n' "$main_sha" "$CANDIDATE" "$dbid" > "$dir/preflight-verified.txt"
    echo "STAGING_VANS_PREFLIGHT_VERIFIED=$run"
    return
  fi
  # Use the already-running, verified main API image, not candidate executable
  # code. Mount only the reviewed Prisma schema and migrations read-only.
  local active_image
  active_image="$(sudo -n docker inspect --format '{{.Image}}' "$api_container")"
  test "$active_image" = "$(sudo -n docker image inspect --format '{{.Id}}' amarok-one-staging-api:latest)"
  fingerprint > "$dir/immediately-before.txt"
  cmp "$dir/before.txt" "$dir/immediately-before.txt" || die 'Data changed since backup; stop.'
  compose run --rm --no-deps --no-build --pull never -T --entrypoint sh \
    -v "$prisma:/app/prisma:ro" api -ec 'prisma migrate deploy --schema=/app/prisma/schema.prisma' </dev/null
  verify_after
  fingerprint > "$dir/after.txt"
  cmp "$dir/before.txt" "$dir/after.txt" || die 'Post-migration data comparison failed; stop, do not restore automatically.'
  verify_runtime
  printf '%s\n' "$main_sha" "$CANDIDATE" "$dbid" > "$dir/migration-verified.txt"
  echo "STAGING_VANS_MIGRATION_VERIFIED=$CANDIDATE"
  cut -d '|' -f 1,2 "$dir/after.txt"
}

self_test() {
  [[ "$CI" == true && "$1" =~ ^[a-f0-9]{12,64}$ ]] || die 'CI fixture only.'
  umask 077
  local container="$1" temp
  temp="$(mktemp -d)"
  TEST_CLEANUP="$temp"
  trap 'rm -rf -- "$TEST_CLEANUP"' EXIT
  check_arguments preflight "$CANDIDATE" 123-1 ''
  check_arguments apply "$CANDIDATE" 124-1 123-1
  if (check_arguments apply "$CANDIDATE" 124-1 '../bad'); then die 'Unsafe receipt accepted'; fi
  if (check_arguments preflight "$CANDIDATE" 124-1 123-1); then die 'Unexpected receipt accepted'; fi
  printf 'one|checksum\n' > "$temp/one"
  cp "$temp/one" "$temp/two"
  compare_history "$temp/one" "$temp/two"
  printf 'extra|checksum\n' >> "$temp/two"
  if (compare_history "$temp/one" "$temp/two"); then die 'Unexpected pending migration accepted'; fi
  printf '20260101000000_known|expected\n20260102000000_missing|expected\n' > "$temp/expected"
  printf '20260101000000_known|different\n20260103000000_extra|secret-sentinel\n' > "$temp/actual"
  if (compare_history "$temp/expected" "$temp/actual" live-before) 2>"$temp/diagnostic"; then
    die 'Checksum mismatch accepted'
  fi
  grep -Fxq 'Migration manifest comparison failed: live-before' "$temp/diagnostic"
  grep -Fxq 'Checksum differs: 20260101000000_known' "$temp/diagnostic"
  grep -Fxq 'Missing expected migration: 20260102000000_missing' "$temp/diagnostic"
  grep -Fxq 'Unexpected migration names: 1' "$temp/diagnostic"
  if grep -Eq 'secret-sentinel|different|[0-9]+_extra' "$temp/diagnostic"; then
    die 'Unexpected diagnostic metadata leaked'
  fi
  # Override compose only in the isolated CI fixture, never in the live path.
  compose() {
    test "$1" = exec && test "$2" = -T && test "$3" = postgres
    shift 3
    docker exec -i "$container" "$@"
  }
  test "$(query 'SELECT current_database()')" = service_vans_backup_fixture
  compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d service_vans_backup_fixture <<'SQL'
CREATE TABLE customers(id int);
CREATE TABLE inventory_items(id int);
CREATE TABLE inventory_locations(id int, type text, "assignedUserId" text);
CREATE TABLE _prisma_migrations(migration_name text, checksum text, finished_at timestamptz, rolled_back_at timestamptz);
INSERT INTO customers VALUES (123);
INSERT INTO inventory_items VALUES (456);
INSERT INTO inventory_locations VALUES (789, 'SERVICE_VAN', 'fixture-user');
SQL
  mkdir -m 700 "$temp/backup"
  backup_db "$temp/backup"
  compose exec -T postgres createdb -U fixture service_vans_backup_restore
  compose exec -T postgres pg_restore -U fixture -d service_vans_backup_restore --exit-on-error --single-transaction < "$temp/backup/database.dump"
  test "$(compose exec -T postgres psql -X -At -U fixture -d service_vans_backup_restore -c 'SELECT id FROM customers')" = 123
  test "$(git hash-object "$FIXTURE_MIGRATION")" = "$MIGRATION_BLOB"
  assert_absent
  fingerprint > "$temp/data-before.txt"
  compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d service_vans_backup_fixture < "$FIXTURE_MIGRATION"
  verify_columns
  fingerprint > "$temp/data-after.txt"
  cmp "$temp/data-before.txt" "$temp/data-after.txt"
  echo 'STAGING_VANS_BACKUP_FIXTURE_VERIFIED'
}
# When streamed over SSH, parse all functions before a child consumes stdin.
if [[ "$#" == 2 && "$1" == self-test ]]; then
  self_test "$2" </dev/null
else
  test "$#" = 4
  main "$@" </dev/null
fi
