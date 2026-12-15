# Phase 1/3 — PostgreSQL 17.12 security closure report

**Result: COMPLETE locally; remote rollout remains approval-gated.**
**Date:** 2026-11-27
**Branch / starting HEAD:** `develop` / `d2c9cec6e645cad933643ba258b5fa256ae4e993`
**Database validation target:** PostgreSQL 17.12, `127.0.0.1:5433`, isolated data directory under Windows Temp.
**Remote:** Supabase project `enhnyxwdcbodifynlstf`, read-only advisor/history inspection only.

Phase 1 closes the confirmed local database integrity/security gaps. It does not deploy or change Supabase Remote, Auth, SMTP, hosted Storage settings, or start Phase 2/3. Remote still has the earlier schema and requires separate Project Leader approval before rollout.

## Verified starting baseline

- Branch was `develop`, HEAD `d2c9cec6e645cad933643ba258b5fa256ae4e993`.
- Pre-existing modified teammate/auth files and untracked ZIP/docs/auth pages were present and preserved; no branch change, stash, reset, cleanup, commit, or push occurred.
- The repository initially had nine ordered migrations and three pending hardening migrations. Existing remote migration history stopped after `20261117000002`.
- The PG17 runtime was rechecked before use: `version()` returned PostgreSQL 17.12; `SHOW data_directory` returned `C:/Users/PC/AppData/Local/Temp/BuildMatch-PG17-Connection-20261127`; endpoint was loopback port 5433. PostgreSQL 18 on port 5432 was not used or altered.
- Existing baseline test evidence had 33 assertions; Phase 1 expanded and reran the current harness.

## Findings closed

| Before | Correction | After / test evidence |
|---|---|---|
| Default Supabase table grants allowed broad anon/authenticated CRUD even where RLS limited rows. | Revoke table grants for `PUBLIC`, `anon`, `authenticated`, then issue application SELECT plus per-column write/delete grants. | No anonymous public application-table grants; authenticated writes limited by column and RLS; DB assertions pass. |
| Change-request INSERT allowed forged terminal status/decision metadata; clients could UPDATE under the prior policy. | INSERT allows only request content/identity fields; status defaults to `submitted`; policy requires authorized project participant and null decision fields; direct UPDATE remains revoked. | Valid participant request starts undecided; forged status and nonparticipant request fail; owner/admin decision RPC remains. |
| Milestone INSERT could start in a forged state with client timestamps/rework metadata. | Restrict columns and require `pending` with null transition metadata for owner/admin. Existing state transitions stay on RPC. | Owner can insert a pending milestone; forged approval is denied. Owner/contractor/admin transition tests pass. |
| Project status was directly writable and `publishProject` used direct UPDATE. | Revoke client status writes and add `publish_project`, which checks signed-in owner/admin and only permits draft publication. | Direct status UPDATE fails; owner draft publication passes; stranger publication fails. |
| Progress update INSERT did not require valid milestone state or constrain photo paths. | Require assigned contractor, in-progress milestone, JSON array and package/milestone-scoped object paths. No photo count requirement. | Valid progress submission passes; invalid photo path fails; transition test passes. |
| Report/review initial status and moderation metadata were client controlled; notifications had broader UPDATE rights. | Restrict INSERT columns and initial states; notifications permit only own `is_read` updates. | No report resolution data or review moderation fields can be forged in initial insert; grant assertions pass. |
| Audit log INSERT policy allowed an admin API user to create arbitrary history. | Drop client INSERT policy and grant; privileged workflow functions still write audit entries. | Authenticated write privilege is absent; assignment regression remains green. |
| Public helper RPCs ran SECURITY DEFINER and `current_user_role` was broadly callable. | Move required definer reads to fixed-path private helpers; public helpers become invoker wrappers; revoke `current_user_role` EXECUTE. Private schema remains outside exposed API schemas. | All helper security modes/path/grants checked; no `current_user_role` API route. Sanitized profile lookup remains intentionally public. |
| `handle_updated_at` search path mutable. | Replace with invoker trigger function pinned to `pg_catalog`. | Fixed path confirmed locally; remote finding persists because remote was not changed. |
| Authenticated business RPCs also had unnecessary `service_role` EXECUTE grants. | Revoke service-role execution from the nine named user workflow RPCs; authenticated caller checks remain in function bodies. | Function grant assertion checks anonymous denial, authenticated access, and service-role denial. |

