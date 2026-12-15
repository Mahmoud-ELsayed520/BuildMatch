# Final remote deployment plan — BuildMatch

**Plan status:** prepared from read-only inspection on 2026-11-27. **No remote migration or setting was changed.** Target identity was verified as Supabase project `enhnyxwdcbodifynlstf` (BuildMatch, `eu-west-2`, `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.000`).

> Historical snapshot: this plan predates the Vercel SPA configuration and Production deployment documented in the later [production authentication investigation](../archive/audits/PRODUCTION_AUTH_DEPLOYMENT_REPORT.md). Its statements about the absence of `vercel.json` and deployment status are time-scoped; the Supabase backup, migration, and hosted-auth gates below remain separate and unverified.

## Current preconditions

- Remote migration history contains versions `20261116000001` through `20261117000002` only.
- Four timestamp-ordered local migrations are missing remotely; filenames and impact are below.
- Catalog inspection found untracked differences expected from those missing migrations: no Auth bootstrap trigger, broad `anon`/`authenticated` table ACLs, mutable timestamp-trigger search path, and legacy workflow update policies. No complete `supabase db diff` was possible because the CLI is not installed. The catalog checks are broad but do not prove absence of every out-of-band change.
- Project plan, latest backup timestamp, retention, and PITR status could not be read with available tools. No backup/export was taken or verified. Backup/PITR evidence is a hard precondition before execution.
- The repo has no `.vercel` project config or `vercel.json`; no deployment action is planned.

