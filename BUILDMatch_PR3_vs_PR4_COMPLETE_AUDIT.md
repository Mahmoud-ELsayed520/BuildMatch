# BuildMatch — Exhaustive PR #3 vs PR #4 Feature & Line-by-Line Audit

**Audit date:** 2026-12-11

**Repository:** `Mahmoud-ELsayed520/BuildMatch`
**Scope:** Read-only comparison of PR #3 (`feat/contractor-module`) and PR #4 (`codex/contractor-stabilization-v2`) against their actual target branches and current `develop`.

## Executive decision

**PR #4 REPLACES PR #3 AFTER SPECIFIC FIXES.** No unique Contractor implementation in PR #3 is absent from PR #4/current `develop`. PR #4 is the coherent candidate on `develop`; PR #3 is an older, broader, stale proposal targeting `main`. Do not merge PR #3. Before considering PR #4 functionally complete, close the critical direct-DML bypass and fix the BOQ detail query gap.

The critical gap: PR #4’s RPC is not the only allowed path to create a submitted proposal. Existing authenticated table grants and RLS allow approved contractors to directly insert submitted proposals and proposal items without the RPC’s atomic BOQ/project-state checks. The UI calls the RPC, but database callers can bypass it. Passing RPC tests do not prove direct inserts are blocked.

## GitHub and repository state

| Item | Observed state |
|---|---|
| Local branch / HEAD | `codex/contractor-stabilization-v2` / `ea8c8e8aece8bfd1137f9c3686385318c09bfea0` |
| Working tree before report | Clean |
| `origin/develop` | `03607be81c007d902a271879e133b16d1b1765fd` |
| PR #3 | Open; base `main` (`233ea8657b9fa566f81120ccf39f548f82f90231`); head `feat/contractor-module` (`3feec6cec7f25d802952e500e29f0d0f0ac29658`); 16 PR commits; 116 files; 7,943 additions / 652 deletions; GitHub reports dirty mergeability. |
| PR #4 | Open; base `develop` (`03607be81c007d902a271879e133b16d1b1765fd`); head `codex/contractor-stabilization-v2` (`ea8c8e8aece8bfd1137f9c3686385318c09bfea0`); 3 PR commits; 34 files; 2,746 additions / 278 deletions; GitHub reports clean/mergeable. |
| PR #3 reviews/comments | No reviews; observed issue comment was Vercel deployment bot. |
| PR #4 reviews/comments | No reviews; observed issue comment was Vercel deployment bot. |

PR #3’s description claims 26 changed files and 88 unit tests, while GitHub reports 116 changed files. It says database tests are N/A and notes missing `contractorService.updateMyProfile`. PR #4 reports 34 files. PR #3’s actual target is `main`; comparisons use `main` as its base and `develop` for integration assessment.

## Checks and test evidence

- PR #4 GitHub checks observed passing: Vercel, Vercel Preview Comments, and `build-and-test`. Actions job: https://github.com/Mahmoud-ELsayed520/BuildMatch/actions/runs/48695421174/job/149681174968
- PR #3 showed Vercel and Vercel Preview Comments passing; no `build-and-test` check appeared in the check listing.
- Previously documented PR #4 local validation (not rerun for this audit): focused 47 tests; full application suite 154 tests; PostgreSQL 17.12 suite 41 tests; lint, production build, and diff check passed.
- PR #3’s 88-test figure is self-reported, not independently verified.
- No tests, lint, build, migrations, or browser/production checks were run during this audit. This was static source/Git comparison plus GitHub metadata/check inspection.
- A final GitHub comments refresh attempt failed due to network timeout. The metadata/check observations above came from a successful refresh during this audit; no claim is made about subsequent changes after that snapshot.

## Comparison method and scope accounting

PR #3 was compared as `origin/main...origin/feat/contractor-module`; PR #4 as `origin/develop...origin/codex/contractor-stabilization-v2`. File equality statements are byte-for-byte Git comparisons, not filename-based assumptions.

## Feature matrix

