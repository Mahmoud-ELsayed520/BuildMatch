# Phase 5 — Production & Auth Closure Report

**Date:** 2026-12-12
**Decision:** `PARTIALLY ACCEPTED`
**Scope:** GitHub `main`, Vercel Production, and read-only Supabase verification

## Executive summary

The existing production deployment had a working Vercel SPA rewrite and served the application on direct route requests. Browser inspection found one application-level discrepancy: `/signup` returned the React 404 page while the existing registration form was at `/register`. A small alias was added to render the existing registration page at both paths, covered by a route test, pushed to `main`, and deployed to Production.

The production alias and static assets now respond successfully; unauthenticated visits to protected dashboards redirect to `/login`. Automated checks and GitHub CI pass. Real signup/login/recovery and Hosted Supabase migration/Auth configuration could not be verified without an authorized test mailbox/account and read-only management access. No real Auth requests, Supabase writes, migrations, or Vercel setting changes were made.

## Git and delivery baseline

| Item | Evidence |
|---|---|
| Initial branch | `main` |
| Initial HEAD and `origin/main` | `101d16c40cc61b4d1b546fd026b30f75f66af43a`, clean worktree |
| Application release commit | `6345fab4fb6043a87c0e0d820a54a0a0d2a2cb23` |
| Changed files | `src/constants/routes.js`, `src/app/router/routes.jsx`, `src/app/router/routes.test.jsx` |
| Change | Added `/signup` as an alias to the existing `RegisterPage`; retained `/register` |
| Push | Normal push to `origin/main`; no history rewrite |
| CI | Run `48949339344`: `build-and-test` and `windows-tests` both completed successfully |

This report is a documentation-only follow-up to the application release. The final GitHub `main` HEAD after publishing this report is recorded in the completion response.

## Production routing and deployment

`vercel.json` is tracked at the repository root and rewrites client routes to `/index.html`. The Vercel project is `build-match`, connected to the repository's `main` branch. The repository has no tracked `api/`, `functions/`, `src/api/`, or `src/functions/` routes, so the catch-all does not shadow an existing serverless API. Application data access uses Supabase directly.

| Deployment evidence | Result |
|---|---|
| Previous deployment before the alias fix | Ready; `dpl_2UrmRuG6QtnaeTquRMXtbMSpMaBt`; served `/signup` as the SPA's 404 page |
| Fix deployment | Ready; `dpl_GHdfuhmu7zU1g143mZwj7q7X1tZ6` |
| Production deployment URL | `https://build-match-c8i7rjf0h-mahmoudelsayed2005710-9689s-projects.vercel.app` |
| Production alias | `https://build-match-virid.vercel.app` |
| Source association | GitHub Vercel status for commit `6345fab4fb6043a87c0e0d820a54a0a0d2a2cb23` is `success` and links to the fix deployment |
| Project settings | No changes made |

### Production route and asset checks

Direct browser navigations returned HTTP 200 and rendered the expected client page:

| Path | Result |
|---|---|
| `/` | Home page rendered |
| `/login` | Login form rendered |
| `/register` | Registration form rendered |
| `/signup` | Same registration form rendered |
| `/forgot-password` | Recovery request page rendered |
| `/reset-password` | Reset page rendered; no recovery link was submitted |
| `/auth/confirmed` | Confirmation callback page rendered |
| `/landowner`, `/contractor`, `/admin`, `/execution/packages/42` | Direct requests served the app; unauthenticated client navigation redirected to `/login` |
| `/execution/packages/42` after browser refresh | HTTP 200; protected route redirected to `/login` |
| `/__phase5_unknown__` | HTTP 200 app shell; React rendered its expected “Page not found” screen |

Production JavaScript and CSS assets returned HTTP 200 with JavaScript and CSS content types. These checks verify route delivery and client rendering, not access to authenticated dashboard data.

## Supabase client and security review

- Vercel Production lists `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The Vercel CLI masks values; no full environment value was retrieved or included here.
- `vercel env ls preview` completed successfully but listed no Preview environment variables. Preview builds therefore lack the two required `VITE_` settings unless supplied through another verified build source; no Preview settings were changed.
- The production build completed successfully, and the project's Vite build guard validates required URL/key shape and rejects privileged service-role/secret key patterns.
- Application client code reads only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. A source scan found no use of `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, or database password variables in browser code. No private value was extracted for bundle comparison.
- Registration validation permits only landowner or contractor roles. The database signup trigger independently maps user-controlled metadata to those roles and never permits self-service admin creation.
- Protected routes use the profile role. Local SQL migrations enforce RLS and restrict profile updates to non-role columns; admin RPC implementations check `auth.uid()` and `private.is_admin()` server-side and grant execution to authenticated users only.
- `adminService.js` uses protected RPCs for admin user listings, user details, dashboard metrics, verification, and report resolution. No direct frontend role/account write was found.
- No confirmed Critical or High issue was found in this scoped source/config review. This is not a penetration test or a verification of the deployed database's actual policy state.
- The public Supabase Auth settings endpoint returned HTTP 401 without an API key. The Supabase CLI is unavailable locally. No settings values, account records, logs, or database contents were accessed.

