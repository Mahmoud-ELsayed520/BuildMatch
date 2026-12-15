# BuildMatch Phase 2 — Local Auth, Email UX, and Account Lifecycle

**Status: local implementation and app checks complete; hosted Auth/email behavior unverified.** No Supabase Remote operations, Auth dashboard changes, SMTP changes, commits, pushes, or Phase 3 migration application occurred.

## Work completed

- Signup calls Supabase Auth only and never directly writes profile tables. Signup `user` and `session` are handled independently. A missing session produces neutral confirmation guidance; an authenticated session is routed only after the database profile has loaded, using its database role.
- Resend confirmation uses Supabase `auth.resend`, fixed callback route, a 60-second user-interface cooldown, and neutral language. The cooldown is not a replacement for server throttling; accepted requests are not described as delivered messages.
- Login return destinations are constrained to same-origin internal paths. Auth redirects accept only fixed callback paths and require HTTPS outside loopback development. Login destination uses the loaded database role.
- Auth state callback does not invoke/await another Supabase API. It records the session/event synchronously and defers profile loading; sequence guards discard stale results. Missing or failed profiles fail closed. Raw Auth and profile errors are not logged.
- Recovery callback is fixed to `/reset-password`; only `PASSWORD_RECOVERY` event unlocks password update. Update checks for an active session, password length/match are checked client-side, and provider errors are mapped without displaying tokens or raw messages.
- Added `/auth/confirmed` callback UX, expired/error-link handling without echoing query/hash values, resend UX, and profile availability handling.
- Safe error messages cover permission, duplicate signup, pending confirmation, rate limits, expired links, missing profiles, and bootstrap errors. Copy avoids claiming success or delivery when the app cannot establish it.
- Supplied existing Auth/email configuration and team integration documents with Phase 2 local behavior and hosted-setting boundaries.

## The reported “no permission” error

The current registration client has no `profiles` or `contractor_profiles` insert path; it calls `auth.signUp` and relies on the database Auth bootstrap trigger. Thus a `42501` surfaced during the old flow is not reproducible from the current profile-write path. The local Phase 1 trigger was verified, while the remote trigger remains undeployed pending Phase 3 approval. Since the old request and hosted state were not available for reproduction, the exact historic caller and root cause are **not confirmed**. The app now maps `42501` to a general permission message and does not claim that the hosted issue is resolved.

## Verification

- `npm test -- --reporter=dot`: **12 files passed, 39 tests passed, 0 failed**.
- `npm run lint`: passed, zero warnings.
- `npm run build`: passed; Vite transformed 1,690 modules.
- PostgreSQL was not rerun because Phase 2 changed no SQL/migration. The existing Phase 1 PostgreSQL 17.12 clean migration-cycle and security regression evidence is retained in [BACKEND_TEST_RESULTS.md](../audits/BACKEND_TEST_RESULTS.md).

These checks validate local code paths and mocked client behavior. They do not prove confirmation or recovery mail delivery, actual hosted callback exchange, hosted redirect allowlists, SMTP, password policy, or hosted leaked-password protection.

## Remaining blockers / Project Leader approval

1. Phase 3 approval is needed before deploying the local Auth bootstrap/security migrations to the hosted project. Until then hosted users may not receive the locally verified profile-bootstrap behavior.
2. Hosted dashboard review is required for confirmation mode, site URL and redirect allowlist, SMTP sender/provider and DNS authentication, templates, recovery expiry/rate limits, password rules, and leaked-password protection. Do not mark these configured based on local files.
3. To diagnose the historical 42501 conclusively, provide the exact old request path and safe redacted client/server log context, then reproduce after authorized hosted remediation. This phase intentionally did not query or alter Remote.
4. Runtime delivery and real email-link flows require a project-owned mailbox/provider setup and authorized end-to-end test after hosted configuration approval.

See [AUTH_AND_EMAIL_CONFIGURATION.md](../../10-backend/AUTH_AND_EMAIL_CONFIGURATION.md), [TEAM_INTEGRATION_CONTRACTS.md](../../10-backend/TEAM_INTEGRATION_CONTRACTS.md), and [BACKEND_TEST_RESULTS.md](../audits/BACKEND_TEST_RESULTS.md).
