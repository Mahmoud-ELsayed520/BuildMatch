# BuildMatch production authentication investigation

**Updated:** 2026-11-27
**Status:** READY WITH DOCUMENTED LIMITATIONS — route and configuration fixes are deployed; real account sign-in remains unverified.

## Final production authentication check

- Browser automation was not available in this environment (no Playwright/Puppeteer package or browser executable was found). Production was checked through HTTP route requests and static bundle inspection only.
- The deployed bundle contains the expected Supabase project URL and public anon key, verified by private boolean comparison. No key or token value is included in this report.
- No authorized existing test account was provided or available in the workspace. To avoid using credentials without authorization, no authentication request was sent. Therefore there is no observed sign-in response status, `name`, or `code`, and no authenticated dashboard or refresh/session-persistence result to report.
- Source inspection shows the supplied invalid-credentials UI message is mapped from Supabase Auth codes `invalid_credentials` or `invalid_login_credentials`. If that message was shown during a real login, the failure occurred at the authentication stage, before profile retrieval, role resolution, or dashboard navigation. This is a source-based conclusion about the reported message, not a newly observed production response.
- After successful Supabase authentication, the app fetches the user's `profiles` row, then resolves the dashboard route from the profile role (or a safe return path). Profile errors have separate error codes and messages. These later stages remain unverified in production.
- Evidence still needed to complete production auth verification: an authorized existing test account, permission to perform one login using that account, and browser automation or an equivalent browser session. The check should capture only response status plus safe `name`/`code` metadata, confirm the role-appropriate destination, and refresh once to verify the session persists.

## Confirmed findings

### Direct auth route failure

The active Production deployment returned HTTP 200 for `/` and Vercel `NOT_FOUND` (HTTP 404) for direct requests to `/login`, `/register`, `/forgot-password`, and `/reset-password`. The project is a Vite single-page app using React Router, but had no `vercel.json` fallback. Therefore a direct visit or refresh of an auth route failed before the React app could handle the route. This is a confirmed production routing defect. A Vercel SPA rewrite is now added.

### Sign-in error shown inside the app

The supplied Arabic sign-in error is produced by the frontend's safe message mapper for Supabase `invalid_credentials` / `invalid_login_credentials` errors. This identifies the response category represented by the UI, but does not identify whether the account is unknown, the password is wrong, or another account-level condition applies. No authorized account or raw sign-in response was available, so that account-specific cause remains **NOT TESTED**. The fix does not bypass password checks or alter Supabase policies.

### Production configuration

- Vercel project `build-match` is linked to `Mahmoud-ELsayed520/BuildMatch`; framework is Vite. Its configured Production branch is `main`. Before this fix, the active Production deployment was manually built from `develop` at `4b4526e386c424ead19895dc9e7fcef0c6621d82`, and reported `gitDirty=1`.
- Both required Production variables, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, exist. Private, value-free comparisons confirmed both match the local values. The current production JavaScript bundle embeds those same values and references the expected Supabase project. The public key was checked as non-privileged; no key value is recorded here.
- The public Supabase Auth settings endpoint is reachable. It reports signup enabled, email provider enabled, and auto-confirm disabled (email confirmation is required). The app uses the expected confirmation callback path.
- Hosted Site URL/redirect allowlist, SMTP/template settings, and current remote migration/profile-trigger state could not be inspected with available Supabase management access. No Supabase setting or database state was changed.

## Files inspected

Auth context and hook, auth service, Supabase client, router, root/dashboard/auth layouts, Navbar, route guards, login/register/recovery/reset/confirmation pages, auth validations, error mapping, related tests, Vite/package configuration, `.gitignore`, `.vercelignore`, Supabase local configuration, and existing backend verification reports.

## Files changed

- `vercel.json`: added the Vercel-recommended SPA fallback to `/index.html` so React Router can serve direct auth and protected-route requests.
- `src/features/auth/LoginPage.jsx`: development-only diagnostics now report only validated error name/code/status fields. Production UI remains user-safe; raw messages, tokens, and stack traces are not logged.
- `src/utils/errors.js`: added the allowlisted diagnostic-field sanitizer.
- `src/features/auth/LoginPage.test.jsx`: added mocked form validation, role redirect, invalid credentials, email-confirmation, and network-error tests.
- `src/utils/errors.test.js`: added distinct auth error mapping and diagnostic-sanitization tests.
- `.gitignore`: retains the exact ZIP exclusion and `.vercel` exclusion while keeping `.env.example` tracked and local environment files ignored.
- `.vercelignore`: excludes environment files, docs, root migration files, test files, local database data, temporary Supabase data, logs, and the ZIP from the deployment upload. Root-only exclusions preserve `src/services/supabase/client.js`.
- This report: records findings and actual verification state.

## Security and database verification

