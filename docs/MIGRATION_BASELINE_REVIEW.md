# Migration baseline review

The owner approved the supported baseline acceptance path on 2026-12-31. It is
not approval to replace an existing database, change the historical migration
files, or execute diagnostic SQL. The raw historical replay is still visible
in its own diagnostic workflow and still fails on the original duplicate index.

## Evidence

- Historical base: `71cab7b59af1769d9ace813c8e0af8db53da27ab`.
- [Run 52906668332](https://github.com/yonieliash-blip/amarok-one/actions/runs/52906668332)
  verified all 32 original checksums, replayed the migration effects, restored
  the synthetic database, and applied only the service van migration.
- The real inventory integration passed and confirmed no additional Prisma
  schema drift. Artifact 18305886773 is diagnostic evidence only.
- The two historical failures are P3018/42P07 at
  `20261001110000_customer_sites_missing_indexes` and P3018/23502 at
  `20261006120000_chat_delete_task_archive`.

## Supported baseline gate

The Service vans migration fixture workflow now uses the guarded baseline
recovery and restore as its verify job. It preserves all historical SQL bytes.
It verifies the exact two legacy corrections on isolated fixture databases,
all migration checksums, restored schema/data, the single pending module
migration, the inventory integration, and the exact expected Prisma differences
both before and after the module upgrade. Any new or altered difference fails.

The separate Legacy raw migration replay (diagnostic) workflow runs the
unmodified historical replay. Its failure is not reclassified as success.
Actual repository branch protection must be inspected independently;
do not change it or bypass it to merge.

The checked-in `apps/api/prisma/baseline-reviewed-drift.txt` is a precise
diagnostic comparison, **not SQL to execute**. It contains only the 19
statements observed in the prior verified run. The supported gate also checks
the historical physical constraints directly, including active customer
number uniqueness, tenant separation, soft-deleted number reuse, lifecycle
index preservation and the document/task foreign key. Synthetic customer
test rows are rolled back. It does not claim a zero Prisma diff.

## Historical differences deliberately preserved

- Customer number: the partial unique index enforces uniqueness only on active
  rows, as documented in the Prisma schema. The generated ordinary index
  statement must never be executed.
- The existing lifecycle index is retained, not dropped.
- Legacy constraint and index names are retained; name changes provide no
  business benefit. The reviewed statements detect unexpected changes.
- The missing document delivery item index is a separate performance concern,
  not part of the service van migration.
- The document/task FK currently uses SET NULL in the database and RESTRICT in
  the Prisma model. Keep the actual database behavior unchanged. The document
  case service archives records rather than hard deleting versions. This
  mismatch remains documented for separate domain review; do not alter the FK
  or the model as part of this module.

## Boundaries

The baseline artifact is for a new, isolated database and is not a live backup.
General fresh-environment provisioning and seed compatibility require separate
verification before using it beyond this test path. No historical migration
files, production runtime schema, business data or role permissions are changed.

Staging remains separately gated: verify actual main/head and pending migration
history, confirm the database identity, obtain a protected backup, use only a
reviewed authorized path for `20261229100000_service_van_details`, preserve
customers, inventory and assignments, and verify the exact deployed SHA,
CI, HTTPS, version.txt and STAGING_DEPLOY_VERIFIED. No broad deployment or
migration command against live data without the preflight.