| Area | Classification | Evidence and review |
|---|---|---|
| Contractor discovery and package detail | PRESERVED_IDENTICAL | Shared discovery UI and package detail components are byte-identical. |
| Package eligibility filtering | PRESERVED_IMPROVED | PR #4/current `develop` filters project states `open_for_proposals` / `under_review` and package states `open` / `under_review`. PR #3 broadly includes projects other than draft/cancelled without equivalent package eligibility filtering. |
| Contractor-only route boundaries | PRESERVED_IMPROVED | PR #3 allows Admin on several Contractor routes and routes proposals through dashboard pathname branching. PR #4 restricts those routes to Contractor and mounts `ContractorProposalsPage` directly. Admin routes remain separately protected. |
| Contractor proposals page | PRESERVED_IMPROVED | PR #4 directly integrates the dedicated page; PR #3 relies on dashboard path branching. |
| Profile form/schema | PRESERVED_IMPROVED | PR #4 validates authenticated ownership, parses an explicit editable set, and scopes updates by authenticated user ID. Verification/admin-controlled fields are excluded. PR #3 calls a missing service method. |
| `contractorService.updateMyProfile` | MISSING_IN_PR3 / PRESENT_IN_PR4 | PR #3 lacks the method despite page usage; PR #4 implements identity and editable-field validation. |
| Proposal builder submission | PARTIALLY_PRESERVED | Shared builder invokes `submitProposalWithBoq`. PR #3 lacks the service method; PR #4 routes through the RPC. |
| Atomic proposal + BOQ submission | PRESERVED_IMPROVED_WITH_DB_GAP | PR #4 adds transactional RPC insertion. Direct authenticated INSERT still bypasses the RPC. |
| BOQ decimal precision | PRESERVED_IMPROVED | PR #4 adds <=2-decimal schema validation and tests; SQL validates too. Fractional values just above schema integer maxima can pass UI but fail SQL. |
| Proposal status/detail display | PARTIALLY_PRESERVED | `getMyProposals()` omits `proposal_items(*)`, while details modal consumes it; BOQ appears empty. Same gap in both heads. |
| Proposal editing | PRESERVED | Edit modal supports terms/duration. Neither head edits submitted BOQ lines; PR #3’s wording should not imply BOQ-line editing. |
| Landowner edit/publish flow | ALREADY_IN_DEVELOP / PR3 STALE | PR #3 removes/changes current Landowner behavior; PR #4 retains the merged baseline. |
| Database suite | PRESERVED_IMPROVED | PR #4 contains current develop eligibility tests and adds Contractor RPC/RLS tests. PR #3 uses an older runner and reports DB tests N/A. |
| Production/live state | UNVERIFIED | No production Supabase or deployed workflow was accessed. |

## Line-by-line critical implementation review

### Routes and role protection

PR #3 `src/app/router/routes.jsx` permits Contractor, Landowner, and Admin for discovery; Contractor dashboard/proposals/profile routes allow Contractor and Admin. Proposals mounts `ContractorDashboard`, which switches by pathname. PR #4 restricts Contractor pages to Contractor and mounts `ContractorProposalsPage` at `/contractor/proposals`, avoiding role leakage and path-dependent rendering. PR #4 retains Landowner routes from `develop`; PR #3 route/constants edits are stale against that baseline.

### Profile ownership and validation

PR #3 `ContractorProfilePage` calls `contractorService.updateMyProfile`, but its service has no such method. PR #4 `src/services/api/contractorService.js` verifies authenticated identity matches the target, validates payload, and writes allowed fields by authenticated ID. Editable fields are `business_name`, `bio`, `years_of_experience`, and `specializations`; verification state and admin-controlled fields are omitted. Database grants/RLS remain the final enforcement boundary.

### Proposal and BOQ workflow

The shared `ProposalBuilderModal.jsx` calls `proposalService.submitProposalWithBoq`. PR #3 lacks this service method; PR #4 invokes `submit_proposal_with_boq`. PR #4 retains legacy direct `submitProposal` and tests it. That inserts submitted proposal without atomic BOQ RPC and conflicts with the intended validation contract.

PR #4 schema checks two-decimal precision. SQL validates payload and total. SQL’s upper numeric bounds do not match schema behavior for fractional values just above configured maxima. Align the limits. `getMyProposals()` selects proposal/package/project fields but not `proposal_items(*)`; `ProposalDetailsModal` reads `full?.proposal_items` and shows empty BOQ state. Fetch nested items or explicitly fetch them and add a service/component test.

## Migration and database security review

### PR #4 migration: `20261211010000_submit_proposal_with_boq.sql`

