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
# Diagnostic catalog of historical Git blobs only. Matching a blob is evidence
# of provenance, not approval to accept historical schema drift or migrate.
# Each record is name|SHA256 of exact SQL bytes|Git blob|historical commit.
history_catalog() {
  cat <<'CATALOG'
20260919110000_equipment_catalog|a2d55206fc53157ce2e55051bc0e6ea64849c369d91444bdc7f3c773015adfc0|7234eaed5166c187b60fd9a27d2f01d786f67f9b|90a751c4e39c173f70bb725d17c9b229e528673c
20260919130000_work_reports|43583ecc52bfb6b39163ac0d8c52b8ec70c45b3ceae103fdc737b069cf9c0e1e|85eb0be7abfd49f6d5cd208470a7883b814c4173|8cb1e986244c617cd097d484479c0b7038e4b35f
20260919173000_work_report_number_sequence|4313b5c7e3adcd1303497d0d9163e18152e31ca9ac1121987e1abc2a1512a861|d382ea4f0e69ead63329cd304f6e60009386fd7a|a89b23f97af4e27f1003d69da451553dd708f2df
20260920123000_customer_sites|d33a3fe7891998e39bc05cfb31921022dceb68df424a8a4b29c0479002f01701|4dc0998943d73e4c3657042bc10436a35e297583|21599f13f9d50af70705e73c80f717e38e885c20
20260921215000_service_call_number_sequence|7c043f180ad42e41cef22040620e61d037b040a872cb9b89f2d3a89ad0736957|06dc9cd095413e6dd483441598b2f17a9627687d|a8c9c7a5acfd0aee216cd75bd107196202a7b6b5
20260922001500_inventory_locations|effbdb2adcf0f13cb4b85d48ee6bb99546397242cfcaaaa999871aa97d08e51b|d1e8f33e0240760e939ae33d8b2cb8e7bdc7acc0|7736d1f6a374e72f6462c38d9132ca737f8a33fc
20260926183000_service_call_number_sequence|4695884dcc1df642188715fb797dfd4857c188be6b3afb68bb3dc8988f1d7ea9|244ded6ef0fbde1aab8e71dd6cf69de818ac1048|2f3d33619c33c83d7daacd23017b29b5b2cace29
20260926184000_customer_number_sequence|1b37d3640fcdd3d2bbe02d43b454e50909c7cd9e2c65f5628732d6b373fc3c2d|d15dcb28645634b91e0b45f2f1210a99f8a633ed|75800d4115fd7689b95578e0848ed5cc2c2a8b90
20261002040000_amarok_operational_numbers|0e664495b5804a0f6479439baa02a0fc90ad6dde1a88c66dd146707d48028146|ad61683e752cdec114fc880b78079a2adecbb0da|6ad256b6ac646afe63141f4ebe4469a813dc4fa2
20261002040000_amarok_operational_numbers|97cfb9101b3c4a857c1d45547d1c62f1a9383b19e77f5797015dbf79f034b459|42f5aac1245937412f73649335e405ccec18c4f8|80cdf43f930fbe196aa3a37d975acc9185aa297c
20261002040000_amarok_operational_numbers|9c9b0ad0c1e5c71c2b7a75b466644b4f7a3aa26617fb083e7d0f57e740c96f93|2facce7c66d13fc80d4f6eaef55a2972ed2a14bb|74ab0ac208221c7434e6f4947ee0e721110a6191
20261002040000_amarok_operational_numbers|cf108a74b2abb7484516913b475204552d4624da1544e4180973b9b450cdff36|f38db8a420e3cf695231899486f6a95e242f6c2a|b8f60cc555a82b4e30d8749684d5f78c2216e916
20261002040000_amarok_operational_numbers|d272db9e0de50816535d92d6bcbb3c7f4b7cc5edbf5bb6bf6275ba6109f59814|c9c666007fae945cc8a517e4d6f27e7c22462de0|d1a1c785227d736a2265f26f7b0491325a40ef1a
20261002040000_amarok_operational_numbers|dac581d5d75fdffffe9da026717415668fcca909932c3a7825fa0ccc04f9d96d|97109d5e8e1147b8a6706120f13c6f6ed4705b1f|d5a172a4d3633448d10dadf37c6d16fa21a9d192
CATALOG
}
verify_history_catalog() {
  local file="$1" name checksum blob commit
  test "$(wc -l < "$file")" = 14
  while IFS='|' read -r name checksum blob commit; do
    [[ "$name" =~ ^[0-9]+_[a-zA-Z0-9_]+$ && "$checksum" =~ ^[a-f0-9]{64}$ ]]
    [[ "$blob" =~ ^[a-f0-9]{40}$ && "$commit" =~ ^[a-f0-9]{40}$ ]]
    test "$(git rev-parse --verify "$commit:apps/api/prisma/migrations/$name/migration.sql")" = "$blob"
    test "$(git cat-file blob "$blob" | sha256sum | cut -d ' ' -f 1)" = "$checksum"
  done < "$file"
}
history_audit_report() {
  # Never print actual DB checksums, unknown names, logs, or customer data.
  # Only exact name+checksum matches in the reviewed Git catalog are disclosed.
  LC_ALL=C awk -F '|' '
    FILENAME==ARGV[1] { expected[$1]=$2; next }
    FILENAME==ARGV[2] { known[$1 SUBSEP $2]=$3; catalog_name[$1]=1; next }
    {
      if (NF!=2 || $1 !~ /^[0-9]+_[a-zA-Z0-9_]+$/ || length($2)!=64 || $2 !~ /^[a-f0-9]+$/) {
        malformed++; next
      }
      if (++seen[$1]>1) duplicates++
      key=$1 SUBSEP $2
      if ($1 in expected && $2==expected[$1]) current++
      else if (key in known) {
        if ($1 in expected) historical_version++; else historical_extra++
        print "Historical Git match: " $1 " blob=" known[key]
      } else if ($1 in expected || $1 in catalog_name) unknown_version++
      else unknown_name++
    }
    END {
      for (n in expected) if (!(n in seen)) missing++
      printf "Current matches: %d\nHistorical version matches: %d\nHistorical extra matches: %d\n", current, historical_version, historical_extra
      printf "Unrecognized names: %d\nUnrecognized versions: %d\nMissing current names: %d\nDuplicate rows: %d\nMalformed rows: %d\n", unknown_name, unknown_version, missing, duplicates, malformed
      if (unknown_name || unknown_version || missing || duplicates || malformed) exit 1
    }
  ' "$1" "$2" "$3"
}
# The reference files below came only from the digest-pinned synthetic artifact
# 18348990361 (run 53010133840, candidate 575479601239...). They are not a
# Staging backup or a license to accept drift. This mode remains diagnostic.
verify_schema_reference() {
  local dir="$1"
  test "$(sha256sum "$dir/service-vans-history-expected-catalog.txt" | cut -d ' ' -f1)" = 604ff877b7dc973c6ec79df4a784c2f0be37e3764e05753a102eda6b80751c5c
  test "$(sha256sum "$dir/service-vans-history-expected-38.txt" | cut -d ' ' -f1)" = e832442518ea08ac36b29729c8095779a45f6d644662e7dbf54f04e672a634e7
  test "$(sha256sum "$dir/service-vans-history-expected-39.txt" | cut -d ' ' -f1)" = 1b9dd6470380e485c6d07649c971d811d8c0133b1c9f1dfb0addf5b01213afbe
  test "$(git hash-object "$dir/service-vans-history-catalog.sql")" = 7c3dc2bcc0c46dce2a3ab9fa25789d5dccea400b
  test "$(wc -l < "$dir/service-vans-history-expected-38.txt")" = 38
  test "$(wc -l < "$dir/service-vans-history-expected-39.txt")" = 39
  test "$(wc -l < "$dir/service-vans-history-expected-catalog.txt")" = 988
  test -s "$dir/service-vans-history-compare.py"
}
schema_catalog_query() {
  # The only input is the exact reviewed read-only SQL from the current main.
  # No row data, sequence values, credentials, or query results enter the log.
  compose exec -T postgres sh -ec \
    'PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    < "$1"
}
verify_legacy_schema_reference() {
  # Exact synthetic overlay from artifact 18354379957, run 53026198601.
  # This reference is a hypothesis until the read-only live audit matches.
  local dir="$1"
  test "$(sha256sum "$dir/service-vans-history-legacy-before.txt" | cut -d ' ' -f1)" = 5763127b8ce721ef825c45af85d437486441ec1face5c0f7987a4c76db393e0f
  test "$(sha256sum "$dir/service-vans-history-legacy-after.txt" | cut -d ' ' -f1)" = 2d6fa691b647f01ce36a3d7fc28e84e2c26060598a1653c52097aab2596130d6
  test "$(wc -l < "$dir/service-vans-history-legacy-before.txt")" = 1124
  test "$(wc -l < "$dir/service-vans-history-legacy-after.txt")" = 1131
}
schema_audit() {
  local dir="$work/schema-reference" file reference=service-vans-history-expected-catalog.txt
  mkdir -m 700 "$dir"
  for file in service-vans-history-expected-catalog.txt service-vans-history-expected-38.txt \
    service-vans-history-expected-39.txt service-vans-history-catalog.sql service-vans-history-compare.py; do
    git show "$main_sha:infrastructure/staging/fixtures/$file" > "$dir/$file"
  done
  verify_schema_reference "$dir"
  if [[ "$mode" == legacy-schema-audit ]]; then
    for file in service-vans-history-legacy-before.txt service-vans-history-legacy-after.txt; do
      git show "$main_sha:infrastructure/staging/fixtures/$file" > "$dir/$file"
    done
    verify_legacy_schema_reference "$dir"
    reference=service-vans-history-legacy-before.txt
  fi
  # Ensure the pinned exact historical 38 contains the same 31 canonical
  # records (plus the independently reviewed seven historical Git records).
  grep -v '^20261002040000_amarok_operational_numbers|' "$work/before.txt" > "$work/canonical31.txt"
  grep -Fxf "$work/canonical31.txt" "$dir/service-vans-history-expected-38.txt" > "$work/matched31.txt"
  cmp "$work/canonical31.txt" "$work/matched31.txt"
  { cat "$dir/service-vans-history-expected-38.txt"; grep "^$MIGRATION|" "$work/after.txt"; } | LC_ALL=C sort > "$work/derived39.txt"
  cmp "$dir/service-vans-history-expected-39.txt" "$work/derived39.txt"
  applied_manifest > "$work/applied.txt"
  compare_history "$dir/service-vans-history-expected-38.txt" "$work/applied.txt" schema-audit-history
  assert_absent
  schema_catalog_query "$dir/service-vans-history-catalog.sql" > "$work/catalog-unsorted.txt" 2>"$work/catalog-errors.txt" \
    || die 'Read-only schema catalog query failed; no change permitted.'
  LC_ALL=C sort "$work/catalog-unsorted.txt" > "$work/catalog-live.txt"
  python3 "$dir/service-vans-history-compare.py" "$dir/$reference" "$work/catalog-live.txt" \
    || die 'Physical schema differs from the reviewed synthetic contract; no change permitted.'
  verify_refs
  verify_runtime
  applied_manifest > "$work/applied-recheck.txt"
  compare_history "$dir/service-vans-history-expected-38.txt" "$work/applied-recheck.txt" schema-audit-history-recheck
  assert_absent
  if [[ "$mode" == legacy-schema-audit ]]; then
    echo 'STAGING_VANS_LEGACY_SCHEMA_AUDIT_EXACT_MATCH (diagnostic only; no preflight receipt)'
  else
    echo 'STAGING_VANS_SCHEMA_AUDIT_EXACT_MATCH (diagnostic only; no preflight receipt)'
  fi
}
# Legacy mode is deliberately separate from the canonical 32/33 path. It
# accepts ONLY the exact 38/39 history and full 1120/1127-row catalog proven
# by audit 53049139672 and the disposable legacy-overlay rehearsal.
legacy_contract() {
  local phase="$1" ref="$2" expected count
  case "$phase" in
    before) expected=38 ;;
    after) expected=39 ;;
    *) die 'Invalid legacy contract phase.' ;;
  esac
  applied_manifest > "$work/legacy-applied.txt"
  compare_history "$ref/service-vans-history-expected-$expected.txt" "$work/legacy-applied.txt" "legacy-$phase"
  schema_catalog_query "$ref/service-vans-history-catalog.sql" > "$work/legacy-catalog.raw" 2>"$work/legacy-catalog.errors" \
    || die 'Legacy physical catalog query failed.'
  LC_ALL=C sort "$work/legacy-catalog.raw" > "$work/legacy-catalog.txt"
  python3 "$ref/service-vans-history-compare.py" "$ref/service-vans-history-legacy-$phase.txt" "$work/legacy-catalog.txt" \
    || die 'Legacy physical catalog differs; no further action permitted.'
  if [[ "$phase" == before ]]; then
    assert_absent
  else
    verify_columns
    count="$(query "SELECT count(*) FROM public._prisma_migrations WHERE migration_name='$MIGRATION'")"
    test "$count" = 1
  fi
}
legacy_fingerprint() {
  local ref="$1" target="$2"
  schema_catalog_query "$ref/service-vans-history-live-fingerprint.sql" > "$work/fingerprint.raw" 2>"$work/fingerprint.errors" \
    || die 'Full public-data fingerprint failed.'
  LC_ALL=C sort "$work/fingerprint.raw" > "$target"
  # Verify that every public table/sequence in the reviewed physical catalog
  # is represented, exactly once. Fingerprints and sequence values never log.
  python3 - "$ref/service-vans-history-legacy-before.txt" "$target" <<'PY'
import json, sys
from pathlib import Path
expected = set()
for line in Path(sys.argv[1]).read_text().splitlines():
    if not line.startswith("["):
        continue
    r = json.loads(line)
    if r[0] == "relation" and r[2] in ("r", "p"):
        expected.add(("table", r[1]))
    elif r[0] == "sequence":
        expected.add(("sequence", r[1]))
actual = []
for line in Path(sys.argv[2]).read_text().splitlines():
    if line.startswith("["):
        r = json.loads(line)
        assert r[0] in ("table", "sequence") and len(r[-1]) == 64
        actual.append(tuple(r[:2]))
if len(actual) != len(expected) or set(actual) != expected:
    raise SystemExit("Full fingerprint coverage differs from reviewed catalog.")
PY
}
legacy_backup() {
  local dir="$1" ref="$2"
  backup_db "$dir"
  # Every reviewed physical table and sequence must be in the protected dump.
  python3 - "$ref/service-vans-history-legacy-before.txt" "$dir/archive.list" <<'PY'
import json, sys
from pathlib import Path
archive = Path(sys.argv[2]).read_text().splitlines()
for line in Path(sys.argv[1]).read_text().splitlines():
    if not line.startswith("["):
        continue
    r = json.loads(line)
    token = None
    if r[0] == "relation" and r[2] == "r":
        token = f" TABLE DATA public {r[1]} "
    elif r[0] == "sequence":
        token = f" SEQUENCE SET public {r[1]} "
    if token and sum(token in a for a in archive) != 1:
        raise SystemExit("Backup archive lacks exactly one reviewed data object.")
PY
}
legacy_no_active_transactions() {
  # Conservative, non-blocking check: never stop or terminate sessions. A
  # subsequent race is detected by the full pre/post fingerprints, not hidden.
  test "$(query "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend' AND xact_start IS NOT NULL")" = 0 \
    || die 'Concurrent database transaction; stop without starting migration.'
}
legacy_receipt_content() {
  printf '%s\n' service-vans-legacy-v1 "$main_sha" "$CANDIDATE" "$dbid" "$dboid" "$db_container"
}
legacy_check_receipt() {
  local receipt="$1" file
  test -d "$receipt" && test ! -L "$receipt" && test -O "$receipt"
  test "$(stat -c %a "$receipt")" = 700
  for file in database.dump SHA256SUMS preflight-verified.txt; do
    test -f "$receipt/$file" && test ! -L "$receipt/$file" && test -O "$receipt/$file"
    test "$(stat -c %a "$receipt/$file")" = 600
  done
  legacy_receipt_content > "$work/expected-legacy-receipt.txt"
  cmp -s "$work/expected-legacy-receipt.txt" "$receipt/preflight-verified.txt" || die 'Wrong legacy receipt identity.'
  (cd "$receipt" && sha256sum -c SHA256SUMS >/dev/null)
}
legacy_guarded_run() {
  local ref="$work/schema-reference" dboid root dir dbsize free_kb active_image
  # Reuse the independently reviewed exact live audit, then re-check throughout
  # this operation. The audit itself cannot create a receipt.
  ( local mode=legacy-schema-audit; schema_audit )
  git show "$main_sha:infrastructure/staging/fixtures/service-vans-history-live-fingerprint.sql" > "$ref/service-vans-history-live-fingerprint.sql"
  test "$(git hash-object "$ref/service-vans-history-live-fingerprint.sql")" = "$(git rev-parse "$main_sha:infrastructure/staging/fixtures/service-vans-history-live-fingerprint.sql")"
  dboid="$(query 'SELECT oid FROM pg_database WHERE datname=current_database()')"
  [[ "$dboid" =~ ^[0-9]+$ ]]
  legacy_contract before "$ref"
  root="$HOME/.amarok-staging-backups"
  test ! -L "$root"
  if [[ ! -d "$root" ]]; then mkdir -m 700 "$root"; fi
  test -O "$root" && test "$(stat -c %a "$root")" = 700
  if [[ "$mode" == legacy-apply ]]; then
    legacy_check_receipt "$root/service-vans-legacy-$prior"
  fi
  dbsize="$(query 'SELECT pg_database_size(current_database())')"
  free_kb="$(df -Pk "$root" | awk 'NR==2 {print $4}')"
  [[ "$dbsize" =~ ^[0-9]+$ && "$free_kb" =~ ^[0-9]+$ ]]
  test "$free_kb" -ge "$(( 2 * dbsize / 1024 + 1048576 ))"
  dir="$root/service-vans-legacy-$run"
  mkdir -m 700 "$dir"
  legacy_no_active_transactions
  legacy_fingerprint "$ref" "$dir/before.txt"
  legacy_backup "$dir" "$ref"
  legacy_fingerprint "$ref" "$dir/after-backup.txt"
  cmp -s "$dir/before.txt" "$dir/after-backup.txt" || die 'Data changed during legacy backup; stop.'
  verify_refs
  verify_runtime
  test "$(query 'SELECT system_identifier FROM pg_control_system()')" = "$dbid"
  test "$(query 'SELECT oid FROM pg_database WHERE datname=current_database()')" = "$dboid"
  legacy_contract before "$ref"
  legacy_no_active_transactions
  if [[ "$mode" == legacy-preflight ]]; then
    legacy_receipt_content > "$dir/preflight-verified.txt"
    echo "STAGING_VANS_LEGACY_PREFLIGHT_VERIFIED=$run"
    return
  fi
  active_image="$(sudo -n docker inspect --format '{{.Image}}' "$api_container")"
  test "$active_image" = "$(sudo -n docker image inspect --format '{{.Id}}' amarok-one-staging-api:latest)"
  legacy_fingerprint "$ref" "$dir/immediately-before.txt"
  cmp -s "$dir/before.txt" "$dir/immediately-before.txt" || die 'Data changed since legacy backup; stop.'
  legacy_no_active_transactions
  run_service_van_prisma "$prisma" </dev/null >"$dir/prisma.log" 2>&1 \
    || die 'Prisma legacy migration failed; inspect protected log on-host; do not retry or restore automatically.'
  legacy_contract after "$ref"
  legacy_fingerprint "$ref" "$dir/after.txt"
  cmp -s "$dir/before.txt" "$dir/after.txt" || die 'Post-migration full data/history/sequence comparison failed; stop, do not restore automatically.'
  verify_runtime
  verify_refs
  test "$(query 'SELECT system_identifier FROM pg_control_system()')" = "$dbid"
  test "$(query 'SELECT oid FROM pg_database WHERE datname=current_database()')" = "$dboid"
  legacy_receipt_content > "$dir/migration-verified.txt"
  echo "STAGING_VANS_LEGACY_MIGRATION_VERIFIED=$CANDIDATE"
  echo "STAGING_VANS_MIGRATION_VERIFIED=$CANDIDATE"
}
# Only fixed, reviewed labels may leave the host. Never print the raw log,
# connection strings, container output, SQL, or unrecognized error text.
legacy_failure_log_report() {
  local log="$1" code found=0
  for code in P1000 P1001 P1002 P1003 P1008 P1009 P1010 P1011 P1012 P1013 P1014 P1017 P2002 P2003 P2024 P3005 P3006 P3008 P3009 P3010 P3011 P3015 P3017 P3018 P3019 P3021 P3022; do
    if LC_ALL=C grep -Eq "(^|[^[:alnum:]])$code([^[:alnum:]]|$)" "$log"; then
      printf 'PRISMA_ERROR_CODE=%s\n' "$code"
      found=1
    fi
  done
  for code in 42P07 42701 42P01 42703 23502 23503 23505 23514 42501 55P03 57014 08006 3D000; do
    if LC_ALL=C grep -Eq "(^|[^[:alnum:]])$code([^[:alnum:]]|$)" "$log"; then
      printf 'POSTGRES_ERROR_CODE=%s\n' "$code"
      found=1
    fi
  done
  if LC_ALL=C grep -Eqi 'unknown (flag|shorthand flag)|flag provided but not defined' "$log"; then
    echo 'FAILURE_CATEGORY=COMPOSE_FLAG'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'invalid mount config|mount source path|bind source path|error mounting' "$log"; then
    echo 'FAILURE_CATEGORY=CONTAINER_MOUNT'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'permission denied|operation not permitted|EACCES' "$log"; then
    echo 'FAILURE_CATEGORY=PERMISSION'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'could not find Prisma Schema|provided --schema.*(does not exist|not found)|schema\.prisma.*no such file' "$log"; then
    echo 'FAILURE_CATEGORY=SCHEMA_PATH'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'prisma: (not found|command not found)|executable file not found' "$log"; then
    echo 'FAILURE_CATEGORY=EXECUTABLE'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'error response from daemon|failed to create (task|container)|OCI runtime' "$log"; then
    echo 'FAILURE_CATEGORY=CONTAINER_RUNTIME'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'schema engine error|error loading shared library|failed to load.*engine' "$log"; then
    echo 'FAILURE_CATEGORY=PRISMA_ENGINE'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'environment variable not found|environment variable.*not set' "$log"; then
    echo 'FAILURE_CATEGORY=ENVIRONMENT'
    found=1
  fi
  if LC_ALL=C grep -Eqi 'network.*not found|network.*unreachable|could not translate host name|can.t reach database server' "$log"; then
    echo 'FAILURE_CATEGORY=NETWORK'
    found=1
  fi
  if [[ "$found" == 0 ]]; then echo 'FAILURE_CATEGORY=UNCLASSIFIED'; fi
}
# One-off diagnostic for the failed, already authorized apply on 01 January.
# Paths are pinned, not inputs; no receipt, migration, restore or restart.
legacy_failure_audit() {
  local ref="$work/schema-reference" dboid root dir file
  ( local mode=legacy-schema-audit; schema_audit )
  dboid="$(query 'SELECT oid FROM pg_database WHERE datname=current_database()')"
  [[ "$dboid" =~ ^[0-9]+$ ]]
  root="$HOME/.amarok-staging-backups"
  test -d "$root" && test ! -L "$root" && test -O "$root"
  test "$(stat -c %a "$root")" = 700
  # Check the old receipt against its original main, not the diagnostic commit.
  ( local main_sha=a79e4a5b49a533f7620068d30de4ff708c6626de; legacy_check_receipt "$root/service-vans-legacy-53069948307-1" )
  dir="$root/service-vans-legacy-53076522647-1"
  test -d "$dir" && test ! -L "$dir" && test -O "$dir"
  test "$(stat -c %a "$dir")" = 700
  for file in database.dump SHA256SUMS before.txt after-backup.txt immediately-before.txt prisma.log; do
    test -f "$dir/$file" && test ! -L "$dir/$file" && test -O "$dir/$file"
    test "$(stat -c %a "$dir/$file")" = 600
  done
  (cd "$dir" && sha256sum -c SHA256SUMS >/dev/null 2>&1)
  cmp -s "$dir/before.txt" "$dir/after-backup.txt"
  cmp -s "$dir/before.txt" "$dir/immediately-before.txt"
  test "$(stat -c %s "$dir/prisma.log")" -le 16777216
  echo 'FAILED_ATTEMPT_BACKUP_AND_PRE_MIGRATION_FINGERPRINTS_VERIFIED'
  legacy_failure_log_report "$dir/prisma.log"
  git show "$main_sha:infrastructure/staging/fixtures/service-vans-history-live-fingerprint.sql" > "$ref/service-vans-history-live-fingerprint.sql"
  test "$(git hash-object "$ref/service-vans-history-live-fingerprint.sql")" = "$(git rev-parse "$main_sha:infrastructure/staging/fixtures/service-vans-history-live-fingerprint.sql")"
  legacy_fingerprint "$ref" "$work/current-fingerprint.txt"
  if cmp -s "$dir/before.txt" "$work/current-fingerprint.txt"; then
    echo 'FAILED_ATTEMPT_FULL_DATA_HISTORY_SEQUENCE_FINGERPRINT_MATCH'
  else
    # This may be legitimate application activity after the failed attempt.
    # Never infer data corruption or authorize another migration from this.
    echo 'FINGERPRINT_DIFFERS_SINCE_FAILED_ATTEMPT'
  fi
  verify_refs
  verify_runtime
  legacy_contract before "$ref"
  echo 'STAGING_VANS_LEGACY_FAILURE_AUDIT_COMPLETE (read-only; no receipt)'
}
# Runs the SAME contract, fingerprint and backup helpers on the already
# reconstructed disposable legacy fixture. No Staging credentials are used.
legacy_fixture_check() {
  [[ "${CI:-}" == true && "${NODE_ENV:-}" == test && "$1" =~ ^[a-f0-9]{12,64}$ ]] || die 'CI fixture only.'
  local container="$1" phase="$2" evidence="$3" db=service_vans_fixture
  local ref=infrastructure/staging/fixtures work
  [[ "$phase" == before || "$phase" == after ]] || die 'Invalid fixture phase.'
  test "$DATABASE_URL" = 'postgresql://fixture:fixture@127.0.0.1:5432/service_vans_fixture?schema=public'
  test "$FIXTURE_DB" = "$db"
  test -d "$evidence"
  umask 077
  work="$(mktemp -d)"
  TEST_CLEANUP="$work"
  trap 'rm -rf -- "$TEST_CLEANUP"' EXIT
  compose() {
    test "$1" = exec && test "$2" = -T && test "$3" = postgres
    shift 3
    docker exec -i -e "POSTGRES_DB=$db" -e POSTGRES_USER=fixture "$container" "$@"
  }
  test "$(query 'SELECT current_database() || CHR(124) || current_user')" = 'service_vans_fixture|fixture'
  verify_schema_reference "$ref"
  verify_legacy_schema_reference "$ref"
  check_arguments legacy-preflight "$CANDIDATE" 123-1 ''
  check_arguments legacy-apply "$CANDIDATE" 124-1 123-1
  if (check_arguments legacy-apply "$CANDIDATE" 124-1 124-1); then die 'Same-run legacy receipt accepted'; fi
  if (check_arguments legacy-preflight "$CANDIDATE" 123-1 123-1); then die 'Unexpected legacy receipt accepted'; fi
  legacy_contract "$phase" "$ref"
  legacy_fingerprint "$ref" "$evidence/guard-$phase.txt"
  if [[ "$phase" == before ]]; then
    mkdir -m 700 "$work/backup"
    legacy_backup "$work/backup" "$ref"
    legacy_fingerprint "$ref" "$work/after-backup.txt"
    cmp -s "$evidence/guard-before.txt" "$work/after-backup.txt"
    local main_sha="$CANDIDATE" dbid=123 dboid=456 db_container="$container"
    legacy_receipt_content > "$work/backup/preflight-verified.txt"
    legacy_check_receipt "$work/backup"
    if (dbid=789; legacy_check_receipt "$work/backup") 2>/dev/null; then die 'Wrong database receipt accepted'; fi
    docker exec "$container" createdb -U fixture service_vans_guard_restore
    docker exec -i "$container" pg_restore -U fixture -d service_vans_guard_restore --no-owner --no-privileges --exit-on-error --single-transaction < "$work/backup/database.dump"
    db=service_vans_guard_restore
    test "$(query 'SELECT current_database() || CHR(124) || current_user')" = 'service_vans_guard_restore|fixture'
    legacy_contract before "$ref"
    legacy_fingerprint "$ref" "$work/restored.txt"
    cmp -s "$evidence/guard-before.txt" "$work/restored.txt"
    docker exec "$container" psql -X -v ON_ERROR_STOP=1 -U fixture -d "$db" -c "SELECT setval('public.work_report_number_seq', 99, false)" >/dev/null
    legacy_fingerprint "$ref" "$work/changed.txt"
    if cmp -s "$work/restored.txt" "$work/changed.txt"; then die 'Sequence change undetected'; fi
    echo 'STAGING_VANS_LEGACY_BACKUP_RESTORE_FIXTURE_VERIFIED'
  else
    cmp -s "$evidence/guard-before.txt" "$evidence/guard-after.txt" || die 'Legacy fixture full fingerprint differs after migration.'
    echo 'STAGING_VANS_LEGACY_GUARD_FIXTURE_VERIFIED'
  fi
}
check_arguments() {
  [[ "$1" == preflight || "$1" == apply || "$1" == history-audit || "$1" == schema-audit || "$1" == legacy-schema-audit || "$1" == legacy-preflight || "$1" == legacy-apply || "$1" == legacy-failure-audit ]] || die 'Invalid mode.'
  [[ "$2" =~ ^[a-f0-9]{40}$ && "$3" =~ ^[0-9]+-[0-9]+$ ]] || die 'Invalid run identity.'
  if [[ "$1" == apply || "$1" == legacy-apply ]]; then
    [[ "$4" =~ ^[0-9]+-[0-9]+$ && "$4" != "$3" ]] || die 'A separate verified preflight receipt is required.'
  else
    [[ -z "$4" ]] || die 'Read-only audit or preflight does not accept a receipt.'
  fi
}

