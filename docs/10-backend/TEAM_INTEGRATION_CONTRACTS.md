# Team integration contracts

Frontend task ownership remains unchanged:

- Teammate 1: landowner BM-008–BM-013.
- Teammate 2: contractor BM-014–BM-018.
- Teammate 3: execution BM-019–BM-023 and admin BM-024–BM-026.

Use `docs/09-integration/FRONTEND-API-CONTRACTS.md` as the authoritative service contract. Components must call shared service modules; RLS and RPCs remain the security boundary. Existing signatures were preserved.

## Auth contract update

- `authService.register({email,password,fullName,role,phone,city})` returns Supabase Auth data. A `session` may be null. UI must treat this as confirmation pending and must not claim email delivery.
- Local profile bootstrap is transactional in migration `20261117175421_auth_profile_bootstrap.sql`; before that migration is deployed, remote confirmation-required signup has no database profile bootstrap.
- `authService.requestPasswordReset(email)` sends a recovery request to the app’s `/reset-password` route. The caller receives success only when the Auth API accepts the request, not provider delivery proof.
- `authService.updatePassword(password)` updates the authenticated recovery session. Recovery page must be reached using a valid current token/session.
- Existing `login`, `logout`, and `getCurrentProfile` semantics are unchanged.

## Workflow/service contracts

| Area | Service methods | Contract boundary |
|---|---|---|
| Projects/files | `projectService.*`, `projectFileService.*` | Owner identity from session; keep project files private; file upload rolls back object when metadata insert fails. |
| Packages/proposals | `packageService.*`, `proposalService.*` | Draft-only direct fields; publish/withdraw/select through existing RPCs; proposal identity/status are server controlled. |
| Contractor | `contractorService.*` | Documents remain private; upload paths begin with current contractor ID; verification status remains admin controlled. |
| Execution | `executionService.*` | Progress inserts use session contractor ID and private object paths; milestone transitions and change decisions use RPCs. |
| Admin | `adminService.*` | Admin UI is convenience only; database RLS/RPC verifies actual admin role. |
| Storage | `storageService.*` | Bucket allowlist, MIME/size checks, relative paths, non-upsert uploads, signed URL expiry <= 3600s. |

All services continue to throw Supabase errors. UI code should catch them and use the safe Arabic `parseSupabaseError` mapping; do not display raw Postgres messages. Service signatures were not silently changed. The local role/bootstrap/security migrations must be reviewed and deployed before team integration can rely on hardened remote behavior.

## Integration items to coordinate

- Assignment currently does not initialize milestone rows in the reviewed `select_contractor_for_package` RPC. Before execution UI depends on generated milestones, the Project Leader must choose a milestone template source and add idempotent transactional initialization.
- `progress-photos` has no delete policy; do not attempt client deletion. Store only bucket-relative object paths in `progress_updates.photos`.
- `contractor_public_directory`/`get_public_contractor_profile` are the only public contractor data contracts. Do not select sensitive contractor or profile columns from ordinary UI queries.
- Project docs and existing teammate edits are preserved; backend work did not implement teammate-owned page features.

## Phase 1 security closure contract (local)

- `projectService.publishProject(projectId)` now calls `publish_project`; clients cannot directly write `projects.status`. `updateProject` remains available for ordinary content fields only. Create-project requests must omit `status` and server-managed IDs/timestamps.
- `executionService.submitChangeRequest(packageId, changeData)` keeps its existing signature but omits `status`; the database default creates an undecided `submitted` request. Only the project owner/admin decision RPC can approve or reject it.
- `executionService.submitProgressUpdate(milestoneId, {notes, percentage, photos})` keeps its signature. Caller identity is sourced from Auth. The milestone must already be `in_progress`, caller must be its assigned contractor, and each photo path must begin `{package_id}/{milestone_id}/`. Photos remain optional; no count requirement was introduced.
- Milestones must be inserted as `pending`; status/timestamps/rework metadata are transition-RPC owned. Projects start `draft`; package/proposal assignment and transition fields remain RPC-owned. Proposals may be created initially as draft/submitted, but only supported business RPCs decide or withdraw them.
- Authenticated table writes are limited by explicit column grants in addition to RLS. Anonymous users have no direct application table access. Do not work around missing privileges with broader grants or direct status writes.
- `contractor_public_directory` is authenticated-only and security-invoker. The public contractor detail endpoint remains `get_public_contractor_profile`, which returns approved directory fields only.
- `audit_logs` is client-immutable. Workflow RPCs write audit entries under their controlled database execution context.

These are local contracts until the Project Leader separately approves and deploys the pending migration chain. Remote behavior has not changed.

## Phase 2 auth integration contract

- Registration calls Supabase Auth only. Do not insert client-side into `profiles` or `contractor_profiles`; the database bootstrap trigger owns both rows. Submitted role is metadata only and cannot grant admin access.
- Treat `user` and `session` as separate signup outcomes. No session means confirmation is pending or the provider suppressed a duplicate response; use neutral copy and do not claim that mail was delivered. A session is usable only after the database profile loads successfully.
- Login and signup destination roles come from the database profile. On missing/error profiles, keep protected routes closed, avoid another signup attempt, and provide retry/sign-out/support guidance.
- Recovery callbacks use the fixed same-origin `/reset-password` route and only a `PASSWORD_RECOVERY` event unlocks the password form. Confirmation uses `/auth/confirmed`. Keep provider redirects on the project allowlist.
- Auth change callbacks must not await or invoke another Supabase API inside `onAuthStateChange`; defer profile reads. Never log credentials, access/recovery tokens, or raw Auth errors.
- `resendSignupConfirmation(email)` may be called from confirmation-pending UI; respect provider throttling. Client cooldown is UX only. API acceptance is not delivery confirmation.