- Uses `SECURITY DEFINER` with fixed `search_path = pg_catalog`.
- Binds contractor identity to `auth.uid()` and requires approved contractor status.
- Locks the package; checks package and parent project eligibility; validates JSON fields, currency, duration, text, precision and total; inserts proposal and items; then submits within the transaction.
- Revokes execution from `PUBLIC`, `anon`, and `service_role`; grants to `authenticated`.
- Ordering follows Landowner migration timestamp `20261211000000`; migration is in PR #4. No migration was applied remotely.

### Critical bypass and repair

1. `20261127130000_close_security_gaps.sql` grants authenticated INSERT on `proposals` (including `status`) and INSERT on `proposal_items` (around lines 126–132).
2. `20261117181620_harden_business_update_paths.sql` permits approved contractors to directly insert proposals with status `draft` or `submitted`; it checks package state, not parent project state, and does not require BOQ rows (around lines 144–159).
3. Legacy `proposalService.submitProposal` continues to use this table path.

Therefore an approved authenticated contractor can create a submitted proposal without BOQ validation/atomicity and potentially against an ineligible parent project while the package remains eligible. RPC tests do not assert direct submitted INSERT is denied. Make submitted creation RPC-only in grants/policy, remove or redirect the legacy method, and add negative database tests for direct submitted inserts, status promotion, and separately forged BOQ writes. Preserve drafts only if the contract requires them, and prevent promotion outside the RPC.

Other observations: explicit function grants and fixed search path reduce execution/object-shadowing risk; server-side approved/project/package checks are good. Fractional upper-bound mismatch needs edge tests. RPC transaction rollback behavior is exercised on its own path, not against direct DML bypass.

## Test suite evolution

- PR #3 runner: 10 migrations, 38 database tests.
- Current `develop`: 11 migrations, 39 tests, including “publishing requires a package” and Contractor Discovery RLS, replacing an older lifecycle case.
- PR #4: 12 migrations, 41 tests. Adds `Proposal BOQ RPC: atomic submission requires an eligible approved contractor` and `Contractor Profile RLS: profile edits stay owner-scoped and verification stays admin-controlled`.
- Passing 41 tests do not close the direct-write loophole.

## PR #3 changes not to carry forward

Six PR #3-only paths differ from `develop` and are stale/regressions against the merged Landowner baseline:

- `src/constants/routes.js`: deletes `LANDOWNER_PROJECT_EDIT`, retained in develop.
- `src/features/landowner/ProjectDetailPage.jsx`: replaces package workflow with inline creation and drops current `WorkPackages`, project edit link/status labels, and guarded publish confirmation.
- `src/services/api/packageService.js`: removes `updatePackage` used by current Landowner code.
- `src/services/api/packageService.test.js`: removes update allowlist coverage.
- `src/services/api/projectService.js`: loosens eligibility compared with current develop/PR4.
- `src/services/api/projectService.test.js`: removes eligibility-filter coverage.

The remaining PR #3-only paths are byte-identical to `develop`; they add no unique Contractor value.

## Recommended fixes before merge

1. Make submitted proposal creation RPC-only; prevent direct submitted INSERT and direct item manipulation from bypassing the transaction.
2. Remove or redirect legacy `submitProposal` to the RPC.
3. Add PostgreSQL negative tests for direct submitted INSERT, status promotion, and forged item writes.
4. Include proposal items in `getMyProposals()` and verify the details view renders BOQ rows.
5. Align UI/schema and SQL upper limits, with decimal boundary tests.
6. Clarify PR #3’s stale base/scope and proposal-edit wording; keep PR #3 for historical review but do not merge it as an alternative implementation.

## Audit limitations and final recommendation

No browser behavior was verified. No source implementation was changed. GitHub status is point-in-time and final comments refresh timed out. No remote database was contacted or modified.

**PR #4 REPLACES PR #3 AFTER SPECIFIC FIXES.** PR #4 is the correct integration branch for `develop` and contains Contractor functionality absent or broken in PR #3. It is not fully merge-ready from the database-security perspective until direct submitted-proposal DML is blocked and tested; fix the missing BOQ detail fetch as well.

