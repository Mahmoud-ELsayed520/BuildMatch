# Auth and email — remote verification

**Project:** `enhnyxwdcbodifynlstf` (identity confirmed read-only), PostgreSQL 17.12.0.000. **No hosted Auth or SMTP setting was read/changed through the available tools, and no email was sent.**

**Latest recheck (2026-11-27):** Supabase CLI is absent, `.supabase` has no project link, and no Supabase management integration is available in this execution. Hosted project identity/settings and all Auth/email evidence below remain from the earlier read-only observation and were not refreshed. No real account, email, or login was tested.

## Confirmed remote facts

- Current remote migration history has no `20261117175421_auth_profile_bootstrap.sql`; catalog inspection shows no BuildMatch `auth.users` bootstrap trigger.
- Aggregate-only check: 3 current Auth users have supported signup metadata but no `public.profiles` row. No personal data was retrieved. The pending migration backfill would create these profile rows with only landowner/contractor roles; it does not promote users to admin.
- The current hosted Security Advisor reports leaked-password protection disabled (1 finding).
- Historical signup `42501` remains unconfirmed. The hosted trigger is absent and the old request path was not available for reproduction. No signup was retried; the current local frontend does not write profile rows directly.
- The Supabase MCP tools available here expose project identity, migration history, SQL reads, catalog, and advisors, but not hosted Auth provider/site URL/redirect/SMTP settings or backup metadata. The Supabase CLI is not installed. Those values remain **not verified**, rather than inferred from `supabase/config.toml`.

## Not performed

- No Landowner/Contractor test account creation, confirmation, login, resend, recovery, reset, duplicate signup, expired-link, or logout flow against hosted Auth.
- No Auth settings overwrite, SMTP configuration, real test email, template change, or leaked-password setting change.
- No account cleanup. Dedicated test accounts and any cleanup need explicit scoped approval and a controlled environment.
- No service-role or database credential was retrieved or printed.

## Required before hosted verification

1. Approve the schema rollout and satisfy the verified backup/recovery gate. The profile-bootstrap migration is needed before normal confirmation-enabled signup can reliably produce a profile.
2. Project Leader supplies/approves the production app origin and callback allowlist values. Current app callback paths are `/auth/confirmed` and `/reset-password`; add only the exact HTTPS origins/path patterns that the app will use.
3. Review hosted signup confirmation mode, Site URL, redirects, email templates, expiry/rate limits, password rules, and leaked-password protection in the dashboard.
4. Supply a verified SMTP provider/sender and credentials through the dashboard/secret manager only, with DNS sender authentication ready. No SMTP value is assumed.
5. Authorize dedicated test account creation, controlled mailbox use, real delivery verification, and any later cleanup separately.

Supabase docs note redirect allowlists govern Auth callback destinations, templates need the generated confirmation/recovery placeholders, and leaked-password protection is a hosted Auth feature. See [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates), [Password security](https://supabase.com/docs/guides/auth/password-security), and the [database backup guide](https://supabase.com/docs/guides/platform/backups).

## Result

Hosted signup/confirmation/recovery and SMTP delivery are **not verified**. The historical `42501` is **not conclusively diagnosed or remotely resolved**. The local Phase 2 app flow is covered by the local tests recorded in [FINAL_INTEGRATION_TEST_REPORT.md](../archive/audits/FINAL_INTEGRATION_TEST_REPORT.md).
