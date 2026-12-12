# Auth and email configuration

## Current evidence

The checked-in local `supabase/config.toml` has `enable_confirmations = false`, `site_url = http://localhost:5173`, and only localhost redirects. These are local Supabase CLI settings and do not establish hosted settings. The connected project’s Auth dashboard settings, templates, SMTP host/port/sender, authentication credentials, and delivery logs were not exposed by available read-only tooling. The public settings response is recorded below; it does not establish that email delivery works remotely.

A read-only `GET /auth/v1/settings` against the configured hosted project returned HTTP 200 on 2026-12-12. The public response reported email as the enabled provider, signup enabled, and email auto-confirm disabled. This is evidence only of the settings exposed by that endpoint; it does not verify confirmation-email delivery, redirect allowlists, templates, SMTP, or a real account flow. No signup, login, recovery, or email request was made.

The client config uses `detectSessionInUrl: true`. Registration passes `full_name`, requested self-service role, phone, and city as profile-bootstrap metadata; metadata is never used as an authorization source. The local trigger constrains role to landowner/contractor and creates contractor profiles with pending verification. The last documented remote migration-history check did not include that trigger; hosted migration state was not rechecked for this audit.

Vite builds and the browser client use the same Supabase configuration validator. Hosted URLs must use a single project hostname under `supabase.co` over HTTPS on the default port. Local URLs are limited to HTTP loopback on the Supabase API port `54321`, matching `supabase/config.toml`. Credentials, query strings, fragments, paths, unexpected hosts/ports, placeholders, and secret/service-role keys are rejected without echoing their values. This allowlist does not support custom Supabase domains; support for one requires an explicit policy change.

## Signup states

- `session` present: account created and authenticated; route to the selected role area.
- `session` null: show confirmation-pending instructions. Supabase may intentionally obscure whether an email already exists; never label this as delivered or definitely newly registered.
- Auth error: show mapped safe Arabic error. Network and provider errors must remain distinguishable in logs without exposing database details.
- Local trigger failure: Auth transaction fails, preventing a half-created user/profile. After applying the bootstrap migration, signup performs no second profile insert.
- Email transport/configuration failure: can only be diagnosed from Auth logs/provider dashboard; signup response alone is not delivery evidence.

## Password recovery

The app now calls `resetPasswordForEmail(email, { redirectTo })` with the `/reset-password` route derived from `VITE_APP_URL` or the current origin. The reset route accepts a Supabase recovery session, handles invalid/expired error parameters, validates matching passwords (minimum eight characters), then calls `updateUser({ password })`. Arabic messages cover request completion, invalid/expired links, validation, and successful update. Supabase JS currently detects Auth tokens in the URL; hosted redirect allowlists must include the exact route origin. Recovery email delivery and live token exchange have not been tested.

## Dashboard setup checklist

1. In **Authentication → URL Configuration**, set Site URL to the actual production HTTPS origin.
2. Add exact allowed redirects for the deployed origin plus `http://localhost:5173/reset-password` for development. Add preview origins only if the team uses them; avoid a wildcard.
3. In **Authentication → Providers → Email**, confirm email/password signup is enabled and decide whether confirmation is required. Keep production confirmation enabled unless the Project Leader explicitly chooses otherwise.
4. In **Authentication → SMTP Settings**, enable a verified custom SMTP provider. Configure the provider’s host, port, username, password, and TLS mode; use a sender address verified with that provider and a recognizable sender name such as `BuildMatch`. Keep credentials only in the dashboard/secret manager, never Vite env variables.
5. Configure the **Confirm signup** and **Reset password** templates with branded Egyptian Arabic copy and Supabase’s generated secure link placeholders. Preserve the supplied confirmation/recovery URL/token placeholders exactly; never put raw secrets in template text.
6. Set reasonable token expiry and rate limits; enable leaked-password protection.
7. Send test messages only to a project-controlled test mailbox after authorization. Inspect Auth logs and provider delivery/bounce logs before claiming success.

Suggested subject/body copy:

- Signup subject: `أهلاً بك في BuildMatch — أكّد بريدك الإلكتروني`.
- Signup body: welcome the user, ask them to use the secure confirmation button, and explain that the link expires according to the configured Auth expiry.
- Recovery subject: `إعادة تعيين كلمة مرور BuildMatch`.
- Recovery body: state that the link is single-use/time-limited and to ignore the message if the request was not theirs.

## What cannot be verified locally

The repository cannot prove hosted confirmation mode, SMTP configuration or delivery, actual redirect allowlist, password policy, recovery expiry, or live email template rendering. These remain dashboard checks. No real-user or test email was sent during this audit.

## Phase 2 local authentication behavior

Signup uses only `auth.signUp`; the client never inserts into `profiles` or `contractor_profiles`. The `user` and `session` return values are handled separately. A missing session shows a disclosure-safe confirmation prompt and offers a resend action with a 60-second UI cooldown. A session is routed only after a database-backed profile is loaded, using the profile role rather than submitted metadata. Missing/error profiles fail closed and tell the user not to create a duplicate account. Login uses the same profile check and sanitizes the requested post-login path to same-origin internal paths.

Auth state listeners update React state synchronously and defer the profile query out of `onAuthStateChange` with a timer to avoid calling Supabase under its auth lock. Profile errors are not logged with raw Auth/database objects. Password recovery uses a fixed same-origin `/reset-password` redirect, and the form is available only after the `PASSWORD_RECOVERY` event. Password update requires a current session. The confirmation callback is `/auth/confirmed`; query/hash error values are never echoed to users. No token or password is logged.

The client cooldown is only a usability guard; hosted Auth rate limits remain authoritative. A successful resend/reset API response means the request was accepted, not that an email was delivered. The browser UI cannot establish whether an address exists. The old “no permission” message corresponds to a `42501` response, but the current signup service has no profile insert path that could produce it. Without reproducing the historical request against the unchanged hosted project, the exact former caller/root cause remains unconfirmed. The local profile trigger is present; its hosted deployment status is unverified in this audit.

Current official references: [password auth](https://supabase.com/docs/guides/auth/passwords), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [email templates](https://supabase.com/docs/guides/auth/auth-email-templates), [password security](https://supabase.com/docs/guides/auth/password-security), [resend API](https://supabase.com/docs/reference/javascript/auth-resend), [Auth state callback](https://supabase.com/docs/reference/javascript/auth-onauthstatechange).
