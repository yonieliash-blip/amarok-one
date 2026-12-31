# Migration baseline review — proposal, not deployment authorization

Status: evidence and remediation design only. Do not execute SQL from this
document or from the diagnostic artifact against a real database.

## Verified evidence (2026-12-31)

- Historical base: `71cab7b59af1769d9ace813c8e0af8db53da27ab`.
- Tested service vans head: `3fc1e9e99842d208c7eafcbe27d24221fe5e66b6`.
- [Fixture run 52906668332](https://github.com/yonieliash-blip/amarok-one/actions/runs/52906668332):
  32 original migration files/checksums verified, disposable backup restored,
  all original migration effects replayed with two narrowly scoped historical
  recovery steps. Migration 33 applied through Prisma on the restored fixture.
  Inventory integration passed; pre/post Prisma drift scripts are identical
  (SERVICE_VANS_NO_ADDITIONAL_PRISMA_DRIFT).
- Artifact 18305886773 (`database-baseline-diagnostic`) is synthetic evidence,
  not a validated baseline, Staging backup or deployable database.
- CI 52906668525 and scoped upgrade fixture passed.
- Raw fresh replay still fails P3018/42P07 at
  `20261001110000_customer_sites_missing_indexes`. Strict baseline alignment
  also fails. Neither is to be marked as passing.
- After index recovery, historical
  `20261006120000_chat_delete_task_archive` fails P3018/23502
  because its permission INSERT omits updatedAt. A temporary default removed
  after the original SQL succeeded in the disposable fixture. No live DB change.

## Forward-only reconciliation design

| Finding | Proposed treatment (review/test only) |
| --- | --- |
| Existing partial unique customer number index | Preserve its uniqueness and deletedAt predicate; Prisma cannot faithfully model it in this version. Never execute the generated CREATE INDEX of the same name. Validate the exact index definition, active duplicate rejection and soft-deleted number reuse independently. |
| Missing document_case_delivery_items.documentVersionId index | Evaluate a new additive index in a separate forward migration with catalog and lock checks. |
| Existing service_calls organizationId/lifecycleState index | Preserve it and assess declaring it in the Prisma model rather than dropping it. |
| Legacy/truncated index and constraint names on direct conversations, document cases, work report attachments, user roles and activity samples | Prefer explicit schema maps to exact existing names when definitions agree. Otherwise use reviewed metadata-only renames in a new migration. Verify validity, columns, uniqueness, predicates and FK actions. |
| document_case_task_links.documentVersionId FK | Original SQL SET NULL; Prisma model RESTRICT. Review intended deletion behavior and document integrity with domain tests before selecting the authoritative behavior. Do not change FK semantics just to make a diff disappear. |

Keep every existing migration byte-for-byte unchanged. A new migration at the end
cannot repair a failure encountered earlier on an empty database. Do not use
unreviewed generated diff SQL, edit existing checksums, drop indexes or data,
or resolve historical migrations on Staging.

## Candidate supported initialization gate

This is a proposed permanent workflow, not permission to replace required checks.

1. Pin a reviewed pre-module commit and all migration checksums. Build a
   deterministic baseline on an empty isolated PostgreSQL 16 instance with
   exactly the verified historical recovery steps, preserving data-migration
   effects and constraints not representable in Prisma.
2. Test the reconciliation separately on a disposable baseline restore.
   Verify all required schema semantics (including partial unique indexes);
   record any Prisma representation limitation explicitly with an exact catalog
   assertion, not a blanket suppression. Fail on any unexpected difference.
3. Verify restore, schema/data integrity, all checksums, migration status,
   new migration application and application integration including isolation.
   Review compatibility with seed and new-environment provisioning.
4. Retain raw historical replay as a visible diagnostic. It cannot become green
   by appending a later migration; it must not be mislabeled, silently skipped,
   or treated as green. Any decision to make a reviewed supported initialization
   path the required green gate instead of raw replay requires explicit approval
   of the changed acceptance contract. Until then, no merge.

## Staging is a separate operation

Even a validated synthetic baseline must never replace existing Staging.
The existing GitHub Actions read-only preflight succeeded (run 52900939226);
it confirms the two site indexes are present but is not a complete history
or backup check. Verify exact environment, current main/head and concurrent
changes, all live applied migration records, no unresolved failures, and only
the authorized service van migration pending. Obtain a protected verified
database backup and confirm a narrowly scoped authorized migration path.
Do not invoke the broad deploy_api_and_migrate operation or alter infrastructure,
permissions or other projects. Do not modify real rows.

After every required gate passes and the safe deployment sequence is verified,
apply only the specifically approved migration, verify existing customer,
inventory and assignment integrity, deploy only Staging and verify exact SHA,
CI, HTTPS, version.txt and STAGING_DEPLOY_VERIFIED. No Production change.

## Decision pending

The service van module has passed its tested migration and integration paths.
The historical raw replay and baseline drift gates remain red. Do not merge
PR #108 or deploy on this evidence alone.