## Hosted Supabase reconciliation

| Item | Local expected state | Hosted observed state | Result |
|---|---|---|---|
| Migration history | 32 ordered migrations in the repository/runner | No authorized read-only management connection available | `UNKNOWN` |
| Admin RPCs (`admin_list_users`, `admin_get_user_by_id`, `admin_get_dashboard_metrics`, `resolve_admin_report`) | Implementations exist in local migrations and frontend services call them | Function presence was not queried | `UNKNOWN` |
| RLS and role policies | Local migrations contain RLS, restricted profile updates, and server-side admin checks | Hosted policy state was not queried | `UNKNOWN` |
| Auth settings / redirect allowlist / SMTP | Client callbacks use fixed app routes and HTTPS origin validation | Public settings request returned 401; management access unavailable | `UNKNOWN` |
| Production client configuration | Vercel Production variable names are present; Vercel build succeeded | Secret/public values were not retrieved | `PASSED BUILD VALIDATION`; value-level comparison not performed |
| Preview client configuration | Two required `VITE_` settings are required by the build guard | Preview environment listing contained no variables | `MISSING`; owner must configure securely if Preview deployments are required |

The earlier integration evidence records PostgreSQL 17.12 validation of all 32 migrations twice with 170 assertions passing. It was not rerun because this phase changed only frontend routing; neither `.pgdata_test` nor `.pgdata_test17` was accessed.

## Authentication evidence

**Automated:** Auth service, callback URL, recovery, reset-page, session/profile lifecycle, and route-guard tests passed as part of the full suite.

**Production UI:** Login, registration, forgot-password, reset-password, and email-confirmation pages rendered. No signup, login, recovery, password change, or logout request was submitted.

**Real Auth:** `NOT VERIFIED / BLOCKED`. No authorized existing test account and mailbox were available. Email delivery, confirmation, reset-link completion, session persistence with a real user, and role-based authenticated redirects remain unverified.

## Validation results

| Command/check | Result |
|---|---|
| `npm run test` | Exit 0; 52 test files, 358 tests passed |
| `npm run lint` | Exit 0 |
| `npm run build -- --outDir <fresh system-temp directory>` | Exit 0; Vite transformed 1,741 modules; output was outside the repository and used non-secret CI-only test values |
| `node --check src/constants/routes.js` | Exit 0 |
| `git diff --check` | Exit 0 |
| GitHub Actions run `48949339344` | Both `build-and-test` and `windows-tests` succeeded |
| Vercel Production deployment | Ready; fix commit received a successful Vercel status |
| Production routes and assets | Route/browser and JavaScript/CSS HTTP checks passed as listed above |
| PostgreSQL | Not rerun; no database code or migrations changed. Earlier PG 17.12 evidence is historical and separately identified above. |

The temporary build directory was removed after validation. `dist/` was not used as a build target and its file hashes were unchanged. No protected PostgreSQL directory was accessed.

## Operations not performed

- No Auth account creation/modification, real login/signup/recovery, or password change.
- No Hosted Supabase database/schema/data/migration operation or Auth setting change.
- No Vercel project setting or environment variable change.
- No secret values were copied to source or this report.
- No branch switch, force push, or Git history rewrite.
- No change to `dist/`, `.pgdata_test`, or `.pgdata_test17`.

## Final decision and owner actions

**`PARTIALLY ACCEPTED`** — the application routing fix is on GitHub `main`, deployed to Production, and the required unauthenticated route behavior is verified. Full Production/Auth closure is blocked by unknown Hosted Supabase migration/security state and missing real-mailbox Auth evidence. Preview deployments also need public client settings if they are expected to build.

To complete acceptance, provide read-only Supabase management access for migration/Auth/RLS inspection and an authorized existing test account with its test mailbox for the real confirmation and recovery flow. If Preview deployments are required, configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Preview using verified public values. No Hosted writes are requested by this report.