compose() {
  sudo -n docker compose --env-file infrastructure/staging/staging.env \
    -f infrastructure/staging/docker-compose.yml "$@"
}
# Compose run has --build (default false), not --no-build. Retain the
# verified local image, prohibit pulls and dependency starts, and mount only
# the pinned schema read-only. Both guarded paths and the CI rehearsal use it.
run_service_van_prisma() {
  compose run --rm --no-deps --build=false --pull never -T --entrypoint sh \
    -v "$1:/app/prisma:ro" api -ec 'prisma migrate deploy --schema=/app/prisma/schema.prisma'
}
# Actual Compose/Prisma invocation on an isolated PostgreSQL fixture. This
# mode is not in check_arguments or the main-only dispatch allowlist.
legacy_compose_fixture() {
  [[ "$CI" == true && "$NODE_ENV" == test && "$FIXTURE_DB" == service_vans_fixture ]] || die 'CI fixture only.'
  test "$DATABASE_URL" = 'postgresql://fixture:fixture@127.0.0.1:5432/service_vans_fixture?schema=public'
  test "$(git -C candidate rev-parse HEAD)" = "$CANDIDATE"
  test "$1" = "$(realpath candidate/apps/api/prisma)"
  test "$(git hash-object "$1/migrations/$MIGRATION/migration.sql")" = "$MIGRATION_BLOB"
  compose() {
    docker compose -p amarok-vans-compose-fixture -f "$RUNNER_TEMP/service-vans-compose/compose.yml" "$@"
  }
  local image before
  image=amarok-vans-compose-fixture-api:latest
  before="$(docker image inspect --format '{{.Id}}' "$image")"
  compose config --quiet
  test -z "$(compose ps -aq)"
  # Reproduce the old CLI failure with a harmless command, never a migration.
  if compose run --rm --no-deps --no-build --pull never -T --entrypoint sh \
    -v "$1:/app/prisma:ro" api -ec 'exit 91' >"$RUNNER_TEMP/old-compose-flag.log" 2>&1; then
    die 'Old unsupported invocation unexpectedly succeeded.'
  fi
  grep -Eqi 'unknown flag: --no-build|flag provided but not defined.*no-build' "$RUNNER_TEMP/old-compose-flag.log"
  run_service_van_prisma "$1"
  test "$before" = "$(docker image inspect --format '{{.Id}}' "$image")"
  test -z "$(compose ps -aq)"
  echo 'STAGING_VANS_COMPOSE_PRISMA_FIXTURE_VERIFIED'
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
  if [[ "$mode" == history-audit ]]; then
    # This mode cannot issue a preflight receipt or reach backup/apply.
    assert_absent
    applied_manifest > "$work/applied.txt"
    history_catalog > "$work/catalog.txt"
    history_audit_report "$work/before.txt" "$work/catalog.txt" "$work/applied.txt" || die 'Unclassified historical migrations; no change permitted.'
    echo 'STAGING_VANS_HISTORY_AUDIT_COMPLETE (diagnostic only; strict preflight unchanged)'
    return
  fi
  if [[ "$mode" == schema-audit || "$mode" == legacy-schema-audit ]]; then
    # Read-only diagnostic. The strict canonical preflight/apply remain intact.
    schema_audit
    return
  fi
  if [[ "$mode" == legacy-failure-audit ]]; then
    legacy_failure_audit
    return
  fi
  if [[ "$mode" == legacy-preflight || "$mode" == legacy-apply ]]; then
    legacy_guarded_run
    return
  fi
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
  run_service_van_prisma "$prisma" </dev/null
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
  check_arguments history-audit "$CANDIDATE" 123-1 ''
  if (check_arguments history-audit "$CANDIDATE" 123-1 123-1); then die 'Audit accepted a receipt'; fi
  history_catalog > "$temp/catalog.txt"
  verify_history_catalog "$temp/catalog.txt"
  local historical=20261002040000_amarok_operational_numbers
  local current_hash=cf108a74b2abb7484516913b475204552d4624da1544e4180973b9b450cdff36
  local old_hash=0e664495b5804a0f6479439baa02a0fc90ad6dde1a88c66dd146707d48028146
  local extra=20260919110000_equipment_catalog
  local extra_hash=a2d55206fc53157ce2e55051bc0e6ea64849c369d91444bdc7f3c773015adfc0
  printf '%s|%s\n' "$historical" "$current_hash" > "$temp/audit-expected"
  printf '%s|%s\n%s|%s\n' "$historical" "$old_hash" "$extra" "$extra_hash" > "$temp/audit-actual"
  history_audit_report "$temp/audit-expected" "$temp/catalog.txt" "$temp/audit-actual" > "$temp/audit-result"
  grep -Fxq 'Historical version matches: 1' "$temp/audit-result"
  grep -Fxq 'Historical extra matches: 1' "$temp/audit-result"
  grep -Fxq "Historical Git match: $historical blob=ad61683e752cdec114fc880b78079a2adecbb0da" "$temp/audit-result"
  if (compare_history "$temp/audit-expected" "$temp/audit-actual") 2>/dev/null; then die 'Audit weakened strict gate'; fi
  printf '%s|%s\n' '20260101000000_unknown_sentinel' "$old_hash" >> "$temp/audit-actual"
  if history_audit_report "$temp/audit-expected" "$temp/catalog.txt" "$temp/audit-actual" > "$temp/audit-result"; then die 'Unrecognized audit name accepted'; fi
  grep -Fxq 'Unrecognized names: 1' "$temp/audit-result"
  if grep -Eq "unknown_sentinel|$old_hash|$extra_hash" "$temp/audit-result"; then die 'Audit exposed unapproved metadata'; fi
  printf '%s|%s\n' "$historical" "$extra_hash" > "$temp/audit-actual"
  if history_audit_report "$temp/audit-expected" "$temp/catalog.txt" "$temp/audit-actual" > "$temp/audit-result"; then die 'Unrecognized audit checksum accepted'; fi
  grep -Fxq 'Unrecognized versions: 1' "$temp/audit-result"
  printf '%s|%s\n%s|%s\n' "$historical" "$old_hash" "$historical" "$old_hash" > "$temp/audit-actual"
  if history_audit_report "$temp/audit-expected" "$temp/catalog.txt" "$temp/audit-actual" > "$temp/audit-result"; then die 'Duplicate audit entry accepted'; fi
  grep -Fxq 'Duplicate rows: 1' "$temp/audit-result"
  : > "$temp/audit-actual"
  if history_audit_report "$temp/audit-expected" "$temp/catalog.txt" "$temp/audit-actual" > "$temp/audit-result"; then die 'Missing audit entry accepted'; fi
  grep -Fxq 'Missing current names: 1' "$temp/audit-result"
  echo 'STAGING_VANS_HISTORY_AUDIT_FIXTURE_VERIFIED'
  check_arguments schema-audit "$CANDIDATE" 123-1 ''
  if (check_arguments schema-audit "$CANDIDATE" 123-1 123-1); then die 'Schema audit accepted a receipt'; fi
  local refdir=infrastructure/staging/fixtures
  verify_schema_reference "$refdir"
  python3 "$refdir/service-vans-history-compare.py" "$refdir/service-vans-history-expected-catalog.txt" "$refdir/service-vans-history-expected-catalog.txt" > "$temp/schema-match.txt"
  grep -Fxq SCHEMA_CATALOG_EXACT_MATCH "$temp/schema-match.txt"
  python3 - "$refdir/service-vans-history-expected-catalog.txt" "$temp/schema-mismatch.txt" <<'PY'
import json
import sys
from pathlib import Path
rows = Path(sys.argv[1]).read_text().splitlines()
i = next(i for i, row in enumerate(rows) if row.startswith('["column", '))
entry = json.loads(rows[i])
entry[4] = "unknown_actual_definition_sentinel"
rows[i] = json.dumps(entry)
rows.append(json.dumps(["relation", "unknown_actual_relation_sentinel", "r", "p", False, False]))
Path(sys.argv[2]).write_text("\n".join(sorted(rows)) + "\n")
PY
  if python3 "$refdir/service-vans-history-compare.py" "$refdir/service-vans-history-expected-catalog.txt" "$temp/schema-mismatch.txt" > "$temp/schema-diagnostic.txt" 2>&1; then
    die 'Unexpected physical schema was accepted'
  fi
  grep -Fxq 'Changed known catalog rows: 1' "$temp/schema-diagnostic.txt"
  grep -Fxq 'Unexpected catalog rows: 1' "$temp/schema-diagnostic.txt"
  if grep -Fq unknown_actual_ "$temp/schema-diagnostic.txt"; then die 'Unknown schema metadata leaked'; fi
  echo 'STAGING_VANS_SCHEMA_AUDIT_FIXTURE_VERIFIED'
  check_arguments legacy-schema-audit "$CANDIDATE" 123-1 ''
  if (check_arguments legacy-schema-audit "$CANDIDATE" 123-1 123-1); then die 'Legacy audit accepted a receipt'; fi
  verify_legacy_schema_reference "$refdir"
  python3 "$refdir/service-vans-history-compare.py" "$refdir/service-vans-history-legacy-before.txt" "$refdir/service-vans-history-legacy-before.txt" > "$temp/legacy-match.txt"
  grep -Fxq SCHEMA_CATALOG_EXACT_MATCH "$temp/legacy-match.txt"
  if python3 "$refdir/service-vans-history-compare.py" "$refdir/service-vans-history-legacy-before.txt" "$refdir/service-vans-history-legacy-after.txt" > "$temp/legacy-mismatch.txt" 2>&1; then
    die 'Legacy audit accepted a post-migration catalog as before'
  fi
  grep -Fxq 'Unexpected catalog rows: 7' "$temp/legacy-mismatch.txt"
  echo 'STAGING_VANS_LEGACY_SCHEMA_AUDIT_FIXTURE_VERIFIED'
  check_arguments legacy-failure-audit "$CANDIDATE" 123-1 ''
  if (check_arguments legacy-failure-audit "$CANDIDATE" 123-1 123-1); then die 'Failure audit accepted a receipt'; fi
  printf '%s\n' 'Error: P3018' 'Database error code: 42P07' 'unknown flag: --secret-sentinel' 'postgresql://secret-sentinel' 'P9999' > "$temp/failure-log"
  legacy_failure_log_report "$temp/failure-log" > "$temp/failure-report"
  printf '%s\n' 'PRISMA_ERROR_CODE=P3018' 'POSTGRES_ERROR_CODE=42P07' 'FAILURE_CATEGORY=COMPOSE_FLAG' > "$temp/failure-expected"
  cmp "$temp/failure-report" "$temp/failure-expected"
  printf '%s\n' 'unrecognized secret-sentinel' > "$temp/failure-log"
  legacy_failure_log_report "$temp/failure-log" > "$temp/failure-report"
  grep -Fxq 'FAILURE_CATEGORY=UNCLASSIFIED' "$temp/failure-report"
  test "$(wc -l < "$temp/failure-report")" = 1
  echo 'STAGING_VANS_FAILURE_AUDIT_REDACTION_FIXTURE_VERIFIED'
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
elif [[ "$#" == 2 && "$1" == legacy-compose-fixture ]]; then
  legacy_compose_fixture "$2" </dev/null
elif [[ "$#" == 4 && "$1" == legacy-fixture-check ]]; then
  legacy_fixture_check "$2" "$3" "$4" </dev/null
else
  test "$#" = 4
  main "$@" </dev/null
fi
