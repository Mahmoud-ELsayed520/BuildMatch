# Backend test results

**Phase 4 remediation rerun status (2026-12-11):** PostgreSQL 17.12 integration passed with 22 migrations. The real harness ran against a newly initialized isolated cluster; PostgreSQL 18.6 was not used. The application suite, lint, build and PostgreSQL-safety unit tests pass on the current worktree.

**Final Phase 1 run:** 2026-11-27
**Database target:** PostgreSQL 17.12, `127.0.0.1:5433`, isolated Windows Temp cluster. No credentials are used by the report. See [POSTGRESQL_17_LOCAL_VALIDATION.md](../../10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md).

## Commands and exact results

| Command | Result |
|---|---|
| `npm run test:db` | Both clean migration cycles passed. All 10 migrations and seed applied twice, zero skipped statements. **38 database security assertions passed, 0 failed.** |
| `npm test` | **11 files passed; 33 tests passed.** Existing React Router future-flag warnings only. |
| `npm run lint` | Passed, exit 0, no warnings/errors. |
| `npm run build` | Passed, Vite production build; 1,687 modules transformed. |

The database suite uses genuine PostgreSQL, `SET ROLE`, JWT claim simulation, real row policies and ACLs, plus two separate clients for concurrent selection. Its pre-migration role grants model the normal Supabase/PostgREST baseline so the final migration proves it narrows access. This is test-fixture setup only; broad grants are not restored in application migrations.

## Database assertions (38 passed, 0 failed)

Coverage includes Auth trigger/backfill and no metadata-driven admin; trigger and helper EXECUTE restrictions; fixed paths for every SECURITY DEFINER function; narrow authenticated workflow RPC grants with service-role denial; no anonymous application-table grants; no client audit-log writes; change-request participant/initial-state checks; milestone initial-state and transition checks; project direct-status denial and publication RPC; package assignment/publication checks; proposal lifecycle/withdrawal; profile isolation and view security; anonymous/authenticated directory behavior; role constraint; milestone exact column ACLs; milestone owner/contractor/admin/transition/concurrency paths; progress updates on an in-progress assigned milestone plus photo-path validation; project-file and KYC Storage isolation; private bucket/byte-limit assertions; non-admin moderation denial; change-request decision owner enforcement; no contractor self-approval; null-auth rejection; concurrent proposal selection; and counterpart visibility.

The harness tests every migration in sorted timestamp order. It creates a fresh database for each cycle. It does not rerun each individual migration over an already migrated production database, which is not normal Supabase migration behavior.

## SECURITY DEFINER findings and local disposition

The latest read-only remote advisor snapshot (observed `2026-11-27T13:00:08.764Z`) reports:

- `function_search_path_mutable`: `public.handle_updated_at` (1).
- anon-callable definers (4): `current_user_role`, `get_public_contractor_profile`, `is_admin`, `is_approved_contractor`.
- authenticated-callable definers (9): `admin_verify_contractor`, `approve_package_completion`, `current_user_role`, `decide_change_request`, `get_public_contractor_profile`, `is_admin`, `is_approved_contractor`, `request_package_handover`, `select_contractor_for_package`.
- Auth leaked-password protection disabled (1).

On the local chain, `handle_updated_at` is an invoker trigger function pinned to `pg_catalog`. The role and approval helper definer implementations and sanitized public profile read are moved to fixed-path `private` routines; exposed public wrappers use SECURITY INVOKER. `current_user_role` EXECUTE is revoked from API roles. The five business workflow functions remain SECURITY DEFINER because they atomically update protected cross-table state; each has a fixed path, internal actor/resource checks and authenticated-only execute grant. The new and existing user workflow RPCs are denied to `service_role` as well. Catalog tests assert fixed `search_path` on every local definer.

The remote advisor result is unchanged because no remote schema migration occurred. The Supabase CLI is unavailable locally, so Supabase's local advisor could not run. Do not interpret remote findings as local post-migration findings; do not interpret the local catalog suite as a post-deployment remote advisor run.

## Storage and known test boundaries

SQL assertions validate private flags, exact MIME allowlists and byte limits, project-file and verification-document isolation, authorized progress-photo upload/owner read, and stranger upload denial. App tests verify signed URL expiry rejects values over one hour, non-upsert uploads, and path validation; test callers request 300 seconds. Real hosted signed URL generation, Storage HTTP upload content sniffing, Auth SMTP delivery, recovery-link exchange, and dashboard settings are outside this local suite.

No Supabase Remote migration, SQL mutation, Storage setting, Auth setting, SMTP setting, commit, or push occurred.

## Phase 2 local Auth regression run

Run after the local Auth client changes: `npm test -- --reporter=dot` — **12 test files passed, 39 tests passed, 0 failed**. Added explicit redirect-origin/path tests, incomplete signup handling, no-profile-write assertions, active-session password update, and confirmation resend/throttling checks. `npm run lint` passed with zero warnings. `npm run build` passed (Vite transformed 1,690 modules). No database SQL or migration changed in Phase 2, so the PostgreSQL suite was not rerun; the Phase 1 PostgreSQL 17.12 results above remain the database evidence.

These are local mocked app tests/builds. They do not prove hosted email delivery, real confirmation/recovery link exchange, or hosted Auth configuration. Details and caveats are in [PHASE_2_AUTH_EMAIL_CLOSURE_REPORT.md](../phase-reports/PHASE_2_AUTH_EMAIL_CLOSURE_REPORT.md).

## Current final local rerun (2026-11-27)

The current local suite was rerun: `npm test -- --reporter=dot` — **13 files / 42 tests passed / 0 failed**; `npm run lint` — passed with zero warnings; `npm run build` — passed, 1,690 modules transformed. New client configuration coverage checks missing values, HTTPS/local loopback handling, and rejection of service-role/secret keys.

The real database suite was rerun against the isolated loopback cluster after live SQL verified `server_version` = **17.12** and `data_directory` = `C:/Users/PC/AppData/Local/Temp/BuildMatch-PG17-Connection-20261127`. It applied ten migrations plus seed in two clean cycles and passed **38 security assertions / 0 failed**. The runner was hardened to reject any runtime version other than exactly 17.12; it discovered a PostgreSQL 18 binary on disk, but the live server was PG17.12 and PostgreSQL 18 was not used. No Supabase Remote changes occurred.

The current read-only remote baseline is in [REMOTE_MIGRATION_VERIFICATION.md](REMOTE_MIGRATION_VERIFICATION.md). Remote Auth, migration, Storage, and post-migration tests were not run; those checks need the explicit approval and prerequisites listed in [PHASE_3_FINAL_CLOSURE_REPORT.md](../phase-reports/PHASE_3_FINAL_CLOSURE_REPORT.md).