## SECURITY DEFINER findings, individually

Remote advisor result has nine unique function names, producing four anon and nine authenticated findings:

| Remote finding | Local resolution |
|---|---|
| `public.handle_updated_at` mutable path | Now SECURITY INVOKER with `search_path=pg_catalog`; not a definer. |
| `public.current_user_role()` callable by anon/authenticated | API EXECUTE revoked. No frontend/service consumer or policy dependency was found. Internal private implementation is not granted to API roles. |
| `public.is_admin()` callable by anon/authenticated | Public wrapper is SECURITY INVOKER. Private fixed-path definer performs the RLS-safe role lookup; execute grants exist only for policy evaluation. |
| `public.is_approved_contractor()` callable by anon/authenticated | Same split as `is_admin`; invoker wrapper; fixed-path private lookup is used by RLS and proposal checks. |
| `public.get_public_contractor_profile(uuid)` callable by anon/authenticated | Public API remains, but exposed routine is SECURITY INVOKER; private fixed-path definer returns only approved directory fields. |
| `public.select_contractor_for_package(uuid,uuid)` authenticated | Retained SECURITY DEFINER for atomic proposal/package/project assignment, audit and notification. Fixed path; requires signed-in owner/admin, eligible package, submitted proposal and approved contractor. |
| `public.request_package_handover(uuid)` authenticated | Retained for atomic package transition/notification; requires assigned contractor/admin and all milestones approved. |
| `public.approve_package_completion(uuid)` authenticated | Retained for package/project completion and audit/notification; requires project owner/admin and valid handover state, with the existing admin override. |
| `public.decide_change_request(uuid,text,text)` authenticated | Retained for decision and approved budget/duration updates; requires signed-in owner/admin, submitted request, and approved/rejected decision. |
| `public.admin_verify_contractor(uuid,text,text)` authenticated | Retained to update verification-only fields and notify; requires admin. Non-admin regression rejects it. |

The local chain additionally contains the milestone, package publication, proposal withdrawal, Auth bootstrap and project publication definers. Catalog regression asserts every local SECURITY DEFINER routine has an explicit fixed `search_path`; all privilege-sensitive RPCs are exercised in database tests. Function paths and execute grants are not changed by the migration test shim.

## Migration ordering / PostgreSQL 17.12 results

The original nine migrations were retained unchanged. One forward-only migration was added as `20261127130000_close_security_gaps.sql`, after `20261117181620_harden_business_update_paths.sql`. The exact order is recorded in [DATABASE_MIGRATION_ROLLOUT.md](../audits/DATABASE_MIGRATION_ROLLOUT.md).

On PG17.12, `npm run test:db` executed two full clean database cycles. Each applied all 10 migrations and seed in timestamp order, with zero skipped statements. Result: **38 passed, 0 failed database security assertions**. The second cycle proved clean initialization from an empty DB, not arbitrary replay of migration SQL over an already migrated production schema.

App checks: `npm test` — 11 files/33 tests passed; `npm run lint` — passed; `npm run build` — passed (Vite transformed 1,687 modules). Exact test breakdown is in [BACKEND_TEST_RESULTS.md](../audits/BACKEND_TEST_RESULTS.md).

## Before/after behavior

