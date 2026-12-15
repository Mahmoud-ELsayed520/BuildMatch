# BuildMatch final release report

**Date:** 2026-11-27
**Overall status: REMOTE DATABASE BLOCKED.** Local security, application, and team-handoff work is implemented and verified. Hosted schema hardening, hosted Auth/email checks, a verified recovery point, GitHub remote verification, and production deployment have not been completed. Do not route real users to the current remote backend on the assumption that the local migration state is deployed.

> Historical snapshot: the later [production authentication investigation](PRODUCTION_AUTH_DEPLOYMENT_REPORT.md) records the Vercel SPA routing fix and a successful Production deployment. This report's deployment/configuration statements describe its own earlier checkpoint; account-level sign-in and current hosted database state remain unverified.

## Database and migrations

The local migration chain has ten files, in order:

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

All ten and the seed were applied, in order, in two clean isolated PostgreSQL **17.12** cycles. Each cycle skipped zero statements. The live server query confirmed version `17.12` and the isolated data directory. The test runner now refuses versions other than 17.12. This is local compatibility evidence only.

Remote project `enhnyxwdcbodifynlstf` was last inspected read-only in the earlier Phase 3 audit: the ledger then contained the first six migrations, through `20261117000002`; migrations 7–10 were pending. This execution had no Supabase CLI/authenticated management integration and no local project link, so current remote migration history, schema, backups and advisors could not be rechecked. No Supabase Remote migration or data mutation was performed.

## Security changes and authorization

Local hardening narrows table/column privileges while keeping RLS enabled. Anonymous access to application tables is removed. Workflow state changes use guarded RPCs. Client direct-write attempts on project publication, package assignment/publication, proposal acceptance/withdrawal, protected milestone fields, and change-request decisions are denied; authorized owner, assigned-contractor, reviewer, or administrator RPC paths are covered by local regression assertions.

The local migration also constrains profile/document, progress, report, review, notification, and audit-log writes. `contractor_public_directory` is `security_invoker=true`. Function EXECUTE grants are limited; user-facing workflow RPCs reject `service_role`, and private helper definers use fixed paths. Detailed function-by-function findings and the table matrix are in [BACKEND_AUDIT_REPORT.md](BACKEND_AUDIT_REPORT.md) and [RLS_SECURITY_MATRIX.md](RLS_SECURITY_MATRIX.md).

The prior remote advisor snapshot is **not** a post-fix result: it reported one mutable search path, four anon-callable and nine authenticated-callable SECURITY DEFINER findings, and disabled leaked-password protection. Remote schema remains unchanged, so those hosted findings remain open until migrations and hosted settings are safely applied and advisors rerun. Prior Performance Advisor findings were eight unindexed foreign keys, 39 RLS init-plan notices, and 29 unused indexes; Health Advisor returned no findings. No current Supabase advisor run was possible in this execution. No index changes were made based only on notices.

## Auth, email, and existing accounts

Local Auth routes/services cover Landowner and Contractor signup, pending email confirmation, callback, login, session restoration, logout, password recovery, and role-based routing. Supabase client startup now requires a valid HTTPS URL (or loopback HTTP for local development) and a public anon/publishable key; it rejects missing configuration and service-role/secret keys. The local profile bootstrap migration is covered by PostgreSQL tests.

Hosted signup, confirmation delivery/callback, login/session, recovery email/reset, SMTP behavior, redirect allowlist, and password policy were not exercised. The prior read-only audit found three eligible Auth accounts without profile rows; they were left untouched. The pending bootstrap migration includes a safe legacy backfill, but those rows are not repaired on Remote until that migration is applied under an approved and recoverable rollout.

## Test results

| Command | Result |
|---|---|
| `npm run test:db` with `PG_BIN` set to PostgreSQL 17.12 and isolated `PG_DATA_DIR` | 2 clean cycles; all 10 migrations plus seed applied twice; 38 database security assertions passed, 0 failed. |
| `npm test -- --reporter=dot` | 13 files passed; 42 tests passed, 0 failed. |
| `npm run lint` | Passed; zero warnings/errors. |
| `npm run build` | Passed; Vite transformed 1,690 modules. |
| Supabase Security/Performance/Health Advisors after remote migration | Not run; no remote migration and no Supabase tool access in this execution. Historical read-only results are listed above. |

