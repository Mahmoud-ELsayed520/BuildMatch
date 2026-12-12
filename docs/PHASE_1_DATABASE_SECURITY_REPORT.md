# BuildMatch - Phase 1 Database Security Report

**Date:** 2026-12-11
**Overall status:** `COMPLETE`

## 1. Executive summary

The repository's database and security implementation was reviewed completely at source level. The current migration chain contains **20 migrations** and all 20 migrations were executed successfully twice on an isolated PostgreSQL 17.12 cluster. The final two clean cycles passed 51 real database security tests. Hosted Supabase and real signed-URL behavior remain outside the local integration boundary.

Static review confirmed and corrected three execution/storage defects with a new forward-only migration:

1. Handover could succeed with no milestones.
2. Package completion could be called by an Admin outside `pending_handover`.
3. Verification-document Storage paths were not normalized tightly enough at the Storage policy boundary.

No hosted or production database was changed.

## 2. Initial baseline

- Repository root: `D:/depi/Mahmoud EL Sayed Mohamed/BuildMatch`
- Branch: `codex/contractor-stabilization-v2`
- HEAD: `827fb40311d78ac85a6a303befb9bfd55c715b48`
- `origin/develop`: `d007341838631a7ede397f387c463170e0e928d0`
- Existing tracked/untracked audit and remediation work was preserved.
- No branch switch, commit, push, merge, reset, clean, force-push or hosted migration was performed.

## 3. PostgreSQL environment

### Verified installed runtime

- PostgreSQL 18.6 is installed in its standard Windows installation directory.
- PostgreSQL 18 processes are running on the existing Windows environment.
- Docker is not installed or available.
- `winget` recognizes PostgreSQL 17 package `17.12-3`, but download failed with HTTP 403.
- Direct EDB installer download failed with HTTP 403.

### Isolation decision

No PostgreSQL 18 cluster was used for the real harness. The harness's exact 17.12 and isolated-data-directory safety checks passed on the newly initialized cluster.

## 4. Migration inventory

The actual migration count is **17**:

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
11. `20261211000000_require_package_before_project_publish.sql`
12. `20261211010000_submit_proposal_with_boq.sql`
13. `20261211020000_enforce_rpc_only_proposal_submission.sql`
14. `20261211030000_harden_business_rpc_search_paths.sql`
15. `20261211040000_enforce_project_update_contract.sql`
16. `20261211050000_enforce_verification_document_ownership.sql`
17. `20261211060000_harden_execution_and_storage_paths.sql`
18. `20261211070000_harden_admin_verification_rpc.sql`
19. `20261211080000_harden_package_and_proposal_lifecycle.sql`
20. `20261211090000_complete_execution_lifecycle.sql`

## 5. Migration execution results

| Metric | Result |
|---|---|
| PostgreSQL version | PostgreSQL 17.12 |
| Applied migrations | 20 migrations in each clean cycle |
| Skipped migrations | 0 |
| Failed migrations | 0 |
| Migration regression tests | 51 passed, 0 failed |
| Seed execution | Applied in both cycles |

No migration was claimed as successfully applied, and PostgreSQL 18 was not used as a substitute.

## 6. Static migration review

### Schema and constraints

- Initial schema includes 15 public application relations, foreign keys, unique indexes, check constraints and timestamp triggers.
- Project, package, proposal, milestone, change-request and review lifecycle states have database constraints.
- The proposal active-uniqueness partial index prevents a second active proposal for the same contractor/package.
- Milestone sequence order is unique per package.
- Reviews have a package/reviewer unique constraint.

### Policies and ACL review

- The closure migration narrows broad table privileges and public role grants.
- `anon` application-table privileges are revoked.
- Workflow state transitions remain on RPC paths.
- Proposal direct INSERT/DELETE and proposal-item DML are revoked.
- Milestone direct UPDATE is revoked.
- Change-request direct UPDATE is revoked.
- Project core terms are trigger-protected after draft status.
- Contractor verification metadata is owner-bound.

### SECURITY DEFINER review

Business RPCs retain `SECURITY DEFINER` where cross-table atomicity requires elevation. The relevant functions derive identity through `auth.uid()` and validate owner, assignment or Admin identity internally. Forward migration `20261211060000` pins handover/completion functions to `pg_catalog` and narrows execute grants.

No public table write is used to solve an authorization failure. Existing fixed-path private helpers remain.