| Action | Before local closure | After local closure |
|---|---|---|
| Anonymous direct app-table/view access | Broad table grants existed in default baseline; RLS could return no rows but privilege surface was unnecessary. | No anon application table/view grants. Sanitized contractor lookup remains via function. |
| Landowner publishes project | Direct `UPDATE projects.status`. | Authenticated `publish_project(projectId)`; only draft to `open_for_proposals`, owner/admin checked. |
| Participant creates change request | Could provide decision status/metadata at INSERT; prior UPDATE policy broad. | Allowed participant insert defaults to submitted/undecided; decision only through guarded RPC. |
| Owner creates milestone | Could set status/timestamps/rework at INSERT. | Starts pending; transition metadata excluded from client grants and checked by policy. |
| Assigned contractor posts progress | Assignment identity checked but milestone state/photo path insufficiently constrained. | Must be assigned, milestone in progress, photos array paths under exact package/milestone. |
| Contractor package/proposal assignment/status | Direct update privileges/policies were too broad in remote and required review locally. | Narrow draft content columns only; assignment, state, approval and withdrawal use guarded RPCs. |
| Admin audit-log insert | Admin-facing INSERT policy existed. | API roles cannot write audit logs; controlled workflow definers can. |

## Advisor and remote status

Supabase Remote Security Advisor was run read-only at `2026-11-27T13:00:08.764Z` and returned:

- `function_search_path_mutable`: 1 (`public.handle_updated_at`).
- `anon_security_definer_function_executable`: 4 findings.
- `authenticated_security_definer_function_executable`: 9 findings.
- `auth_leaked_password_protection`: 1 finding (disabled).

The first three categories concern the unchanged remote schema. The local fixed-path helper changes are not deployed there. Leaked-password protection requires a separate dashboard change and was intentionally untouched. Supabase CLI is unavailable locally, so the hosted advisor could not be run against the local PG17 harness; local SQL catalog assertions are the available substitute, not an advisor result. No Supabase Remote migration or mutation occurred.

## Exact files changed in Phase 1

- `supabase/migrations/20261127130000_close_security_gaps.sql` (new forward migration).
- `supabase/tests/run_real_postgres_tests.js` (additional regression assertions and tenth migration).
- `src/services/api/projectService.js` (publication now invokes RPC).
- `src/services/api/executionService.js` (change request relies on safe database default).
- `src/services/api/projectService.test.js` (new project publication RPC tests).
- `src/services/api/executionService.test.js` (change-request payload regression).
- `src/services/storage/storageService.test.js` (signed URL cap, non-upsert and object path checks).
- `docs/10-backend/BACKEND_AUDIT_REPORT.md`.
- `docs/10-backend/RLS_SECURITY_MATRIX.md`.
- `docs/10-backend/DATABASE_MIGRATION_ROLLOUT.md`.
- `docs/10-backend/BACKEND_TEST_RESULTS.md`.
- `docs/10-backend/TEAM_INTEGRATION_CONTRACTS.md`.
- `docs/10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md` (updated final run results).
- `docs/10-backend/PHASE_1_SECURITY_CLOSURE_REPORT.md` (this report).

No original migration was edited. Pre-existing teammate files and user-created untracked artifacts were preserved.

## Remaining limitations and approvals

**Requires Project Leader approval before Phase 2/remote rollout:**

1. Approve remote deployment of the four unapplied local migrations after exact drift comparison, backup/PITR review and a scheduled rollout plan. Remote still has old grant/policy state and advisor findings; this remains a production security exposure until deployed.
2. Review hosted Site URL, Auth redirects/confirmation behavior, SMTP sender/provider/templates, recovery-link lifecycle, and leaked-password protection in dashboard. This task made no Auth/SMTP changes.

**Requires product decision before the relevant execution milestone integration:**

- Choose milestone templates and whether assignment should initialize milestones transactionally. Existing RPC does not generate them; Phase 1 did not invent a template policy.

**Environment limitation:** PG17 binaries/data directory are in Windows Temp, not a persistent service. Recheck before future validation; if unavailable, stop rather than use PostgreSQL 18.

**Not verified:** post-migration Supabase advisor; hosted signed URL issuance; hosted Storage HTTP MIME sniffing; Auth email delivery/recovery exchange; remote post-deployment grants/workflows; production data and rollout readiness.

## Safety / next phase gate

Supabase Remote was not modified. No migration was applied remotely. Auth, SMTP and Storage dashboard settings were not changed. No commit or push occurred. Phase 2 and Phase 3 have not started. The exact next prerequisite is a Project Leader decision to approve the reviewed migration rollout and the separate hosted Auth/SMTP verification work; do not treat local completion as remote deployment clearance.
