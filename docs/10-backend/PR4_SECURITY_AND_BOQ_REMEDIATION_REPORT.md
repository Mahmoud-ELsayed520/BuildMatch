# PR #4 Security and BOQ Remediation Report

**Status: Historical remediation record; the current repository/readiness state is in [the full project audit](../FULL_PROJECT_AUDIT_AND_REMEDIATION_REPORT.md).**

## Commit and branch state

- Branch: `codex/contractor-stabilization-v2`.
- HEAD before this documentation correction: `ce157ce916bd59cfed6ad2390f0f44086c43f5fc`.
- Earlier contractor remediation commit: `76bf75543f6d00137a539daa9cd55762e103a522`.
- Latest Windows CI commit at the time of this validation: `ce157ce916bd59cfed6ad2390f0f44086c43f5fc`.
- At the pre-correction checkpoint, PR #4 was open, targeted `develop`, and had head `ce157ce`. The original documentation-only correction was included in a commit that advanced that head; the report intentionally does not embed its own commit SHA.
- PR #4 was subsequently merged into `develop` at `d007341838631a7ede397f387c463170e0e928d0` and is now closed. PR #3 remains open against `main`. The merge happened after the documentation correction recorded here.
- This report’s validation claims are historical and tied to the commits/states explicitly named below; they do not represent validation of the current uncommitted audit changes or the three newer migrations.
- New migration: `supabase/migrations/20261211020000_enforce_rpc_only_proposal_submission.sql`.
- The original final correction changed only this report. It did not modify application code, SQL migrations, tests, CI workflow, or configuration.
- PR #3 and the original teammate branch remain untouched. No merge was performed as part of the original documentation-only correction.

## Latest Windows CI results on `ce157ce`

All three GitHub check runs passed on `ce157ce916bd59cfed6ad2390f0f44086c43f5fc`:

| Check | Result |
|---|---|
| `windows-tests` | **Passed** — lint, application tests, and PostgreSQL safety unit tests on Windows. |
| `build-and-test` | **Passed** — Production Build on Ubuntu. |
| `Vercel Preview Comments` | **Passed**. |