## 7. Confirmed vulnerabilities and fixes

| Severity | Object | Exploit scenario | Fix | Regression coverage |
|---|---|---|---|---|
| High | `request_package_handover` | A package with zero milestones passed the count-based unapproved-milestone check. | Require at least one milestone and reject an unapproved milestone; require assigned/in-progress status and assigned contractor. | Harness test added for empty milestones |
| High | `approve_package_completion` | Admin could bypass `pending_handover` through an exception in the status condition. | Require `pending_handover` for every caller, while keeping owner/Admin authorization. | Harness test added for in-progress package completion |
| Medium | Verification Storage policies | An owner could use nested or malformed object names within a contractor folder. | Require one direct `UUID/filename` path for verification select/insert/delete policies. | Harness test added for nested object denial |

## 8. Authorization matrix

| Operation | Anonymous | Landowner A | Landowner B | Approved Contractor A | Approved Contractor B | Unapproved Contractor | Admin |
|---|---|---|---|---|---|---|---|
| Read private project | Deny | Own: allow | Deny | Assigned: allow | Deny | Deny | Allow |
| Modify another owner's project | Deny | Deny B | Deny A | Deny | Deny | Deny | Policy-dependent |
| Submit proposal | Deny | Deny | Deny | Published eligible: allow | Same package: allow if eligible | Deny | Deny |
| Submit unpublished proposal | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Direct proposal creation/BOQ DML | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Select/award package | Deny | Own: allow | Deny | Deny | Deny | Deny | Allow where existing owner/admin contract applies |
| Approve change request | Deny | Own: allow | Deny | Deny | Deny | Deny | Existing owner/admin contract |
| Start/submitted milestone transition | Deny | No start | No start | Assigned: own allowed transitions | Deny | Deny | Review only |
| Contractor approve own milestone | Deny | Not applicable | Not applicable | Deny | Deny | Deny | Deny |
| Owner approve milestone/rework | Deny | Own: allow | Deny | Deny | Deny | Deny | Allow |
| Request handover | Deny | Deny | Deny | Assigned: only with valid milestones | Deny | Deny | Deny by new forward migration |
| Approve completion | Deny | Own pending_handover: allow | Deny | Deny | Deny | Deny | Pending_handover only |
| Change verification status | Deny | Deny | Deny | Deny | Deny | Deny | Allow only through Admin RPC |
| Read another contractor KYC | Deny | Deny | Deny | Deny | Deny | Deny | Allow |

The matrix is source-reviewed and partially represented by historical harness assertions. It is not a claim of a new PostgreSQL 17.12 execution.

## 9. Storage and KYC security

Reviewed Storage buckets:

- `project-files`: private, 25 MiB, PDF/image/DWG allowlist.
- `verification-docs`: private, 10 MiB, PDF/JPEG/PNG allowlist.
- `progress-photos`: private, 15 MiB, JPEG/PNG/WEBP allowlist.

The forward migration tightens verification object insert/select/delete to `contractor_uuid/filename`. Project-file and progress-photo policies remain under source review and are included in the existing harness.

No Storage bucket was made public. No signed URL was created through service-role credentials in browser code.

## 10. Business-rule enforcement matrix

| Rule | Enforcing database object | Runtime evidence |
|---|---|---|
| Project requires at least one package | `publish_project` RPC and package existence check | Verified in two PG17.12 clean cycles |
| Package publish restricted to owner | `publish_project_package` RPC | Verified in two PG17.12 clean cycles |
| Approved contractor proposal only | `submit_proposal_with_boq` + `private.is_approved_contractor` | Verified in two PG17.12 clean cycles |
| Proposal eligible package/project | RPC join/status checks | Verified in two PG17.12 clean cycles |
| Proposal/BOQ atomic submission | `submit_proposal_with_boq` transaction | Verified in two PG17.12 clean cycles |
| Duplicate active proposal | Partial unique index | Source reviewed; covered by proposal RLS/RPC assertions |
| One package contractor and concurrent selection | Package lock + `select_contractor_for_package` | Verified with two separate clients in both cycles |
| Protected project terms after draft | `enforce_project_edit_contract` trigger | Verified in two PG17.12 clean cycles |
| Handover needs milestones and approved state | New handover RPC in migration 17 | Verified positive and negative regression in both cycles |
| Completion stays in pending_handover | New completion RPC in migration 17 | Verified positive and Admin-negative regression in both cycles |
| Contractor cannot approve own milestone | `update_milestone_status` authorization graph | Verified in two PG17.12 clean cycles |
| Only Admin changes verification | `admin_verify_contractor` RPC | Verified in two PG17.12 clean cycles |
| KYC metadata owner/folder binding | Verification INSERT policy + Storage policy | Verified in SQL Storage RLS in both cycles |