Supabase’s current backup guide says daily backups apply to Pro/Team/Enterprise (documented access windows: 7/14/30 days respectively); Free projects should maintain logical exports. PITR is an add-on for Pro/Team/Enterprise, with a documented worst-case 2-minute RPO. The plan for this project is unknown, so none of these plan-dependent options is claimed available. Supabase database backups do not include Storage object bytes, and PITR restore replaces current state and causes downtime. See [Database Backups](https://supabase.com/docs/guides/platform/backups). No logical export was created because CLI is absent and no backup operation was approved.

## Exact migration sequence and impact

| Order | Migration | Objects and behavior | Data / operational risk |
|---|---|---|---|
| 7 | `20261117000003_limit_milestone_status_updates.sql` | Revokes direct `UPDATE` from `PUBLIC`, `anon`, and `authenticated` on `milestones`; drops the direct update policy; adds authenticated `update_milestone_status(UUID,TEXT,TEXT)` with row locks, actor checks, valid transitions, and required rework notes. | No table backfill. Catalog ACL/policy/function changes take table/catalog locks; expected brief metadata locks. Existing clients relying on direct milestone updates must use the RPC. |
| 8 | `20261117175421_auth_profile_bootstrap.sql` | Pins `handle_updated_at`; adds a fixed-path `SECURITY DEFINER` trigger on `auth.users`; creates profiles and pending contractor profiles; safe backfill for eligible existing Auth users using `ON CONFLICT DO NOTHING`. | Data-changing migration. Read-only aggregate query found 3 eligible Auth users missing profiles and 0 contractor profiles missing for existing contractor profiles; the backfill is expected to create 3 profiles. Auth metadata is user-controlled; trigger maps only contractor/landowner and cannot create admins. Lock/transaction duration depends on Auth/profile table size and concurrent signup traffic. |
| 9 | `20261117181620_harden_business_update_paths.sql` | Removes direct change-request updates; limits package insert/update columns and state changes; adds package publication and proposal withdrawal RPC paths and proposal submission timestamp trigger. | No bulk backfill identified. Existing clients relying on broad package/proposal/change-request writes may fail after rollout; deploy frontend contract compatibility with coordinated rollout. |
| 10 | `20261127130000_close_security_gaps.sql` | Revokes broad public table ACLs then grants explicit read and narrow column writes; hardens milestone/change-request/progress/review/report insert states; validates progress-photo paths in `progress_updates`; removes audit-log client insert; pins helpers and moves sensitive definer helpers into `private`; revokes unnecessary RPC execution including service-role workflow paths; adds checked project publication RPC. | No table-data rewrite identified. Broad ACL reset and per-column grants affect app tables; policy/function/catalog locks possible. API clients will immediately receive stricter permissions. It does not alter `storage.objects` policies or bucket/provider settings and does not delete Storage objects. |

All four rely on the first six already recorded migrations. Migration 8 requires `profiles`, `contractor_profiles`, `auth.users`, and timestamp function; 9 requires packages/proposals/workflow RPCs; 10 requires the preceding hardened functions and relations. Do not reorder or split this chain without new review.

## Expected advisor state after migration application

Migration 10 should remove the mutable `handle_updated_at` finding and the four anonymous SECURITY DEFINER findings. The local PostgreSQL 17.12 catalog has no public anon-callable definer functions after the chain. Supabase’s exposed-schema advisor is expected to continue flagging **nine authenticated-executable SECURITY DEFINER business RPCs** (intentional transition endpoints) and leaked-password protection remains a separate Auth setting. Each RPC must be reviewed with its exact caller checks and grant list; these warnings are not to be suppressed. Re-run the hosted advisor after each approved change and report actual counts.

The current project’s advisor also reported performance findings: 8 unindexed foreign keys, 39 auth RLS init-plan findings, and 29 unused indexes. These are not in the four migration scope; assess separately after rollout without dropping indexes blindly.

## Backup and recovery gate

Before any DDL, the Project Leader must identify the plan, verify current backup/PITR availability and latest recovery point in the dashboard, and authorize a backup/export operation if required. Record completion, timestamp, location, integrity, retention, restore destination, and tested restore procedure. Supabase database backups exclude Storage object bytes; separately verify object backup/retention. Never test a restore over production. Current evidence is **unknown / not verified**, so rollout is not presently executable.

Rollback is not a blind reverse migration. ACL/policy/function changes can be corrected with a separately reviewed forward migration. A database restore replaces state and may lose later writes; restore only under an incident decision with a recovery point and explicit approval. After restoring, re-verify Auth users/configuration, Storage objects, and application compatibility.

### Restore / rollback decision tree

1. **Before deployment:** if a completed, integrity-checked backup/export and restore procedure are not recorded, stop before the first migration.
2. **If a migration reports an error:** stop the sequence. Re-read remote migration history and inspect the affected catalog/data state read-only. Determine from evidence whether the failed migration committed fully, partially, or not at all; do not assume transactional behavior. Preserve output and do not rerun or repair history automatically.
3. **If the database remains consistent and the failure is isolated:** keep the project online only if the Project Leader approves, then prepare a reviewed forward-fix migration. Re-run local PG17.12 and staging first. Do not reverse grants/policies ad hoc.
4. **If correctness cannot be restored with a forward fix:** assess the verified recovery point, writes since that point, database outage, and separate Storage-object state. Present the loss window and impact to the Project Leader. Restore only with separate explicit restore approval, preferably to a new project first when supported, then reconcile/cut over through an approved plan.
5. **If there is no verified restore point or Storage recovery plan:** stop and escalate; do not improvise a restore or declare rollback available.

## Execution runbook (after approval and backup evidence)

1. Reconfirm target ref, version, migration ledger, and catalog drift immediately before execution.
2. Check the verified backup/PITR prerequisite and freeze unrelated DDL; coordinate a maintenance window for the ACL and Auth-trigger changes.
3. Review the exact local SQL files and checksums against this plan. Use an installed, version-pinned Supabase CLI after discovering its version and `--help`; current CLI v3 defaults database commands to local and hosted operations require an explicit remote target/confirmation. The CLI is currently absent.
4. Apply only the four named migrations in timestamp order. Stop on any error; do not repair migration history or continue after partial failure.
5. After each migration, verify its expected objects/ACL/RLS/function grants before continuing. At the end verify the trigger/backfill counts, no anon app table grants, role-specific column grants, direct UPDATE removal, RPC paths/grants, RLS on all exposed app tables, view invoker option, and Storage policies.
6. Run current Security, Performance, and Health Advisors; classify all findings and compare with baseline below.
7. Run approved dedicated test-account Auth/storage/workflow tests on a non-production branch or staging first. Production account creation, Auth setting edits, SMTP tests, and cleanup require separate explicit scope approval.

Supabase documents migration-list comparison and ordered pushes in [Database migrations](https://supabase.com/docs/guides/deployment/database-migrations). The current [CLI v3 changelog](https://supabase.com/changelog/supabase-cli-v3) says database commands now default to local and hosted changes require explicit remote handling and confirmation.

## Exact approval request

Project Leader approval is required for **only** these schema operations on `enhnyxwdcbodifynlstf`, in this order:

1. `20261117000003_limit_milestone_status_updates.sql`
2. `20261117175421_auth_profile_bootstrap.sql` (includes backfilling 3 eligible existing Auth users into `profiles` based on their stored signup metadata)
3. `20261117181620_harden_business_update_paths.sql`
4. `20261127130000_close_security_gaps.sql`

Approval to apply them is conditional on separately verified backup/recovery readiness, same-day drift recheck, and review of the migration SQL. This request does **not** authorize Auth dashboard changes, SMTP edits, real email sends, test-account creation/deletion, data cleanup, Storage-provider changes, frontend deployment, commit, or push. Those need their own concrete values and explicit approval. Execution remains stopped at the approval gate.
