# BuildMatch Testing and Quality

## Purpose

This document records repository-local and source evidence only. It does not convert frontend checks or historical reports into database or production acceptance.

## Contents

- [Validation scope](#validation-scope)
- [Current environment validation](#current-environment-validation)
- [Test categories](#test-categories)
- [Database test source](#database-test-source)
- [Quality limitations](#quality-limitations)

## Validation scope

This document records validation evidence from the current worktree. It does not combine stale historical totals or presentation claims.

## Current environment validation

The following commands were run for this documentation package.

### ESLint

```bash
npm run lint
```

Result: passed with 0 errors and 0 warnings.

### Vitest

```bash
npm test
```

Result:

- Test files: 57 passed
- Tests: 374 passed
- React Router future warnings were emitted in test output but did not cause failures.

### Production build

```bash
npm run build
```

Result: passed. Vite transformed 1741 modules and generated `dist/`.

The build emitted a single bundle-size warning for an application chunk above 500 kB; this is a performance advisory, not a build failure.

### Local PostgreSQL suite

```bash
npm run test:db
```

First attempt:

- PostgreSQL runner initialized an isolated PostgreSQL 18.6 cluster.
- The runner refused to validate because it requires PostgreSQL 17.12.
- A temporary-directory cleanup lock was also observed on the first attempt.

Second attempt:

- Used an isolated port and data directory.
- PostgreSQL 18.6 started successfully.
- The runner stopped with a version refusal: PostgreSQL 17.12 is required.

Status: not completed in this environment. No PostgreSQL pass count is claimed.

## Test categories

The Vitest suite includes:

- Authentication and profile bootstrap behavior.
- Protected route and role guard behavior.
- Route configuration.
- Landowner project and package workflows.
- Contractor profile, discovery, proposals, and BOQ helpers.
- Execution dashboards, milestones, progress, rework, and handover.
- Admin dashboards, verifications, users, reports, and audit logs.
- Service-layer Supabase calls and validation.
- Storage validation.
- Shared UI components and responsive layout.

## Database test source

`supabase/tests/database_test.sql` contains SQL assertions for:

- 15 core tables.
- RLS enabled on core tables.
- Required RPC/security helper functions.
- Invalid role constraint rejection.

This file is SQL source evidence, not proof that the assertions passed in a specific current environment unless executed and recorded.

`supabase/tests/run_real_postgres_tests.js` provides a fuller isolated PostgreSQL migration, RLS, storage, RPC, and concurrency test runner.

## Quality limitations

- No live Supabase test was performed for this documentation package.
- No live Vercel production smoke test was performed.
- No database migration pass count is claimed.
- No browser screenshot acceptance pack is generated.
- No coverage percentage is inferred.
