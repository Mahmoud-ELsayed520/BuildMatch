# Database migration rollout plan

## Local verified chain

The local chain contains ten migrations in filename/timestamp order. PostgreSQL 17.12 on `127.0.0.1:5433` applied every file and seed in each of two clean database cycles; no statements were skipped. The harness models Supabase roles/table grants before applying hardening and now rejects any runtime version other than 17.12. Latest result: 38/38 database assertions. See [POSTGRESQL_17_LOCAL_VALIDATION.md](../../10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md) and [BACKEND_TEST_RESULTS.md](BACKEND_TEST_RESULTS.md).

1. `20261116000001_initial_schema.sql`
2. `20261116000002_rls_policies.sql`
3. `20261116000003_functions_and_rpc.sql`
4. `20261116000004_storage_buckets.sql`
5. `20261117000001_fix_rpc_authorization.sql`
6. `20261117000002_set_view_security_invoker.sql`
7. `20261117000003_limit_milestone_status_updates.sql`
8. `20261117175421_auth_profile_bootstrap.sql`
9. `20261117181620_harden_business_update_paths.sql`
10. `20261127130000_close_security_gaps.sql`

The last four migrations are absent from the read-only remote migration history. No remote DDL or settings were changed.

## New migration rationale

`20261127130000_close_security_gaps.sql` is forward-only. It preserves the three earlier hardening migrations and fixes their remaining gaps by:

- moving necessary SECURITY DEFINER policy reads into fixed-path private helpers and making exposed compatibility wrappers SECURITY INVOKER;
- revoking role helper and user workflow RPC execution from unnecessary roles, including `service_role` for caller-authenticated workflows;
- removing broad anon/authenticated table grants and restoring explicit SELECT, per-column write, and row-delete grants;
- requiring clean initial milestone/change-request/report/review states and scoping progress photos to the exact package/milestone path;
- removing client audit-log INSERT;
- protecting project status and adding the owner/admin `publish_project` transition RPC.

Application contract changes are narrow: `projectService.publishProject(projectId)` uses `publish_project`; `executionService.submitChangeRequest` omits `status` and uses the database default. The public service method signatures remain the same.

## Existing hardening migration dependencies

| Migration | Dependency and effect | Validation |
|---|---|---|
| `20261117000003_limit_milestone_status_updates.sql` | Requires schema/RLS/RPC migrations; revokes direct milestone UPDATE and adds status transition endpoint. | Existing migration and timestamp/role/state tests pass on PG17.12. |
| `20261117175421_auth_profile_bootstrap.sql` | Requires profiles, contractor profiles, Auth user table and timestamp function; installs trigger and safe legacy backfill. | Signup/backfill/self-admin denial tests pass. |
| `20261117181620_harden_business_update_paths.sql` | Requires package/proposal/change-request schema and selection/withdrawal RPCs; limits package/proposal writes and removes change-request UPDATE. | Package/proposal RPC tests and new insert-integrity tests pass. |
| `20261127130000_close_security_gaps.sql` | Requires all nine above, including transition/workflow functions, tables, view, and test-shim Supabase roles. | Two clean PG17.12 cycles; 38 assertions pass. |

Migrations are applied once in order by normal Supabase migration history; the test harness validates clean initialization twice, not reapplication over an already migrated production database. No applied file was rewritten.

## Deployment gate (not authorized/performed in Phase 1)

Project Leader must review the four unapplied files, compare remote drift, approve an exact rollout window, and confirm backup/PITR plus a rehearsed restore plan. Supabase Remote remains read-only for this task. Do not deploy based solely on the local results.

Before any later approved rollout:

1. Verify the remote project and exact migration history/schema diff without modifying it.
2. Prepare a backup/export and verified restore procedure; record pre-deploy counts and schema state.
3. Apply only through an explicitly approved release path, in timestamp order.
4. Check migration history, RLS flags, grants/column ACLs, function paths/EXECUTE, and `security_invoker` view option.
5. Run security advisors and examine each remaining item; do not suppress or blanket-revoke findings.
6. Validate owner, assigned contractor, unrelated user, admin, and anonymous workflows on staging.
7. Separately verify hosted Auth confirmation/recovery, redirect allowlist, SMTP delivery/templates, and leaked-password protection. None was changed here.

Rollback should use a reviewed forward correction or a Project Leader-approved restore decision; do not blindly reverse access-control changes or restore over later writes.

## Phase 1 remote status

Remote migration list still ends at `20261117000002`. The four later local migrations, including the Auth bootstrap and security closure, remain pending. Remote Security Advisor still reflects the old schema: mutable `handle_updated_at` path; 4 anon and 9 authenticated SECURITY DEFINER role/function findings; leaked-password protection disabled. These are read-only observations and not proof that local fixes were deployed.

## Phase 3 preflight refresh (2026-11-27)

The read-only project lookup confirmed target `enhnyxwdcbodifynlstf` (`ACTIVE_HEALTHY`, PostgreSQL 17.12.0.000); remote migration history remains six of ten. Catalog review found no Auth bootstrap trigger and three supported Auth users without a profile row (aggregate-only count). It also confirmed broad public relation ACLs and legacy direct writes on milestones, change requests, packages, and proposals. Current remote advisor counts are unchanged: 1 mutable search path, 4 anon and 9 authenticated SECURITY DEFINER, and 1 leaked-password warning. Current performance findings are 8 unindexed foreign keys, 39 auth RLS init-plan warnings, and 29 unused indexes; Health Advisor returned none.

The Supabase CLI is not installed, so `--help`, `migration list --remote`, and canonical `db diff --remote` were not available; migration history was obtained from the read-only Supabase migration tool and catalog drift was inspected directly. Current backup/PITR plan/status and latest timestamp were unavailable; no backup was requested or taken. This is an approval-gated rollout plan, not a deployable/release-ready signoff. See [FINAL_REMOTE_DEPLOYMENT_PLAN.md](../../10-backend/FINAL_REMOTE_DEPLOYMENT_PLAN.md), [REMOTE_MIGRATION_VERIFICATION.md](REMOTE_MIGRATION_VERIFICATION.md), and [PHASE_3_FINAL_CLOSURE_REPORT.md](../phase-reports/PHASE_3_FINAL_CLOSURE_REPORT.md).