## Appendix A — PR #3 changed paths vs actual base main (116)
- `.env.example`
- `.github/pull_request_template.md`
- `.gitignore`
- `.vercelignore`
- `CONTRIBUTING.md`
- `docs/00-depi-readiness/TEAM-IMPLEMENTATION-HANDOFF.md`
- `docs/03-system-design/03-functional-requirements.md`
- `docs/03-system-design/09-sequence-diagrams.md`
- `docs/03-system-design/11-state-diagrams.md`
- `docs/03-system-design/20-design-decisions-and-traceability.md`
- `docs/03-system-design/diagrams/sequence-06-milestone-lifecycle.mmd`
- `docs/03-system-design/diagrams/state-milestone.mmd`
- `docs/05-implementation/database-setup-guide.md`
- `docs/08-team-work/task-allocation-matrix.md`
- `docs/08-team-work/team-task-breakdown.md`
- `docs/09-integration/FRONTEND-API-CONTRACTS.md`
- `docs/09-integration/INTEGRATION-READINESS-REPORT.md`
- `docs/09-integration/TEAM-INTEGRATION-HANDOFF.md`
- `docs/10-backend/AUTH_AND_EMAIL_CONFIGURATION.md`
- `docs/10-backend/AUTH_EMAIL_REMOTE_VERIFICATION.md`
- `docs/10-backend/BACKEND_AUDIT_REPORT.md`
- `docs/10-backend/BACKEND_TEST_RESULTS.md`
- `docs/10-backend/DATABASE_MIGRATION_ROLLOUT.md`
- `docs/10-backend/FINAL_INTEGRATION_TEST_REPORT.md`
- `docs/10-backend/FINAL_RELEASE_REPORT.md`
- `docs/10-backend/FINAL_REMOTE_DEPLOYMENT_PLAN.md`
- `docs/10-backend/PHASE_1_SECURITY_CLOSURE_REPORT.md`
- `docs/10-backend/PHASE_2_AUTH_EMAIL_CLOSURE_REPORT.md`
- `docs/10-backend/PHASE_3_FINAL_CLOSURE_REPORT.md`
- `docs/10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md`
- `docs/10-backend/REMOTE_MIGRATION_VERIFICATION.md`
- `docs/10-backend/RLS_SECURITY_MATRIX.md`
- `docs/10-backend/TEAM_HANDOFF_GUIDE.md`
- `docs/10-backend/TEAM_INTEGRATION_CONTRACTS.md`
- `docs/PRODUCTION_AUTH_DEPLOYMENT_REPORT.md`
- `README.md`
- `README-INSTALL.md`
- `src/app/App.jsx`
- `src/app/App.test.jsx`
- `src/app/layouts/AuthLayout.jsx`
- `src/app/router/routes.jsx`
- `src/components/common/Navbar.jsx`
- `src/components/common/Navbar.test.jsx`
- `src/components/common/ProtectedRoute.jsx`
- `src/components/common/ProtectedRoute.test.jsx`
- `src/components/ui/Modal.jsx`
- `src/constants/routes.js`
- `src/context/AuthContext.jsx`
- `src/features/auth/EmailConfirmedPage.jsx`
- `src/features/auth/ForgotPasswordPage.jsx`
- `src/features/auth/LoginPage.jsx`
- `src/features/auth/LoginPage.test.jsx`
- `src/features/auth/NotFoundPage.jsx`
- `src/features/auth/RegisterPage.jsx`
- `src/features/auth/ResendConfirmationForm.jsx`
- `src/features/auth/ResetPasswordPage.jsx`
- `src/features/contractor/BoqItemsEditor.jsx`
- `src/features/contractor/CityMultiSelect.jsx`
- `src/features/contractor/ContractorDashboard.jsx`
- `src/features/contractor/ContractorDiscoveryPage.jsx`
- `src/features/contractor/ContractorProfileForm.jsx`
- `src/features/contractor/ContractorProfilePage.jsx`
- `src/features/contractor/contractorProfileSchema.js`
- `src/features/contractor/contractorProfileSchema.test.js`
- `src/features/contractor/ContractorProposalsPage.jsx`
- `src/features/contractor/EditProposalModal.jsx`
- `src/features/contractor/egyptCities.js`
- `src/features/contractor/egyptCities.test.js`
- `src/features/contractor/PackageDetailsModal.jsx`
- `src/features/contractor/packageDiscovery.js`
- `src/features/contractor/packageDiscovery.test.js`
- `src/features/contractor/proposalBoq.js`
- `src/features/contractor/proposalBoq.test.js`
- `src/features/contractor/ProposalBuilderModal.jsx`
- `src/features/contractor/ProposalDetailsModal.jsx`
- `src/features/contractor/proposalEditSchema.js`
- `src/features/contractor/proposalFormSchema.js`
- `src/features/contractor/proposalStatus.js`
- `src/features/contractor/proposalStatus.test.js`
- `src/features/contractor/verificationDocuments.js`
- `src/features/contractor/verificationDocuments.test.js`
- `src/features/contractor/VerificationDocumentsCard.jsx`
- `src/features/execution/ExecutionDashboard.jsx`
- `src/features/landowner/ProjectDetailPage.jsx`
- `src/services/api/adminService.js`
- `src/services/api/authService.js`
- `src/services/api/authService.test.js`
- `src/services/api/contractorService.js`
- `src/services/api/executionService.js`
- `src/services/api/executionService.test.js`
- `src/services/api/packageService.js`
- `src/services/api/packageService.test.js`
- `src/services/api/projectFileService.js`
- `src/services/api/projectFileService.test.js`
- `src/services/api/projectService.js`
- `src/services/api/projectService.test.js`
- `src/services/api/proposalService.js`
- `src/services/api/proposalService.test.js`
- `src/services/storage/storageService.js`
- `src/services/storage/storageService.test.js`
- `src/services/supabase/client.js`
- `src/services/supabase/client.test.js`
- `src/utils/authRedirects.js`
- `src/utils/authRedirects.test.js`
- `src/utils/errors.js`
- `src/utils/errors.test.js`
- `supabase/config.toml`
- `supabase/migrations/20261117000001_fix_rpc_authorization.sql`
- `supabase/migrations/20261117000002_set_view_security_invoker.sql`
- `supabase/migrations/20261117000003_limit_milestone_status_updates.sql`
- `supabase/migrations/20261117175421_auth_profile_bootstrap.sql`
- `supabase/migrations/20261117181620_harden_business_update_paths.sql`
- `supabase/migrations/20261127130000_close_security_gaps.sql`
- `supabase/seed/seed.sql`
- `supabase/tests/run_real_postgres_tests.js`
- `vercel.json`