Workflow run: [BuildMatch CI #48740837519](https://github.com/Mahmoud-ELsayed520/BuildMatch/actions/runs/48740837519).

The current workflow does **not** run the real PostgreSQL 17.12 harness. It runs application and PostgreSQL safety unit tests on Windows, and the Production Build on Ubuntu.

## Security model before and after

**Before:** authenticated users had proposal INSERT privileges and an INSERT RLS policy allowing approved contractors to create `draft` or `submitted` rows. Proposal-item INSERT was granted with a policy allowing writes against the contractor's draft proposal. A direct proposal insert could therefore skip the validated atomic submission RPC and could ignore parent-project eligibility. Direct content UPDATE allowed `total_price`, so the stored proposal total could also be made inconsistent with its immutable BOQ. The application service exposed `submitProposal()` as a direct submitted-row insert.

**After (source, migration, and PostgreSQL 17.12 database execution verified):** authenticated users have no proposal INSERT/DELETE, no status UPDATE, and no `total_price` or `currency` UPDATE privileges. They retain only the existing owner-scoped term-edit columns. Proposal item INSERT/UPDATE/DELETE and their column grants are revoked. Direct proposal/item INSERT policies are dropped. The authenticated `submit_proposal_with_boq` RPC remains the sole supported creation path; it performs approval, parent project/package eligibility, BOQ precision/total validation and inserts all rows in one transaction. Its `SECURITY DEFINER`, fixed `search_path`, and explicit execute grants are retained. Drafts are not a client workflow; the RPC's draft state is transient within its transaction.

Existing proposal SELECT RLS and owner/admin contract are unchanged. Proposal editing remains available for duration and narrative/payment terms. Proposal withdrawal and contractor selection continue through their existing RPCs. Admin and Landowner paths were not changed.

## Proposal write-path inventory and disposition

| Path | Disposition |
|---|---|
| `proposalService.submitProposal()` direct `INSERT` | Removed after repository-wide search found no production caller; only the obsolete service test used it. |
| `proposalService.submitProposalWithBoq()` → `submit_proposal_with_boq` | Retained as the sole application submission path; RPC remains the sole authenticated table-write route for proposal/item creation. |
| `submit_proposal_with_boq` SQL proposal and item inserts/status transition | Retained; function validates authenticated approved contractor, package and parent project states, payload precision and exact item sum in one transaction. |
| `proposalService.updateMyProposal()` direct `UPDATE` | Retained for owner-scoped editable terms. Service allowlist and new database grant exclude price, currency, status, identity, decision fields and BOQ rows. RLS still scopes rows to the owning contractor. |
| Proposal withdrawal | Existing `withdraw_proposal` RPC retained; no direct status privilege is granted. |
| Landowner/admin proposal reads and decision/selection behavior | Existing RLS and RPCs retained; no new read grants or policies introduced. |
| Proposal item reads | Existing RLS select policy and select grants retained. Nested query is filtered by the proposal's existing visibility policy. |
| Direct proposal item insert/update/delete | Revoked for `PUBLIC`, `anon`, `authenticated`, and `service_role`; item INSERT policy dropped. |

Repository search covered proposal services, UI, tests, and migrations for direct proposal insert, status update, proposal item DML, `submitProposal`, and submission RPC references. Current UI submission calls the RPC; the edit modal does not edit price or BOQ rows.

## Negative database tests executed

`supabase/tests/run_real_postgres_tests.js` now applies 13 migrations on each clean cycle and includes checks for:

- Authenticated proposal INSERT/DELETE, proposal status/price/currency UPDATE, and item INSERT/UPDATE/DELETE ACLs; editable proposal terms and RPC execution remain granted.
- Direct submitted proposal and direct draft insertion denial.
- Draft-to-submitted promotion and BOQ item forgery denial.
- Direct table-write denial for an open package whose parent project is still a draft, plus RPC rejection for that ineligible parent project.
- Another contractor cannot read or update a proposal or its BOQ.
- Existing authorized RPC success persists proposal and every BOQ row atomically; existing invalid-total RPC rejection checks rollback and absence of partial rows.
- RPC numeric boundaries: minimum accepted quantity/price, inclusive configured maxima, +0.01 and fractional-above-maximum rejections, total maximum, and rejected precision/total cases with no partial proposal.

These tests use `SET LOCAL ROLE authenticated` and JWT subject claims in the existing runner. All 45 security/database tests passed on PostgreSQL 17.12 after two clean migration and seed cycles, with 13 migrations and seed applied in each cycle. This real database run was performed before the Windows-only CI commit `ce157ce`; it was not rerun on that commit. The critical negative cases listed above were executed; direct submitted/draft inserts, status promotion, forged BOQ writes, parent-project eligibility bypass, unauthorized contractor reads/updates, and direct total tampering were denied as expected. RPC success persisted proposal and BOQ rows atomically, and rejected cases left no partial proposal.

## BOQ retrieval and UI

`getMyProposals()` now selects `proposal_items(*)` in the same nested Supabase relation query as each caller-owned proposal and its package/project, avoiding per-proposal N+1 queries. Supabase RLS continues to limit the nested item relation. `ContractorProposalsPage` passes the loaded proposal to `ProposalDetailsModal`; the modal renders its included items directly rather than issuing a second package-wide proposal query. Parent loading and query failures remain handled by the page. Empty legacy BOQs continue to show the existing empty state.

Added a service test for the nested BOQ result and component tests for row description, quantity, unit, localized unit price, and an empty BOQ.

## Numeric contract

The existing intended limits are preserved and named in `proposalBoq.js` for frontend reuse and documentation:

- Quantity: `0 < quantity <= 99,999,999`, at most two decimal places.
- Unit price: `0 <= unit_price <= 999,999,999`, at most two decimal places.
- Proposal total: `0 < total <= 999,999,999,999`, stored/compared to two decimals.
- BOQ line totals use two-decimal rounding; proposal total must equal the sum of rounded line totals.

The SQL RPC enforces the same quantity, price, total, and cent precision limits. The frontend now validates the original decimal text before numeric conversion, accepts trailing zeroes beyond two places (for example `1.2300`), and rejects meaningful excess precision such as `1.00000000005`. JavaScript and SQL boundary/rounding cases passed.

## Validation actually run

| Check | Result |
|---|---|
| PostgreSQL safety focused tests on Windows at `ce157ce` | **Passed:** 5/5 (`npm test -- --reporter=dot supabase/tests/postgresTestSafety.test.js`). |
| Full application suite on Windows at `ce157ce` | **Passed:** 164 tests across 32 files (`npm test -- --reporter=dot`). |
| `npm run lint` on Windows at `ce157ce` | **Passed**. |
| Production build on Windows at `ce157ce` | **Passed** (Vite production build). |
| `git diff --check` on the `ce157ce` changes | **Passed**. |
| GitHub Actions on `ce157ce` | **Passed:** `windows-tests`, `build-and-test` (Ubuntu Production Build), and `Vercel Preview Comments`; see [workflow run #48740837519](https://github.com/Mahmoud-ELsayed520/BuildMatch/actions/runs/48740837519). |
| Earlier focused runner identity and BOQ tests | **Passed:** 16 tests across 2 files. This is an earlier pre-Windows-CI validation; its exact execution SHA was not recorded. |
| Earlier full application suite | **Passed:** 32 files, 163 tests. This is an earlier pre-Windows-CI validation; its exact execution SHA was not recorded. |
| `node --check supabase/tests/run_real_postgres_tests.js` | **Passed** in the earlier remediation validation; its exact execution SHA was not recorded. |
| PostgreSQL migration/security suite (`npm run test:db`) | **Passed before `ce157ce`:** PostgreSQL 17.12, isolated database `buildmatch_real_test` on `127.0.0.1:5433`; two clean migration/seed cycles, 13 migrations each, zero skipped statements; 45 passed, 0 failed. The exact execution SHA was not recorded. |

The application tests do not verify PostgreSQL ACL/RLS behavior; those behaviors were validated by the real PostgreSQL 17.12 suite above.

The local real PostgreSQL harness was not rerun on `ce157ce`: the locally available PostgreSQL version was 18, while the harness requires 17.12. No database operation was performed for this documentation correction.

## Files in this remediation

- `supabase/migrations/20261211020000_enforce_rpc_only_proposal_submission.sql`
- `supabase/tests/run_real_postgres_tests.js`
- `supabase/tests/postgresTestSafety.js`
- `supabase/tests/postgresTestSafety.test.js`
- `src/services/api/proposalService.js`
- `src/services/api/proposalService.test.js`
- `src/features/contractor/ProposalDetailsModal.jsx`
- `src/features/contractor/ProposalDetailsModal.test.jsx`
- `src/features/contractor/proposalBoq.js`
- `src/features/contractor/proposalBoq.test.js`
- `src/features/contractor/proposalFormSchema.js`
- `docs/10-backend/PR4_SECURITY_AND_BOQ_REMEDIATION_REPORT.md`

The pre-existing untracked `BUILDMatch_PR3_vs_PR4_COMPLETE_AUDIT.md` was preserved and not included in this list of remediation changes. No environment files, secrets, generated build files, or unrelated Admin, Execution, or Landowner source files were changed.

## Runner hardening and final status

The startup path now validates PostgreSQL version and canonical data-directory identity immediately after connection; a mismatch throws a dedicated safety error and terminates only the process spawned by this runner. The same identity helper protects an already-running server, and database termination/drop/create operations repeat the identity check immediately before execution. Regression tests verify path normalization, reject mismatched started-server identity, and prove the destructive callback is not invoked on mismatch.

In the earlier remediation validation, the focused tests passed (16/16), the real PostgreSQL 17.12 suite passed (45/45 across two clean cycles; 13 migrations and seed each cycle), the full application suite passed (163 tests across 32 files), lint and production build passed, and `node --check supabase/tests/run_real_postgres_tests.js` passed. On the later `ce157ce` Windows CI state, the focused safety tests passed (5/5), the full application suite passed (164 tests across 32 files), lint and production build passed locally, and all three GitHub check runs passed. The local real PostgreSQL suite was not rerun on `ce157ce` because only PostgreSQL 18 was available. At the end of the earlier PostgreSQL 17.12 validation, its temporary server was stopped; PostgreSQL 18 on port 5432 and `.pgdata_test` were reported unchanged. The generated test credential remained outside the repository and was not included in Git.

## Production and release safety

No Production Supabase migration was applied, and no Production Supabase data or schema was modified. The new migration requires a separate review and explicit release approval before any production deployment.

The original documentation-only commit updated PR #4's head. PR #4 is now merged and closed; no merge was performed as part of that documentation correction. The current audit has not created a commit or pushed changes.
