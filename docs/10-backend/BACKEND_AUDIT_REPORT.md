# BuildMatch backend audit and Phase 1 closure

**Closure date:** 2026-11-27
**Branch / baseline HEAD:** `develop` / `d2c9cec6e645cad933643ba258b5fa256ae4e993`
**Remote project:** `enhnyxwdcbodifynlstf` (read-only checks only)
**Scope:** local database security implementation, PostgreSQL 17.12 migration/runtime validation, application test/lint/build, and read-only remote advisor snapshot.

## Result

**Local Phase 1 security closure is verified.** The ten-migration chain passes two clean initialization cycles on PostgreSQL 17.12. The real database harness reports 38 passed and 0 failed security assertions; current application tests report 42 passed across 13 files; lint and production build pass. No known critical/high local database security defect identified in the reviewed scope remains open.

This is not a remote rollout approval. Supabase Remote was not modified. Remote history still ends at migration `20261117000002`, and the remote advisors therefore continue to report the previous schema. The four unapplied local migrations (three previously pending plus the Phase 1 closure migration) require Project Leader review and a separately approved deployment. Remote leaked-password protection and Auth dashboard items remain external settings work.

## Verified implementation findings and corrections

| Finding | Local correction | Verification |
|---|---|---|
| Authenticated clients could set change-request status/decision fields during INSERT. | The new migration grants only request content/participant columns; the row check requires a participant, `submitted` status and null decision metadata. `executionService.submitChangeRequest` now relies on the database default. | Valid landowner insert returns undecided `submitted`; forged status and nonparticipant insert are rejected. |
| Milestones could be inserted already submitted/approved or with timestamps/rework metadata. | INSERT column allowlist excludes server-owned fields and policy requires initial `pending`, null transition fields, and project owner/admin. | Pending owner insert passes; forged `approved` insert fails. Existing update RPC transition checks continue to pass. |
| Project lifecycle `status` was directly updateable, and publish service used that direct path. | Status has no client UPDATE/INSERT grant. Added owner/admin `publish_project` RPC restricted to `draft` → `open_for_proposals`; frontend service calls it. | Direct status UPDATE denied; owner publication succeeds; stranger publication denied. |
| Authenticated and anonymous roles had broad default table grants. | Revoke public/anon/authenticated table grants, then grant only application SELECT and explicit per-table column writes/deletes. Anonymous has no public application-table grants. RLS remains enabled and in force. | Catalog privilege checks and anonymous denial tests pass. No broad CRUD grant was added. |
| Client audit-log INSERT policy contradicted the immutable audit-log contract. | Dropped client INSERT policy; authenticated has no audit-log write grants. Definer workflow RPCs retain their privileged audit inserts. | Direct privilege checks pass; proposal-selection workflow test passes. |
| Public SECURITY DEFINER role/approval helpers and contractor detail endpoint were exposed as RPC definers. | Moved definer work to fixed-path `private` functions; public wrappers are SECURITY INVOKER. The role helper has no API-role EXECUTE. The private schema is not in exposed API schemas. | Catalog assertions verify helper security modes, fixed paths, and role grants. Approved-profile endpoint remains sanitized. |
| `handle_updated_at` had mutable search_path. | Replaced it with an invoker trigger function pinned to `pg_catalog`. | Catalog test checks the fixed path. |
| Progress INSERT policy did not constrain milestone state, contractor identity, or photo object paths. | Requires assigned contractor, `in_progress` milestone, JSON array, and each path under that package/milestone. No photo count requirement was added. | Valid assigned update passes; wrong object path is denied; milestone transition tests pass. |
| Report/review INSERT metadata and notification UPDATE fields were broader than necessary. | Insert allowlists and checks force pending reports and published verified-completion reviews; only `is_read` is client-updatable on notifications. | Grant matrix checked by migration tests; full DB suite passes. |

## SECURITY DEFINER review

The remote advisor listed nine unique SECURITY DEFINER functions (13 role/function findings). In the local migration chain:

| Function(s) | Decision and local resolution |
|---|---|
| `current_user_role()` | No application service or policy depends on direct access. Public function EXECUTE is revoked from `PUBLIC`, `anon`, and `authenticated`; the internal fixed-path implementation is not granted to API roles. |
| `is_admin()`, `is_approved_contractor()` | RLS policies and workflow routines need privileged reads that bypass table RLS. Their SECURITY DEFINER implementations are in unexposed `private`, use `search_path=pg_catalog`, and query fully qualified tables/`auth.uid()`. Public compatibility wrappers are SECURITY INVOKER; EXECUTE is retained only for policy/RPC use. |
| `get_public_contractor_profile(uuid)` | Public approved-contractor detail is an intentional API contract. Privileged read moved to `private`; exposed wrapper is SECURITY INVOKER and returns only the existing approved, non-sensitive directory fields. EXECUTE remains anon/authenticated. |
| `select_contractor_for_package(uuid,uuid)` | Retained as SECURITY DEFINER for atomic proposal/package/project assignment and audit/notification writes. Fixed path; requires an authenticated project owner/admin, an eligible package, submitted proposal, and approved contractor. Role and concurrency assertions pass. |
| `request_package_handover(uuid)` | Retained for transition and notification writes. Fixed path; requires the assigned contractor/admin and all milestones approved. |
| `approve_package_completion(uuid)` | Retained for package/project completion and notification/audit writes. Fixed path; requires project owner/admin and the valid handover state (except admin override). |
| `decide_change_request(uuid,text,text)` | Retained for decision and package budget/duration writes. Fixed path; authenticated project owner/admin only, submitted request only, approved/rejected decisions only. |
| `admin_verify_contractor(uuid,text,text)` | Retained for verification fields and notification writes. Fixed path; authenticated admin only. Non-admin regression test rejects the call. |