## Appendix B — PR #4 changed paths vs develop (34)
- `src/app/router/routes.jsx`
- `src/app/router/routes.test.jsx`
- `src/features/contractor/BoqItemsEditor.jsx`
- `src/features/contractor/CityMultiSelect.jsx`
- `src/features/contractor/ContractorDashboard.jsx`
- `src/features/contractor/ContractorDiscoveryPage.jsx`
- `src/features/contractor/ContractorProfileForm.jsx`
- `src/features/contractor/ContractorProfilePage.jsx`
- `src/features/contractor/contractorProfileSchema.js`
- `src/features/contractor/contractorProfileSchema.test.js`
- `src/features/contractor/ContractorProposalsPage.jsx`
- `src/features/contractor/EditProposalModal.jsx`
- `src/features/contractor/egyptCities.js`
- `src/features/contractor/egyptCities.test.js`
- `src/features/contractor/PackageDetailsModal.jsx`
- `src/features/contractor/packageDiscovery.js`
- `src/features/contractor/packageDiscovery.test.js`
- `src/features/contractor/proposalBoq.js`
- `src/features/contractor/proposalBoq.test.js`
- `src/features/contractor/ProposalBuilderModal.jsx`
- `src/features/contractor/ProposalDetailsModal.jsx`
- `src/features/contractor/proposalEditSchema.js`
- `src/features/contractor/proposalFormSchema.js`
- `src/features/contractor/proposalStatus.js`
- `src/features/contractor/proposalStatus.test.js`
- `src/features/contractor/verificationDocuments.js`
- `src/features/contractor/verificationDocuments.test.js`
- `src/features/contractor/VerificationDocumentsCard.jsx`
- `src/services/api/contractorService.js`
- `src/services/api/contractorService.test.js`
- `src/services/api/proposalService.js`
- `src/services/api/proposalService.test.js`
- `supabase/migrations/20261211010000_submit_proposal_with_boq.sql`
- `supabase/tests/run_real_postgres_tests.js`

