# RLS and grant security matrix

> Phase 1B/2/3/4 remediation status (2026-12-11): the migration chain contains 22 migrations. Migrations 901/902 add completion revalidation, evidence existence, uploader cleanup protection, owner-only Change Request decisions, and self-approval prevention. Both clean cycles ran on isolated PostgreSQL 17.12 and passed 53 database security assertions per cycle.

This describes the local schema after `20261127130000_close_security_gaps.sql`. PostgreSQL 17.12 verified two clean migrations and runtime authorization assertions; the latest run passed 38/38 database assertions. Supabase Remote remains at migration `20261117000002`; its older state is not represented by this hardened matrix. RLS has not been disabled.

## Role and operation matrix

`authenticated` below is still constrained by row policies and column grants. `anon` has no direct application table/view access; the sanitized contractor-detail RPC is the only public profile lookup. Service-role access is server-trusted and must never be placed in frontend code.

| Table | SELECT (`authenticated`) | INSERT (`authenticated`) | UPDATE (`authenticated`) | DELETE (`authenticated`) |
|---|---|---|---|---|
| `profiles` | Self, admin, active project counterpart | None; Auth bootstrap trigger only | Own `full_name`, `phone`, `city`, `avatar_url`; admin still row-authorized | None |
| `contractor_profiles` | Self, admin, approved directory-safe rows | None; Auth trigger only | Own ordinary business fields; admin verification is via RPC | None |
| `verification_documents` | Owner contractor/admin | Own document metadata; pending only | `verification_status`, `notes`; admin policy only | Owner while pending/admin |
| `projects` | Owner/admin; authenticated marketplace rows | Landowner; owner identity must be self; default draft | Content/date/budget fields only; status via `publish_project` or workflow RPC | Owner draft/admin |
| `project_files` | Owner/admin, assigned contractor, explicitly public files | Owner/admin metadata | None | Owner/admin |
| `project_packages` | Owner/admin, discoverable non-draft rows, assigned contractor | Owner/admin; draft and unassigned | Draft content fields only | Owner draft/admin |
| `proposals` | Contractor self; project owner for submitted/decided; admin | Approved contractor; eligible package; draft/submitted initial state | Own content while draft/submitted; status/decisions through RPC | None |
| `proposal_items` | Proposal contractor; eligible project owner; admin | Own draft proposal only | None | None |
| `milestones` | Owner/assigned contractor/admin | Owner/admin; pending only; no transition metadata | No direct client UPDATE; use `update_milestone_status` | None |
| `progress_updates` | Project owner/assigned contractor/admin | Assigned contractor; milestone must be in progress; photo paths scoped to package/milestone | None | None |
| `change_requests` | Owner, assigned contractor, admin | Project owner or assigned contractor; initial submitted state only | No direct client UPDATE; owner/admin decision via RPC | None |
| `reviews` | Published, reviewer self, admin | Completed package owner; verified-completion fields forced by default/check | Admin moderation `status` only | None |
| `notifications` | Own rows | None; trusted workflow functions | Own `is_read` only | None |
| `reports` | Reporter/admin | Own report; pending and no resolution metadata | Admin `status` and resolution fields only | None |
| `audit_logs` | Admin | None for API roles; trusted workflow functions only | None | None |

`anon` has no table-level or column-level application grants. The `contractor_public_directory` view is `security_invoker=true` and is authenticated-only; it returns approved non-sensitive fields. Public profile lookup uses `get_public_contractor_profile(uuid)` and returns the same sanitized fields.

## Function and view access

