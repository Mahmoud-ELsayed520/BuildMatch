# BuildMatch team handoff

This guide describes the repository as it is today. **Local application work is available for continued development; the hosted database is not ready for real-user traffic.** The remote project still has four pending migrations, broad grants and workflow policies, and unverified Auth/email settings. Do not treat local tests as proof that hosted signup, email, or authorization works.

## Start locally

Requirements: Node.js compatible with the Vite project and PostgreSQL **17.12** for the real database suite. Do not substitute PostgreSQL 18 for database migration/security validation.

```powershell
npm install
Copy-Item .env.example .env.local
```

In `.env.local`, configure only the public browser client values:

```dotenv
VITE_SUPABASE_URL=https://<approved-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-or-legacy-anon-key>
```

Use the approved team secret-sharing method to obtain these values. The client checks that both values exist, requires HTTPS for hosted URLs, allows HTTP only on loopback, and rejects known service-role/secret key formats. Never put service-role keys or SMTP credentials in Vite variables; Vite variables are bundled into the browser. `.env.local` is ignored by Git; `.env.example` contains placeholders only.

Run the app and local checks:

```powershell
npm run dev
npm test
npm run lint
npm run build
npm run test:db
```

`npm run test:db` provisions/resets a database named `buildmatch_real_test` and runs the migration harness. It verifies the configured cluster's data directory before destructive test setup. Review `supabase/tests/run_real_postgres_tests.js` before changing its cluster/data-directory settings; use only an isolated PostgreSQL 17.12 cluster. Never point this harness at a hosted or shared database.

## Authentication flow

1. Register through the Register page. Supported self-service roles are `landowner` and `contractor`; do not add admin self-registration.
2. The browser calls Supabase Auth only; profile rows are created by the database trigger in migration `20261117175421_auth_profile_bootstrap.sql`. That migration is not yet applied to Remote.
3. A null signup session is a confirmation-pending outcome. The UI offers confirmation resend with neutral text; API acceptance does not prove email delivery.
4. Login and signup route by the database `profiles.role`, after the profile loads. Missing or unreadable profiles fail closed. Do not use user metadata to authorize requests.
5. Password recovery uses `/reset-password`; the reset form opens only after Supabase emits `PASSWORD_RECOVERY`. Signup confirmation uses `/auth/confirmed`. Hosted allowlist/configuration is unverified, so real links may not work until the Project Leader completes hosted setup.
6. Logout clears local auth state. The provider persists and refreshes sessions through supabase-js.

No hosted signup, confirmation, SMTP, recovery email, real-link exchange, or real mailbox receipt has been verified. Use only approved dedicated test accounts after the Project Leader authorizes hosted testing.

## Roles and access control

- `landowner`: creates and manages own projects, package content, compares proposals, selects contractors, decides change requests, and approves submitted milestone/handover workflows.
- `contractor`: maintains own contractor profile/documents, browses eligible work, submits proposals, and works only on packages assigned to the caller.
- `admin`: verification and administrative actions require the trusted database role and admin RPC checks.

Route guards improve navigation UX; database RLS, column grants, and validated RPCs are the actual security boundary. Never broaden client grants or bypass a denied write from the UI.

## Module ownership and integration

Follow current project handoff ownership:

- Teammate 1: Landowner module — `src/features/landowner/`.
- Teammate 2: Contractor module — `src/features/contractor/`.
- Teammate 3: Execution and Admin — `src/features/execution/`, `src/features/admin/`.
- Project Leader: shared architecture, Auth, Supabase, migrations, RLS/security, service contracts, integration and release review.

Feature components call service modules; they must not query Supabase directly. Start with [TEAM_INTEGRATION_CONTRACTS.md](../../10-backend/TEAM_INTEGRATION_CONTRACTS.md) and the detailed [frontend API contracts](../../09-integration/FRONTEND-API-CONTRACTS.md).