These four local commands were rerun in this execution: database 2 clean cycles / 38 assertions passed / 0 failed; Vitest 13 files / 42 passed / 0 failed; lint passed; build passed (1,690 modules). React Router future-flag notices appeared in test output and did not fail tests.

Warnings in the test output were React Router future-flag notices; tests passed. No actual SMTP, hosted Storage HTTP upload, browser deployment smoke test, or remote authorization regression test was run.

## Team handoff and integration

[TEAM_HANDOFF_GUIDE.md](TEAM_HANDOFF_GUIDE.md) documents setup, environment variable names, auth flows, role use, service boundaries, test commands, ownership, and known gaps. Team members can continue local frontend work against the shared services and mock/local development setup. They must not infer that Remote has the local security policy or bootstrap trigger yet.

Local service contracts and known product gaps remain documented in [TEAM_INTEGRATION_CONTRACTS.md](../../10-backend/TEAM_INTEGRATION_CONTRACTS.md). Existing files such as the user's untracked ZIP were preserved and excluded from any release staging.

## GitHub and deployment

- Local branch: `develop`, HEAD `d71327f4d56803ad792cd01fe86cd9ba2ce954a6`. `git branch -vv` shows one commit ahead of the cached `origin/develop` reference at `6aff7d8`; this tracking ref may be stale.
- GitHub push status: unverified. `git ls-remote origin refs/heads/develop` could not connect to `github.com:443`; `gh auth status` exited 1. No push was attempted, and remote branch state is unknown. Do not infer a push from the local HEAD.
- Supabase CLI is not installed; `.supabase` contains only telemetry data and no project link. Vercel CLI is installed but `vercel whoami` exits 1; no `vercel.json` or `.vercel` project configuration exists. No deployment URL or production environment verification is available; deployment was not attempted.

## Blockers and required next actions

1. **Remote migration:** confirm a project-associated database recovery point, timestamp, retention/PITR coverage, and a usable restore procedure. Confirm Auth and Storage recovery separately. Then recheck remote migration history/schema drift and review all four pending migrations immediately before an approved rollout. Do not execute until recovery is verified.
2. **Hosted Auth/email:** a Project Leader with dashboard permissions must verify Site URL, redirect allowlist, confirmation/recovery templates, SMTP configuration, rate limits, and leaked-password protection, then run controlled Landowner and Contractor lifecycle tests using authorized test mailboxes.
3. **Remote verification:** after a separately approved migration, verify each migration ledger entry, RLS, ACLs, triggers, function path/EXECUTE, and view options; rerun all three Supabase advisors and scoped role tests. Resolve the three known missing profile rows only through the reviewed migration backfill; do not delete users.
4. **GitHub:** restore `github.com:443` access and authenticate `gh`; fetch current `develop`, inspect its divergence from local (one commit ahead of the cached tracking ref at last inspection), then push only if fast-forward. `.env.local` and the user ZIP are excluded from tracking/commits.
5. **Deployment:** authenticate Vercel CLI or provide the existing project connection; verify production environment variable names/values in its dashboard (never in source/logs) and Auth callback URLs. Deploy only after the hosted backend gates above pass; record and test the actual URL.

**Recommendation:** the team may continue local development using the documented service contracts. The team should not use real accounts/email or depend on the remote backend's security closure until the blockers above are completed and documented.

## Change inventory for this execution

- Updated: `.env.example`, `README.md`, auth/routing/context/service source and tests, contractor/execution feature modules, Supabase client and PostgreSQL test harness, backend reports and rollout documents.
- Added: auth confirmation/recovery screens and form, project/Supabase client tests, auth redirect utilities/tests, migration `20261127130000_close_security_gaps.sql`, `TEAM_HANDOFF_GUIDE.md`, and this report.
- Deleted: none.
- `.env.local` was not read or staged; `.env.example` contains placeholders only. The untracked ZIP was not staged.
