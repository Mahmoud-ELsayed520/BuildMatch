# BuildMatch local database setup and migration safety

## Current database evidence

The repository contains 34 ordered migration files. Earlier read-only hosted snapshots are historical evidence and must not be interpreted as the current hosted migration ledger. No live hosted Supabase validation was performed during this documentation closure.

The Storage migration declares private buckets named `project-files`, `verification-docs`, and `progress-photos`. The frontend and migration files define the bucket limits and MIME rules, but hosted bucket behavior requires separate live verification.

## Safe local database regression tests

Install PostgreSQL 17 locally and make its binaries available on `PATH`, or set `PG_BIN` in the current PowerShell session:

```powershell
$env:PG_BIN = 'C:\Program Files\PostgreSQL\17\bin'
npm run test:db
```

The test runner uses an isolated local cluster and verifies the running server identity and data directory before destructive setup. Do not configure `PG_PORT` or `PG_DATA_DIR` for a shared or remote database.

The runner requires PostgreSQL 17.12 for migration and security validation. PostgreSQL 18.6 was available in the documentation environment but did not satisfy the runner's compatibility guard. It cannot be used as evidence of PostgreSQL 17.12 compatibility.

Other local checks:

```powershell
npm test
npm run lint
npm run build
```

## Migration ownership and rollback review

The project leader owns all migration, RLS, RPC, privilege, and Storage policy changes. Teammates should use the documented service contracts and request a shared change when the schema is insufficient. Review a new migration and its regression tests before requesting any remote action. Never run a remote `db push`, linked migration command, or Production SQL as part of local setup.

The Auth profile bootstrap migration is repeatable: it replaces its trigger function, recreates its trigger, and backfills only missing profiles for supported self-service roles. If a reviewed rollback is required, the trigger can be dropped and the bootstrap function removed; keep the fixed `search_path` on `handle_updated_at` as defense-in-depth. The milestone and business-write migrations require separately reviewed rollback plans because restoring direct client UPDATE would reopen status/decision write paths.

For exact migration inventory and readiness limitations, see [`docs/09-integration/INTEGRATION-READINESS-REPORT.md`](../09-integration/INTEGRATION-READINESS-REPORT.md).