## Appendix C — Shared paths (31; identical 21, different 10)
- `src/app/router/routes.jsx` — different
- `src/features/contractor/BoqItemsEditor.jsx` — byte-identical
- `src/features/contractor/CityMultiSelect.jsx` — byte-identical
- `src/features/contractor/ContractorDashboard.jsx` — different
- `src/features/contractor/ContractorDiscoveryPage.jsx` — byte-identical
- `src/features/contractor/ContractorProfileForm.jsx` — different
- `src/features/contractor/ContractorProfilePage.jsx` — different
- `src/features/contractor/contractorProfileSchema.js` — byte-identical
- `src/features/contractor/contractorProfileSchema.test.js` — byte-identical
- `src/features/contractor/ContractorProposalsPage.jsx` — byte-identical
- `src/features/contractor/EditProposalModal.jsx` — byte-identical
- `src/features/contractor/egyptCities.js` — byte-identical
- `src/features/contractor/egyptCities.test.js` — byte-identical
- `src/features/contractor/PackageDetailsModal.jsx` — byte-identical
- `src/features/contractor/packageDiscovery.js` — byte-identical
- `src/features/contractor/packageDiscovery.test.js` — byte-identical
- `src/features/contractor/proposalBoq.js` — byte-identical
- `src/features/contractor/proposalBoq.test.js` — different
- `src/features/contractor/ProposalBuilderModal.jsx` — byte-identical
- `src/features/contractor/ProposalDetailsModal.jsx` — byte-identical
- `src/features/contractor/proposalEditSchema.js` — byte-identical
- `src/features/contractor/proposalFormSchema.js` — different
- `src/features/contractor/proposalStatus.js` — byte-identical
- `src/features/contractor/proposalStatus.test.js` — byte-identical
- `src/features/contractor/verificationDocuments.js` — byte-identical
- `src/features/contractor/verificationDocuments.test.js` — byte-identical
- `src/features/contractor/VerificationDocumentsCard.jsx` — byte-identical
- `src/services/api/contractorService.js` — different
- `src/services/api/proposalService.js` — different
- `src/services/api/proposalService.test.js` — different
- `supabase/tests/run_real_postgres_tests.js` — different

