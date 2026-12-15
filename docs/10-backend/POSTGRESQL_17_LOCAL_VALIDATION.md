# PostgreSQL 17.12 local validation

## Phase 1B verified rerun (2026-12-11)

PostgreSQL 17.12 binaries were found in an isolated local binary directory outside the repository; `postgres.exe --version` reported PostgreSQL 17.12 and `postgres.exe`, `initdb.exe`, and `psql.exe` had valid Authenticode signatures.

- Fresh cluster: a dedicated temporary directory outside the repository
- Loopback: `127.0.0.1`
- Port: `55417`
- Test database: `buildmatch_real_test`
- Cluster owner: `postgres`
- PostgreSQL 18 was not used.
- The harness applied all 22 migrations and seed in two clean cycles.
- Both cycles passed with 53/53 database security assertions.

**Date:** 2026-11-27
**Result:** **POSTGRESQL 17.12 LOCAL VALIDATION PASSED**
**Scope:** isolated local Windows runtime and BuildMatch's real-PostgreSQL test harness. Environment setup did not change application or migration files. Later closure work added a forward migration and focused service/test changes; no remote database or Auth/SMTP setting was changed.

## Initial state and safety baseline

- Windows host already had PostgreSQL 18.6 in its standard Windows installation directory.
- Service `postgresql-x64-18` was `Running`, `Automatic`; its executable and data directories remained separate from the temporary PostgreSQL 17.12 cluster.
- TCP port 5432 responded; TCP port 5433 was free.
- No PostgreSQL 17 installation or data directory was present in the inspected locations.
- `winget.exe` could not be run in this environment (`The file cannot be accessed by the system`). The prior EDB installer/HEAD 403 issue was not bypassed.
- The repository's existing harness defaults to `.pgdata_test`, which was not reused. A new test cluster was placed under system temp via `PG_DATA_DIR`.
- Initial Git state included existing auth edits, teammate changes to `ContractorProfilePage.jsx` and `ExecutionDashboard.jsx`, and an untracked ZIP. All were preserved. No branch switch, commit, push, reset, stash, or cleanup was done.

## Official package and integrity verification

Downloaded the official EDB Windows x64 binary archive `postgresql-17.12-2-windows-x64-binaries.zip` from `https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip`. EDB's official binary listing is linked from the PostgreSQL Windows download page; EDB documents this archive as binaries from its PostgreSQL installer release. The official sidecar is `https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256`.

- Official sidecar SHA-256: `520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91`
- Locally computed archive SHA-256: `520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91`
- Archive size: 386,262,342 bytes.
- SHA-256 matched before extraction. Archive was downloaded to system temp, not the repository.
- Archive inspection found `postgres.exe`, `initdb.exe`, `pg_ctl.exe`, `psql.exe`, `pgcrypto.dll`, and `share/extension/pgcrypto.control`.
- Authenticode signatures on `postgres.exe`, `initdb.exe`, `pg_ctl.exe`, and `psql.exe` were `Valid`, signer `EnterpriseDB Corporation`.

