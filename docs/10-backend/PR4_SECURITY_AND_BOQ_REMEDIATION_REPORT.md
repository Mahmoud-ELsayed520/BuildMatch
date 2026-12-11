# PR #4 Security and BOQ Remediation Report

**Status: `HARDENING AND VALIDATION PASSED — READY FOR FINAL REVIEW`**

## Commit and branch state

- Original expected HEAD: `ea8c8e8aece8bfd1137f9c3686385318c09bfea0`.
- Current HEAD after local remediation: `ea8c8e8aece8bfd1137f9c3686385318c09bfea0` (no commit created).
- Branch: `codex/contractor-stabilization-v2`, upstream `origin/codex/contractor-stabilization-v2`.
- New migration: `supabase/migrations/20261211020000_enforce_rpc_only_proposal_submission.sql`.
- Commit and push: **not performed**. An earlier run was blocked while only PostgreSQL 18 was available; after provisioning isolated PostgreSQL 17.12, the database suite passed. The additional runner hardening below was then validated in a fresh run.
- PR #4 and PR #3 were not modified. Production Supabase was not accessed or changed.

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

These tests use `SET LOCAL ROLE authenticated` and JWT subject claims in the existing runner. All 45 security/database tests passed on PostgreSQL 17.12 after two clean migration and seed cycles. The critical negative cases listed above were executed; direct submitted/draft inserts, status promotion, forged BOQ writes, parent-project eligibility bypass, unauthorized contractor reads/updates, and direct total tampering were denied as expected. RPC success persisted proposal and BOQ rows atomically, and rejected cases left no partial proposal.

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
| Focused runner identity and BOQ validation tests | **Passed:** 16 tests across 2 files (`npm test -- --pool=threads --maxWorkers=1 --minWorkers=1 supabase/tests/postgresTestSafety.test.js src/features/contractor/proposalBoq.test.js`). |
| Full application suite | **Passed:** 32 files, 163 tests (`npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`). |
| `npm run lint` | **Passed** after runner and decimal hardening. |
| `npm run build` | **Passed** after runner and decimal hardening (Vite production build). |
| `node --check supabase/tests/run_real_postgres_tests.js` | **Passed**. |
| `git diff --check` | **Passed**. |
| PostgreSQL migration/security suite (`npm run test:db`) | **Passed:** PostgreSQL 17.12, isolated fresh database `buildmatch_real_test` on `127.0.0.1:5433`; two clean migration/seed cycles, 13 migrations each, zero skipped statements; 45 passed, 0 failed. |
| Fresh migration cycles, seed, new negative SQL tests | **Passed:** both clean cycles and all new ACL, RLS, DML-denial, RPC eligibility, BOQ persistence, and numeric boundary tests completed successfully. |

The application tests do not verify PostgreSQL ACL/RLS behavior; those behaviors were validated by the real PostgreSQL 17.12 suite above.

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

After this hardening, the focused tests passed (16/16), the real PostgreSQL 17.12 suite passed (45/45 across two clean cycles; 13 migrations and seed each cycle), the full application suite passed (163 tests across 32 files), lint and production build passed, `node --check supabase/tests/run_real_postgres_tests.js` passed, and `git diff --check` passed. The temporary PG17 server is stopped; PostgreSQL 18 on port 5432 and `.pgdata_test` remained unchanged. The generated test credential remains outside the repository and is not included in Git.

**No commit, push, PR update, or Production Supabase modification occurred.**