| Function/view | Anonymous | Authenticated | Authorization boundary |
|---|---:|---:|---|
| `public.get_public_contractor_profile(uuid)` | Execute | Execute | Invoker wrapper calls private fixed-path definer, approved rows and sanitized fields only |
| `public.is_admin()` / `public.is_approved_contractor()` | Execute where policy checks require | Execute where policy checks require | Invoker wrappers; internal check runs in unexposed `private` schema |
| `public.current_user_role()` | Denied | Denied | No application contract uses it; EXECUTE revoked |
| `private.*` helpers | Not exposed as PostgREST schemas | Not exposed as PostgREST schemas | Fixed `search_path=pg_catalog`; minimal function grants for RLS/policy evaluation |
| Workflow RPCs | Denied | Execute only on named user workflows | Each validates auth UID and owner/assignment/admin state internally |
| `handle_updated_at()` / trigger-only functions | Denied | Denied | Invoker trigger routines; fixed path; not user RPCs |
| `contractor_public_directory` | Denied | SELECT | Security-invoker view; underlying table RLS applies |

Legitimate authenticated workflow RPCs include contractor selection, package publication, proposal withdrawal, milestone status updates, handover, completion approval, change-request decisions, contractor verification (admin-only), and project publication. `service_role` is not granted direct execution on client workflow RPCs in the checked-in grants.

## Storage matrix

| Bucket | Privacy and limits | Read | Insert | Delete |
|---|---|---|---|---|
| `project-files` | Private; 26,214,400 bytes; PDF/JPEG/PNG/WEBP/DWG MIME allowlist | Owner, assigned contractor, admin, or explicitly public file | Owner/admin, project path | Owner/admin |
| `verification-docs` | Private; 10,485,760 bytes; PDF/JPEG/PNG | Owner contractor/admin | Owner/admin under `{contractor_id}/...` | Owner/admin under policy |
| `progress-photos` | Private; 15,728,640 bytes; JPEG/PNG/WEBP | Package owner, assigned contractor/admin | Assigned contractor/admin under `{package_id}/{milestone_id}/...` | No client delete policy |

The current forward migration `20261211060000_harden_execution_and_storage_paths.sql` requires verification-document objects to use the exact `contractor_uuid/filename` shape and requires handover/completion RPC state checks. It passed PostgreSQL 17.12 migration execution and RLS/Storage-policy assertions in both clean cycles.

The app storage helper caps signed URLs at 3,600 seconds; callers use 300 seconds. Database tests verify bucket privacy/size, project-file visibility, KYC isolation, assigned progress-photo upload, owner read, and stranger denial. The progress update table rejects nonmatching package/milestone photo paths. No mandatory photo count was introduced.

## Remote drift status

Remote read-only inspection showed all 15 public application tables have RLS enabled but overly broad `anon` and `authenticated` table grants, plus the old direct workflow update policies. Remote migration history has not advanced beyond `20261117000002`. The local matrix above is therefore **not** evidence of remote remediation. Review the rollout plan and obtain Project Leader approval before any remote action.

## Phase 3 remote baseline (read-only, 2026-11-27)

Catalog ACLs still grant `anon` and `authenticated` broad table privileges across inspected public application relations. RLS is enabled on all 15 inspected public app tables, but RLS does not constrain `TRUNCATE` and is not a substitute for narrow column/table grants.

Remote write gaps found in the inspected policies:

- `milestones`: direct owner/assigned-contractor/admin UPDATE policy and UPDATE grant remain; no validated status-only transition path is recorded remotely.
- `change_requests`: direct owner/requester/admin UPDATE remains, including decision fields; the dedicated decision RPC is not the only allowed path yet.
- `project_packages`: owner/admin INSERT and UPDATE are broad enough to set state/assignment columns; local column allowlists and RPCs are pending.
- `proposals`: contractor/admin UPDATE remains; contractor checks limit some resulting statuses but do not narrow mutable columns to content-only.

The remote contractor directory view has `security_invoker=true`, matching the sixth applied migration. The Auth bootstrap trigger is absent. Exact policy expressions, direct function grants, Security Advisor findings, and local expected grants are in [REMOTE_MIGRATION_VERIFICATION.md](REMOTE_MIGRATION_VERIFICATION.md). These remote gaps remain until explicit rollout approval and verified backup prerequisites are satisfied.