Sources: [PostgreSQL Windows downloads](https://www.postgresql.org/download/windows/), [EDB binary archive listing](https://www.enterprisedb.com/download-postgresql-binaries), [official EDB SHA-256 sidecar](https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256).

## Isolated PostgreSQL 17 environment

- Extracted binary root: a temporary directory outside the repository
- Migration/security test data directory: a separate temporary directory outside the repository
- Live local connection-check data directory: a separate temporary directory outside the repository
- PostgreSQL 17 is not installed as a Windows service. A local-only instance is running directly from `postgres.exe`, bound to `127.0.0.1:5433`. Its data is separate from PostgreSQL 18 and from the repository.
- `postgres.exe --version`: PostgreSQL 17.12
- `psql.exe --version`: PostgreSQL 17.12
- `pg_ctl.exe --version`: PostgreSQL 17.12
- `initdb.exe --version`: PostgreSQL 17.12
- Live query output confirmed `version() = PostgreSQL 17.12`, a temporary `data_directory` outside the repository, `listen_addresses = 127.0.0.1`, and `port = 5433`.
- `Test-NetConnection` confirmed both 5433 and PostgreSQL 18's 5432 respond.

The PG17 cluster is disposable and uses local trust authentication, bound only to loopback. Do not place real/project data in it. The `pg_ctl start` path emitted Windows restricted-token error 87 in this sandbox; the existing test harness successfully starts its child server directly, and a separate direct `postgres.exe` instance was independently queried with `psql`. No Windows service or firewall change was made.

## Initial nine-migration validation

Command used:

```powershell
$env:PG_BIN = '<isolated PostgreSQL 17.12 binary directory>\bin'
$env:PG_DATA_DIR = '<fresh temporary test directory>'
$env:PG_PORT = '5433'
npm run test:db
```

The environment setup initially applied all nine then-existing migrations in two clean cycles and reported 33 assertions. Phase 1 later added migration 10 and expanded the suite. That final closure run used the same verified runtime and is the authoritative result below.

1. `20261116000001_initial_schema.sql`
2. `20261116000002_rls_policies.sql`
3. `20261116000003_functions_and_rpc.sql`
4. `20261116000004_storage_buckets.sql`
5. `20261117000001_fix_rpc_authorization.sql`
6. `20261117000002_set_view_security_invoker.sql`
7. `20261117000003_limit_milestone_status_updates.sql`
8. `20261117175421_auth_profile_bootstrap.sql`
9. `20261117181620_harden_business_update_paths.sql`

## Final Phase 1 result (authoritative)

PostgreSQL 17.12 remained live at `127.0.0.1:5433`; the harness verified the isolated data directory before using it. Both clean migration cycles applied all ten migrations and seed in timestamp order, with zero skipped statements:

1. `20261116000001_initial_schema.sql`
2. `20261116000002_rls_policies.sql`
3. `20261116000003_functions_and_rpc.sql`
4. `20261116000004_storage_buckets.sql`
5. `20261117000001_fix_rpc_authorization.sql`
6. `20261117000002_set_view_security_invoker.sql`
7. `20261117000003_limit_milestone_status_updates.sql`
8. `20261117175421_auth_profile_bootstrap.sql`
9. `20261117181620_harden_business_update_paths.sql`
10. `20261127130000_close_security_gaps.sql`

**Final results:** two clean migration cycles passed; **38 database security assertions passed, 0 failed**. Tests include exact write privileges, SECURITY DEFINER paths/grants, no anon application-table access, project/change-request/milestone/progress authorization, workflow RPCs, storage path and privacy checks, and concurrency cases. App suite: 11 files/33 tests passed; lint passed; production build passed. Details: [BACKEND_TEST_RESULTS.md](../archive/audits/BACKEND_TEST_RESULTS.md).

The test harness now checks `current_setting('server_version')` and fails closed unless the connected runtime is exactly 17.12. The current rerun explicitly set `PG_BIN` to the extracted PostgreSQL 17.12 binaries. A PostgreSQL 18 binary was also discoverable on PATH, but neither it nor the PostgreSQL 18 service was used for the migration runs. The latest application and database results are recorded in [BACKEND_TEST_RESULTS.md](../archive/audits/BACKEND_TEST_RESULTS.md).

## PostgreSQL 18 preservation check

After setup and testing, PostgreSQL 18 still reports 18.6; service `postgresql-x64-18` remains `Running` / `Automatic`; its service executable and data paths remain in the standard PostgreSQL 18 installation, separate from the temporary PostgreSQL 17.12 cluster; port 5432 still responds. PostgreSQL 18 was never stopped, reconfigured, or used for the PG17 suite.

## Remote and repository safety

- This environment setup did not connect to Remote. During the later Phase 1 closure, Supabase Remote was queried read-only for migration history and advisors; no remote migrations or settings were applied.
- No `.env` values, keys, or credentials were read or printed.
- The environment setup did not modify project sources or teammate files. Later Phase 1 closure changed one new migration, two service modules, the database harness, and backend documentation; teammate files remained untouched.
- No commit or push was made. The Phase 1 report records final working-tree status and all files changed.

## Remaining limitations

- The PostgreSQL 17 binaries and clusters currently live under Windows system temp and may be removed by OS cleanup. The environment is ready now; for durable repeat use, Project Leader may approve moving the verified binaries to a permanent user-owned installation directory and creating a dedicated service. No elevation or service registration was attempted.
- This validates local migration/security behavior on PostgreSQL 17.12. Remote inspection was read-only and still shows the pre-closure migration state; it does not validate post-deployment behavior, SMTP/Auth delivery, production data, or production readiness.