- Frontend uses the public Supabase client variables only; the service-role key is not referenced by the browser client. The client rejects privileged keys.
- No RLS, role, authentication, or database policy was weakened. No remote migration or data mutation occurred.
- Local PostgreSQL 17.12 harness: **2 clean migration cycles; 38 security assertions passed, 0 failed**. It ran only against the dedicated local validation cluster on a separate test port.
- Git ignore checks confirmed `.env.local`, `.vercel`, and the ZIP are excluded; `.env.example` is not ignored.
- Vercel `--dry --json` upload inspection confirmed the ZIP, env files, docs, Supabase migrations, test files, and database contents are not uploaded. PostgreSQL directory names appear only as empty directory placeholders in the dry-run file list; their contents are explicitly in the ignored list.

## Automated checks

- `npm test`: **15 files passed; 56 tests passed; 0 failed**.
- `npm run lint`: passed.
- `npm run build`: passed; Vite transformed 1,691 modules.
- `npm run test:db`: passed as above.
- `git diff --check`: passed before each commit.
- Post-deployment HTTP smoke check: `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/confirmed`, and `/landowner` all returned HTTP 200 with the app shell.
- Live production JavaScript embeds the expected Supabase URL and public key (boolean comparisons only); no placeholder Supabase config was found.
- No browser console/network session or real-account sign-in, registration, recovery, or logout test was performed. The final production auth check above records the exact evidence gap.

## Deployment and remaining verification

- Existing deployment before this fix: `dpl_2U75jiPu9djHDRcJ4Vum2ewTz9nv`, target Production, Ready, alias `build-match-virid.vercel.app`; source was the `develop` SHA above with `gitDirty=1`.
- Production URL: `https://build-match-virid.vercel.app/`.
- The first manual deployment attempt failed during the Vercel build because an unanchored `supabase/` ignore pattern also excluded `src/services/supabase/client.js`. The failure was caught before Ready. A corrective commit root-anchored exclusions; final dry-run confirms the frontend client is uploaded while migrations and local data are excluded.
- Successful deployment: **`dpl_8a56h9uFmLUTLyoJcgFTDJ7uEhvp`**, target Production, Ready, production alias `https://build-match-virid.vercel.app/`, deployment URL `https://build-match-p2djgg4du-mahmoudelsayed2005710-9689s-projects.vercel.app`.
- Vercel confirms source SHA `e93b06ce63e105469ce1e302b88e31f3a08ce35b` on `develop`; the production alias points to this deployment. The local Git tree was clean at deployment time. Vercel's response omitted `gitDirty`, so that field was not independently confirmed.
- The Vercel project remains configured for `main`; the requested `develop` Production release was deployed explicitly without changing that project setting.
- The supplied invalid-credentials message still needs account-level verification with an authorized existing test account. No credentials were invented or used, and no production auth POST was sent. The exact sign-in status/code/name, profile retrieval, role resolution, dashboard redirect, and session persistence are unverified; see the final production authentication check above.

## Phase 6.4 read-only recheck — 2026-12-12

- Vercel CLI inspection identified production deployment `dpl_3qwZM4DtyuMasv4LgCpKqStVnFA9`, Ready, for `build-match-virid.vercel.app`; its Git source is `Mahmoud-ELsayed520/BuildMatch`, branch `main`, SHA `d7704a3ec650fa4a0a2b6be76742385b10a6c853`. This differs from the local branch/HEAD.
- The exact deployed source was inspected read-only. `vercel.json` is absent at that SHA (raw GitHub response 404); its `vite.config.js` has no rewrite configuration. The Vercel project reports framework Vite, repository root as the default root, and unset/default build and output overrides. The build script is `vite build`. The active local `vercel.json` is already tracked in the local HEAD and contains the catch-all rewrite to `/index.html`.
- This establishes the production 404 cause: the serving `main` revision lacks the SPA rewrite file. The project root and Vite output configuration do not show a conflicting override. The required production-source change is to include the existing SPA rewrite in the deployed revision and perform a separately approved deployment; no deployment was performed in this phase.
- Read-only requests returned 200 HTML with the React root for `/`. `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/confirmed`, and an unknown path all returned 404 `text/plain` responses rather than the SPA shell. The published JavaScript contains the Auth route markers and matched the local public Supabase URL/key by boolean comparison, but direct requests never reach that client router. The bundle did not contain the names of server-side service-role, secret-key, or database-password variables.
- The production environment listing contained 20 variable names, including `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; no values were requested or recorded. The Preview environment listing returned no variable names. A future Preview build of the local source, whose Vite build guard requires the public settings, therefore needs separately configured Preview variables; none were added.
- The Vercel project inspection reported Node.js `26.x`. The available read-only build-log and 404 request-log commands returned no log lines.
- A read-only public Auth settings request returned HTTP 200 and reported email enabled, signup enabled, and email auto-confirm disabled. This does not verify redirect allowlists, SMTP/templates, message delivery, or account-level behavior.
- No production Auth POST, account operation, mailbox access, Supabase setting change, Vercel setting change, or deployment was performed. No authorized test account/mailbox was available; real GoTrue signup/login/recovery/session flows remain unverified.