| Service | Main methods | Caller contract |
|---|---|---|
| `authService` + `AuthContext` | `register`, `resendSignupConfirmation`, `login`, `logout`, `requestPasswordReset`, `updatePassword`, `getCurrentProfile` | Auth is async; signup can return `session: null`. Context role comes from `profiles`, and profile status can be `ready`, `missing`, or `error`. |
| `projectService` | `getMyProjects`, `getPublishedProjects`, `getProjectById`, `createProject`, `updateProject`, `publishProject` | Owner identity comes from current Auth. Use `publishProject` for publishing; do not send status/timestamp/owner edits through content updates. |
| `projectFileService` | `getProjectFiles`, `uploadProjectFile`, `getProjectFileUrl` | Private `project-files`; use relative object paths; metadata insertion failure removes only the just-uploaded object. |
| `packageService` | `getPackagesByProject`, `getPackageById`, `createPackage`, `publishPackage` | Direct creation/content editing is draft/content-only; publish through its RPC. |
| `proposalService` | `getProposalsForPackage`, `getMyProposals`, `submitProposal`, `updateMyProposal`, `withdrawProposal`, `selectContractorProposal` | Identity and decision fields are database controlled; withdrawal and contractor selection use RPCs. |
| `contractorService` | `getMyProfile`, `getMyVerificationDocuments`, `uploadVerificationDocument`, `getVerificationDocumentUrl` | Private verification docs; caller owns the contractor ID. Verification decisions are admin-only. |
| `executionService` | execution packages, milestones, progress, milestone transition, handover, completion, change-request methods | Caller identity is session-derived. Milestone and decision transitions use RPCs; progress photos are private relative paths. |
| `adminService` | pending verification, verification decision, platform stats, audit logs | Database checks admin role. UI visibility alone is never authorization. |
| `storageService` | `uploadFile`, `createSignedUrl`, `deleteFile` | Bucket allowlist, MIME/size checks, path rules, signed URL maximum 3,600 seconds. `progress-photos` has no client delete policy. |

Services throw errors. Catch them in UI, show `parseSupabaseError` output, and do not render raw Postgres/Auth errors. Use loading, empty, success and error states. Preserve Arabic RTL layouts and route content through the existing layouts.

## Current known product/integration gaps

- Hosted schema has not received the four security/profile-bootstrap migrations. Local contracts are not proof of current hosted permission behavior.
- Hosted Auth confirmation mode, site URL, redirect allowlist, SMTP, templates, rate limits, password rules, and leaked-password protection are unverified.
- No Vercel project config or deployed URL is present in this checkout; do not deploy to an assumed project.
- Admin reports route/UI is listed but lacks a dedicated page.
- Proposal builder UI exists as a modal but no current page is wired to it.
- Contractor public detail lookup has a database/service contract but no dedicated page wrapping that lookup.
- Contractor profile/verification and execution UI remain within the teammate-owned modules; coordinate module changes with those owners.
- Contractor selection does not create milestone rows. A Project Leader decision on milestone templates/transactional initialization is needed before relying on automatic milestone generation.
- Storage catalog policies were reviewed read-only, but real hosted HTTP upload, content sniffing, and signed URL behavior are not verified.

## Test evidence and release gate

Latest local run (2026-11-27): 13 Vitest files / 42 tests passed; lint passed; Vite build transformed 1,690 modules; PostgreSQL 17.12 completed two clean migration cycles and 38 security assertions. These checks validate local implementations/mocked application paths, not the hosted backend.

The last verified remote project reference was `enhnyxwdcbodifynlstf`, with six of ten migrations recorded. A current remote check was unavailable on 2026-11-27; do not assume this ledger is still current. The four historically pending files are listed in [FINAL_REMOTE_DEPLOYMENT_PLAN.md](../../10-backend/FINAL_REMOTE_DEPLOYMENT_PLAN.md). A verified database/Auth/Storage recovery plan is required before production schema mutation. Only the Project Leader can approve the exact named rollout and hosted Auth/email operations. No team member should run remote migrations from a feature branch. At the start of the latest verification the local branch was `develop` at `d71327f`, one commit ahead of the cached `origin/develop` ref; GitHub connectivity/authentication could not be verified, and subsequent local work only refreshed reports. Supabase CLI/link and authenticated Vercel access are also unavailable in this environment.