Local-only definer routines added by earlier migrations (`update_milestone_status`, `publish_project_package`, `withdraw_proposal`, Auth trigger) and the new `publish_project` are also individually inspected in the catalog. All 14 SECURITY DEFINER functions have a fixed `search_path`; trigger/transition/RPC grant behavior is regression-tested. `handle_updated_at` is not a definer.

## RLS, views, and Storage

- RLS remains enabled for all 15 public application tables. The matrix in [RLS_SECURITY_MATRIX.md](RLS_SECURITY_MATRIX.md) records row and column-level access.
- `contractor_public_directory` remains `security_invoker=true`; anon has no direct view/table grant. The sanitized `get_public_contractor_profile` function is the intentional public directory endpoint.
- All three buckets remain private: `project-files` 26,214,400 bytes, `verification-docs` 10,485,760 bytes, `progress-photos` 15,728,640 bytes. Existing MIME allowlists and one-hour signed URL cap are preserved.
- Storage SQL tests cover private/public project-file reads, KYC isolation, assigned progress-photo upload and owner read, and stranger write denial. Storage service unit tests cover signed URL construction/expiry. Hosted signed URL issuance remains unverified.

## Environment and test evidence

PostgreSQL 17.12 was live on `127.0.0.1:5433`, isolated under `C:\Users\PC\AppData\Local\Temp\BuildMatch-PG17-Connection-20261127`; live query returned server_version `17.12` and this exact data directory. The runner was updated to reject any server version other than 17.12. PostgreSQL 18 was discovered on disk but was not used as the runtime. Full evidence and limitations are in [POSTGRESQL_17_LOCAL_VALIDATION.md](POSTGRESQL_17_LOCAL_VALIDATION.md).

| Check | Result |
|---|---|
| `npm run test:db` | PostgreSQL 17.12; two clean cycles; all 10 migrations and seed applied twice, zero skipped statements; 38 passed, 0 failed database security assertions. |
| `npm test -- --reporter=dot` | 13 test files, 42 tests passed, 0 failed. |
| `npm run lint` | Passed, exit 0. |
| `npm run build` | Passed, Vite production build; 1,690 modules transformed. |

The Supabase CLI is not installed locally, so local Supabase security advisors were unavailable. The real PostgreSQL catalog assertions provide local function/grant/search-path checks. Remote Security Advisor was rerun read-only at `2026-11-27T13:00:08.764Z`: 1 mutable search-path finding, 4 anon and 9 authenticated SECURITY DEFINER grant findings, and 1 leaked-password-protection finding. These findings describe the unchanged remote schema, not the verified local migration chain. See [BACKEND_TEST_RESULTS.md](BACKEND_TEST_RESULTS.md).

## Remaining items and boundaries

- **Project Leader approval required before remote rollout:** review the four unapplied local migrations, remote schema drift, backup/restore plan, and deployment window. No remote migration was applied.
- **Auth dashboard / Phase 2:** verify hosted Site URL, redirect allowlist, confirmation behavior, recovery links, SMTP delivery/templates, and leaked-password protection. No Auth/SMTP setting changed.
- **Phase 3 / product decision:** decide milestone-template initialization after proposal award; current reviewed selection RPC does not generate milestone rows. No template behavior was invented here.
- Local PG17 binaries and cluster live in Windows Temp and may disappear on cleanup/reboot. The current run was verified; future runs must recheck the version, path, port, and data directory.

No commit or push occurred. Existing teammate/auth edits and untracked user files were preserved.

## Phase 3 read-only refresh — 2026-11-27

Project identity was rechecked as `enhnyxwdcbodifynlstf`, PostgreSQL 17.12.0.000. Remote migration history still contains only the first six local versions; the four later migrations remain pending. Current Security Advisor counts match the earlier snapshot: 1 mutable search path (`public.handle_updated_at`), 4 anon-callable and 9 authenticated-callable SECURITY DEFINER findings, and 1 disabled leaked-password-protection finding. Current Performance Advisor returned 8 unindexed foreign keys, 39 RLS init-plan findings, and 29 unused indexes; Health Advisor returned no findings.

Read-only catalog checks confirmed a missing Auth profile bootstrap trigger, three eligible Auth users without profiles (aggregate only), broad `anon`/`authenticated` table grants on inspected public relations, and legacy direct workflow write policies. No migration, Auth, SMTP, Storage, or other remote setting changed. See [REMOTE_MIGRATION_VERIFICATION.md](REMOTE_MIGRATION_VERIFICATION.md) and the approval-gated [FINAL_REMOTE_DEPLOYMENT_PLAN.md](FINAL_REMOTE_DEPLOYMENT_PLAN.md). Phase 3 is partially complete; hosted remediation is not deployed.