## Appendix D — PR #3-only paths byte-identical to develop (79)
- `.env.example`
- `.github/pull_request_template.md`
- `.gitignore`
- `.vercelignore`
- `CONTRIBUTING.md`
- `docs/00-depi-readiness/TEAM-IMPLEMENTATION-HANDOFF.md`
- `docs/03-system-design/03-functional-requirements.md`
- `docs/03-system-design/09-sequence-diagrams.md`
- `docs/03-system-design/11-state-diagrams.md`
- `docs/03-system-design/20-design-decisions-and-traceability.md`
- `docs/03-system-design/diagrams/sequence-06-milestone-lifecycle.mmd`
- `docs/03-system-design/diagrams/state-milestone.mmd`
- `docs/05-implementation/database-setup-guide.md`
- `docs/08-team-work/task-allocation-matrix.md`
- `docs/08-team-work/team-task-breakdown.md`
- `docs/09-integration/FRONTEND-API-CONTRACTS.md`
- `docs/09-integration/INTEGRATION-READINESS-REPORT.md`
- `docs/09-integration/TEAM-INTEGRATION-HANDOFF.md`
- `docs/10-backend/AUTH_AND_EMAIL_CONFIGURATION.md`
- `docs/10-backend/AUTH_EMAIL_REMOTE_VERIFICATION.md`
- `docs/10-backend/BACKEND_AUDIT_REPORT.md`
- `docs/10-backend/BACKEND_TEST_RESULTS.md`
- `docs/10-backend/DATABASE_MIGRATION_ROLLOUT.md`
- `docs/10-backend/FINAL_INTEGRATION_TEST_REPORT.md`
- `docs/10-backend/FINAL_RELEASE_REPORT.md`
- `docs/10-backend/FINAL_REMOTE_DEPLOYMENT_PLAN.md`
- `docs/10-backend/PHASE_1_SECURITY_CLOSURE_REPORT.md`
- `docs/10-backend/PHASE_2_AUTH_EMAIL_CLOSURE_REPORT.md`
- `docs/10-backend/PHASE_3_FINAL_CLOSURE_REPORT.md`
- `docs/10-backend/POSTGRESQL_17_LOCAL_VALIDATION.md`
- `docs/10-backend/REMOTE_MIGRATION_VERIFICATION.md`
- `docs/10-backend/RLS_SECURITY_MATRIX.md`
- `docs/10-backend/TEAM_HANDOFF_GUIDE.md`
- `docs/10-backend/TEAM_INTEGRATION_CONTRACTS.md`
- `docs/PRODUCTION_AUTH_DEPLOYMENT_REPORT.md`
- `README.md`
- `README-INSTALL.md`
- `src/app/App.jsx`
- `src/app/App.test.jsx`
- `src/app/layouts/AuthLayout.jsx`
- `src/components/common/Navbar.jsx`
- `src/components/common/Navbar.test.jsx`
- `src/components/common/ProtectedRoute.jsx`
- `src/components/common/ProtectedRoute.test.jsx`
- `src/components/ui/Modal.jsx`
- `src/context/AuthContext.jsx`
- `src/features/auth/EmailConfirmedPage.jsx`
- `src/features/auth/ForgotPasswordPage.jsx`
- `src/features/auth/LoginPage.jsx`
- `src/features/auth/LoginPage.test.jsx`
- `src/features/auth/NotFoundPage.jsx`
- `src/features/auth/RegisterPage.jsx`
- `src/features/auth/ResendConfirmationForm.jsx`
- `src/features/auth/ResetPasswordPage.jsx`
- `src/features/execution/ExecutionDashboard.jsx`
- `src/services/api/adminService.js`
- `src/services/api/authService.js`
- `src/services/api/authService.test.js`
- `src/services/api/executionService.js`
- `src/services/api/executionService.test.js`
- `src/services/api/projectFileService.js`
- `src/services/api/projectFileService.test.js`
- `src/services/storage/storageService.js`
- `src/services/storage/storageService.test.js`
- `src/services/supabase/client.js`
- `src/services/supabase/client.test.js`
- `src/utils/authRedirects.js`
- `src/utils/authRedirects.test.js`
- `src/utils/errors.js`
- `src/utils/errors.test.js`
- `supabase/config.toml`
- `supabase/migrations/20261117000001_fix_rpc_authorization.sql`
- `supabase/migrations/20261117000002_set_view_security_invoker.sql`
- `supabase/migrations/20261117000003_limit_milestone_status_updates.sql`
- `supabase/migrations/20261117175421_auth_profile_bootstrap.sql`
- `supabase/migrations/20261117181620_harden_business_update_paths.sql`
- `supabase/migrations/20261127130000_close_security_gaps.sql`
- `supabase/seed/seed.sql`
- `vercel.json`

## Appendix E — PR #3-only paths differing from develop (6)
- `src/constants/routes.js`
- `src/features/landowner/ProjectDetailPage.jsx`
- `src/services/api/packageService.js`
- `src/services/api/packageService.test.js`
- `src/services/api/projectService.js`
- `src/services/api/projectService.test.js`

## Appendix F — PR #4-only paths (3)
- `src/app/router/routes.test.jsx`
- `src/services/api/contractorService.test.js`
- `supabase/migrations/20261211010000_submit_proposal_with_boq.sql`

## Appendix G — PR #3 changed paths absent from current develop (22); all are included in PR #4
- `src/features/contractor/BoqItemsEditor.jsx`
- `src/features/contractor/CityMultiSelect.jsx`
- `src/features/contractor/ContractorProfileForm.jsx`
- `src/features/contractor/contractorProfileSchema.js`
- `src/features/contractor/contractorProfileSchema.test.js`
- `src/features/contractor/ContractorProposalsPage.jsx`
- `src/features/contractor/EditProposalModal.jsx`
- `src/features/contractor/egyptCities.js`
- `src/features/contractor/egyptCities.test.js`
- `src/features/contractor/PackageDetailsModal.jsx`
- `src/features/contractor/packageDiscovery.js`
- `src/features/contractor/packageDiscovery.test.js`
- `src/features/contractor/proposalBoq.js`
- `src/features/contractor/proposalBoq.test.js`
- `src/features/contractor/ProposalDetailsModal.jsx`
- `src/features/contractor/proposalEditSchema.js`
- `src/features/contractor/proposalFormSchema.js`
- `src/features/contractor/proposalStatus.js`
- `src/features/contractor/proposalStatus.test.js`
- `src/features/contractor/verificationDocuments.js`
- `src/features/contractor/verificationDocuments.test.js`
- `src/features/contractor/VerificationDocumentsCard.jsx`
