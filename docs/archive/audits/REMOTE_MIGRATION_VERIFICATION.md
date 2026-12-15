# Remote migration and schema verification

**Observation date:** 2026-11-27. All Supabase operations for this report were read-only. Expected project reference `enhnyxwdcbodifynlstf` matched the returned project identity. Remote is BuildMatch, `eu-west-2`, `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.000`.

**Execution recheck (2026-11-27):** Supabase CLI is absent, `.supabase` contains no project link, and no authenticated Supabase management integration was available. The remote project identity, migration ledger, database backup/PITR state, and advisor counts were not refreshed; the observations below are historical and must be checked again before rollout. No remote write was attempted.

## Migration ledger comparison

| Version | Local migration | Remote state | Classification |
|---|---|---|---|
| `20261116000001` | `initial_schema.sql` | Applied | Present in remote ledger. Catalog includes expected application tables. Full canonical schema diff unavailable. |
| `20261116000002` | `rls_policies.sql` | Applied | Present. Legacy direct update and insert policies remain on target workflows. |
| `20261116000003` | `functions_and_rpc.sql` | Applied | Present. Remote still exposes the legacy SECURITY DEFINER helpers and workflow functions. |
| `20261116000004` | `storage_buckets.sql` | Applied | Present. Storage catalog/policies were read-only inspected; no object bytes read. |
| `20261117000001` | `fix_rpc_authorization.sql` | Applied | Present. |
| `20261117000002` | `set_view_security_invoker.sql` | Applied | Present. `public.contractor_public_directory` has `security_invoker=true`. |
| `20261117000003` | `limit_milestone_status_updates.sql` | **Missing** | Local-only; removes direct milestone UPDATE and adds validated transition RPC. |
| `20261117175421` | `auth_profile_bootstrap.sql` | **Missing** | Local-only; pins timestamp trigger path, installs Auth user trigger and performs safe idempotent profile backfill. |
| `20261117181620` | `harden_business_update_paths.sql` | **Missing** | Local-only; limits package/proposal paths and removes direct change-request updates. |
| `20261127130000` | `close_security_gaps.sql` | **Missing** | Local-only; ACL reset/allowlists, workflow state checks, helper hardening and project publication RPC. |

Remote ledger ends at `20261117000002`; it contains six versions. Four are missing, zero are reported as applied-but-different by the ledger. The first six are history-applied and the inspected key catalogs align with their expected baseline, but no complete canonical diff proves each file byte-for-byte. There is no local Supabase migration ledger (`to_regclass('supabase_migrations.schema_migrations')` returned null): the local PG17 harness runs the ten files in order into a fresh test database, twice, and its own database is not a linked Supabase environment.

## Catalog drift and permission evidence

Remote catalog inspection found:

- All 15 inspected public application tables have RLS enabled. The exposed contractor view has `security_invoker=true`.
- The `auth.users` trigger list contains no BuildMatch profile-bootstrap trigger. A privacy-preserving aggregate query found 3 Auth users with supported `landowner`/`contractor` metadata and no matching profile; there are 0 existing contractor profiles missing their contractor row. Migration 8 would backfill the 3 profile rows. No user values were selected.
- Direct relation ACLs grant `anon` and `authenticated` SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, and TRIGGER across the inspected public app relations. Row policies do not replace column-level ACLs; the pending migration resets these broad grants.
- `milestones` retains a direct UPDATE policy for package owners, assigned contractors, and admins. `change_requests` retains direct UPDATE for owners, requesters, and admins. `project_packages` retains broad owner/admin UPDATE and INSERT policy. `proposals` retains direct contractor/admin UPDATE policy. The pending migrations revoke broad DML/limit columns and move state transitions to validated functions.
- Remote `service_role` can execute each of the nine SECURITY DEFINER functions currently identified by the advisor; caller checks still exist in the business routines, but the local closure removes this unnecessary alternate execution path.
- Remote extensions observed: `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, and `uuid-ossp`.

Storage catalog was also inspected read-only; `storage.objects` has RLS enabled. All three buckets are private: `project-files` (25 MiB; PDF/JPEG/PNG/WEBP/DWG MIME list), `verification-docs` (10 MiB; PDF/JPEG/PNG), and `progress-photos` (15 MiB; JPEG/PNG/WEBP). Existing policies scope project files to project owner/admin and active assigned contractors (plus explicitly public published files), verification docs to their owner/admin, and progress photos to the package owner/assigned contractor/admin. The progress-photo object INSERT policy checks the assigned package folder only; the separate `progress_updates` row path is checked by local migration 10, but that migration does not change the Storage object policy. No file/object data was read or uploaded, so actual HTTP upload and MIME enforcement remain unverified.

The migration ledger and inspected catalogs match the expected pre-hardening state for the four missing migrations. No extra drift was found in the inspected app relations, RLS policies, triggers, function ACLs, views, or extensions. **This is not a complete schema dump/diff:** `supabase` CLI is absent, so `db diff --remote`/`db pull --remote` and command help/version checks could not be performed. A same-day canonical diff remains a pre-deployment prerequisite.

## Security Advisor baseline

Remote Security Advisor at observation time returned:

| Finding | Count | Affected object(s) | Local migration effect |
|---|---:|---|---|
| `function_search_path_mutable` | 1 | `public.handle_updated_at()` | Migration 8 pins its search path; migration 10 replaces it with an invoker trigger routine using `pg_catalog`. |
| `anon_security_definer_function_executable` | 4 | `current_user_role`, `get_public_contractor_profile`, `is_admin`, `is_approved_contractor` | Migration 10 removes public definer exposure: private pinned helpers plus invoker wrappers/restricted role helper. Public contractor summary remains intentionally available through an invoker wrapper. |
| `authenticated_security_definer_function_executable` | 9 | Five legacy business RPCs plus the four helper names above | Migration 10 removes helper findings. The five business functions remain authenticated SECURITY DEFINER workflow endpoints with actor/resource/state checks. New validated workflow RPCs also remain definer endpoints; expect advisor warnings and review them rather than suppressing. |
| `auth_leaked_password_protection` | 1 | Supabase Auth configuration | Not changed by migrations; dashboard setting needs separate review/approval. |

Current remote function findings by name: `admin_verify_contractor`, `approve_package_completion`, `current_user_role`, `decide_change_request`, `get_public_contractor_profile`, `is_admin`, `is_approved_contractor`, `request_package_handover`, `select_contractor_for_package`. The public helper routines have role-mutable/pinned paths as shown by catalog; `handle_updated_at` has no fixed `proconfig`.

| Remote function finding | Current exposure | Planned local behavior / rationale |
|---|---|---|
| `current_user_role()` | anon + authenticated; SECDEF | Move row lookup to `private.current_user_role()` with fixed `pg_catalog` path; revoke API execution on exposed wrapper. |
| `get_public_contractor_profile(uuid)` | anon + authenticated; SECDEF | Exposed wrapper becomes invoker and delegates only approved public fields to a fixed-path private routine. Anonymous directory access remains intentional and sanitized. |
| `is_admin()` | anon + authenticated; SECDEF | Exposed policy helper becomes invoker; private fixed-path SECDEF helper checks `profiles.role` using `auth.uid()`. |
| `is_approved_contractor()` | anon + authenticated; SECDEF | Exposed policy helper becomes invoker; private fixed-path SECDEF helper checks the caller's contractor row. |
| `admin_verify_contractor(uuid,text,text)` | authenticated; SECDEF | Remains a workflow RPC; body verifies admin before state writes. Local migration pins/wraps helper dependencies and removes `service_role` EXECUTE. |
| `approve_package_completion(uuid)` | authenticated; SECDEF | Remains a workflow RPC; validates owner/admin and handover state before package/project updates; local migration removes `service_role` EXECUTE. |
| `decide_change_request(uuid,text,text)` | authenticated; SECDEF | Remains a workflow RPC; validates owner/admin and submitted state before decision/impact updates; local migration removes `service_role` EXECUTE. |
| `request_package_handover(uuid)` | authenticated; SECDEF | Remains a workflow RPC; validates assigned contractor/admin and approved milestones; local migration removes `service_role` EXECUTE. |
| `select_contractor_for_package(uuid,uuid)` | authenticated; SECDEF | Remains a workflow RPC; locks package/proposal, validates owner/admin, submitted proposal and approved contractor, then performs atomic assignment; local migration removes `service_role` EXECUTE. |

The local chain adds four further authenticated SECURITY DEFINER transition RPCs (`update_milestone_status`, `publish_project_package`, `withdraw_proposal`, `publish_project`). These are intentionally API-callable but retain fixed search paths and caller/resource/state checks. Their advisor warnings remain visible; they are not treated as resolved by revoking all authenticated RPC access.

Expected local-post-migration public advisor result from the verified PG17 catalog: 0 anon-callable public definers, 9 authenticated-callable workflow definers (all explicit RPCs, with fixed paths and actor/resource checks), no mutable public function path. This is an expectation, not a remote-after result.

Performance Advisor baseline: 8 unindexed foreign keys, 39 auth-RLS init-plan findings, 29 unused-index findings. Health Advisor returned no lints. Do not drop indexes or bulk-rewrite policies without workload-specific review.

## Local verification evidence

On the already-running isolated Windows Temp cluster, `version()` returned PostgreSQL 17.12 and `SHOW data_directory` identified `C:/Users/PC/AppData/Local/Temp/BuildMatch-PG17-Connection-20261127`. The runner verified that directory before using it; it connected to PG17.12 and did not launch the discovered PostgreSQL 18 binary. `npm run test:db` reran both clean migration cycles and reported **38 security tests passed, 0 failed**.

## Rollout disposition

No remote migration was applied, no history was repaired/forced, and no Auth, SMTP, Storage, or project setting was changed. Await the exact Project Leader migration approval and verified backup prerequisite documented in [FINAL_REMOTE_DEPLOYMENT_PLAN.md](../../10-backend/FINAL_REMOTE_DEPLOYMENT_PLAN.md).