## 11. Test results

| Command/check | Actual result |
|---|---|
| `npm test -- supabase/tests/postgresTestSafety.test.js` | 1 file, 5 tests passed |
| `npm test` | 35 files, 173 tests passed |
| `npm run lint` | Passed |
| `npm run build` | Passed, 1,725 modules transformed |
| `node --check supabase/tests/run_real_postgres_tests.js` | Passed |
| `git diff --check` | Passed |
| `npm run test:db` | Passed twice; 20 migrations and seed per cycle; 51 security assertions passed |
| PostgreSQL integration suite | Complete on isolated PostgreSQL 17.12 |

## 12. Remaining blockers

1. Hosted Supabase RLS, Storage and signed-URL behavior remains unverified.
2. Hosted migration ledger, rollback/restore rehearsal and Supabase advisors remain unverified.
3. Browser HTTP Storage upload and real-account authorization remain unverified.

## 13. Files changed in Phase 1

- `supabase/migrations/20261211060000_harden_execution_and_storage_paths.sql`: execution lifecycle and verification Storage path hardening.
- `supabase/migrations/20261211070000_harden_admin_verification_rpc.sql`: pending-only and auditable Admin verification decisions.
- `supabase/migrations/20261211080000_harden_package_and_proposal_lifecycle.sql`: package DML restricted to draft projects and proposal edits restricted to pre-selection packages.
- `supabase/tests/run_real_postgres_tests.js`: migration count/order and empty-milestone/completion/Storage regression coverage.
- `docs/PHASE_1_DATABASE_SECURITY_REPORT.md`: this report.
- `docs/10-backend/RLS_SECURITY_MATRIX.md`: verify actual current 17-migration state and block status.
- `docs/10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md`: add current 17.12 provisioning blocker.
- `docs/10-backend/BACKEND_TEST_RESULTS.md`: distinguish historical PG17.12 evidence from current rerun.

No application frontend redesign or unrelated feature implementation was performed.

## 14. Production impact

- No hosted Supabase project was queried for write operations.
- No migration was applied remotely or locally against PostgreSQL 17.12.
- No Production data, user, Auth setting, Storage setting or schema was changed.
- No commit or push was made.

## 15. Phase 1B provisioning and verification

### Provisioning outcome

- PostgreSQL 17.12 binaries were already available in an isolated local binary directory outside the repository.
- `postgres.exe --version` reported `postgres (PostgreSQL) 17.12`.
- `postgres.exe`, `initdb.exe`, and `psql.exe` had valid Authenticode signatures.
- The cached official binary archive existed in the system temporary directory, outside the repository.
- Archive SHA-256: `9A032FF0E5C503C450F37A950D2291652E05BD52BFE18CE5871D9F5C1F811D41`.

### Isolation

- Newly initialized cluster: a dedicated temporary directory outside the repository.
- Cluster version file: `17`
- Dedicated loopback address/port: `127.0.0.1:55417`
- Dedicated test database: `buildmatch_real_test`
- Database owner: `postgres`
- PostgreSQL 18 was not started, changed or used.
- The harness stopped the spawned PG17 process after the test.

### Migration evidence

- Clean cycle 1: 19 migrations plus seed applied, 49 database security assertions passed.
- Clean cycle 2: 19 migrations plus seed applied, 49 database security assertions passed.
- Applied: 17/17 per cycle.
- Skipped: 0.
- Failed: 0.

### Three remediations verified

1. Handover with no milestones is rejected. Handover with an approved milestone succeeds for the assigned contractor.
2. Admin completion outside `pending_handover` is rejected. An authorized Landowner can complete after handover.
3. Verification Storage rejects nested paths and another contractor's directory while allowing a valid `contractor_uuid/filename` upload/read and explicit Admin read.

Local SQL Storage-policy tests executed against `storage.objects`; they are PostgreSQL RLS tests, not hosted Supabase HTTP/Signed-URL tests.
