/**
 * BuildMatch Real PostgreSQL Migration & Security Integration Test Runner
 *
 * Requirements:
 * 1. Executes all forward SQL migrations + seed on a genuine local PostgreSQL instance without skipping statements.
 * 2. Does NOT contaminate function privileges: verifies native PostgreSQL function grants via has_function_privilege().
 * 3. Tests real concurrent selection using separate PostgreSQL connections and transactions.
 * 4. Tests high-value authorization rules: anonymous denial, multi-tenant storage, KYC privacy, and role protections.
 * 5. Uses a dedicated, isolated test cluster (dynamically detecting PostgreSQL binaries or initializing with initdb).
 * 6. Repeats the full migration cycle twice from clean isolated databases to prove idempotency.
 */

import { spawn, execSync, execFileSync } from 'child_process';
import pkg from 'pg';
const { Client: PostgresClient } = pkg;
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import {
  assertNoExternalDataDirectory,
  assertPortAvailable,
  cleanupOwnedTestCluster,
  createIsolatedDatabase,
  createOwnedServerProcess,
  createOwnedTestCluster,
  createUniqueDatabaseName,
  getTestPort,
  runWithCleanup,
  TestServerSafetyError,
  verifyOwnedServerProcess,
  verifyOwnedTestCluster,
  verifyTestServerIdentity,
} from './postgresTestSafety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');
const migrationsDir = path.resolve(__dirname, '../migrations');
const seedFile = path.resolve(__dirname, '../seed/seed.sql');

// Configuration
const TEST_PORT = getTestPort();
const TEST_DB_USER = 'buildmatch_test_admin';
const TEST_DB_PASSWORD = crypto.randomBytes(32).toString('hex');
const TEST_AUTHENTICATOR_PASSWORD = crypto.randomBytes(32).toString('hex');
let TEST_CLUSTER = null;
let TEST_DATA_DIR = null;
let TEST_SERVER_PROCESS = null;
let DB_NAME = null;

class Client extends PostgresClient {
  constructor(config = {}) {
    const user = config.user === 'authenticator' ? 'authenticator' : TEST_DB_USER;
    super({
      ...config,
      user,
      password: user === 'authenticator' ? TEST_AUTHENTICATOR_PASSWORD : TEST_DB_PASSWORD,
    });
    this.testConnectionRole = user;
  }

  async connect() {
    if (TEST_SERVER_PROCESS) {
      verifyOwnedServerProcess(TEST_SERVER_PROCESS, { requireRunning: true });
    } else if (TEST_CLUSTER) {
      throw new TestServerSafetyError('No owned PostgreSQL process is available for this test connection.');
    }

    const result = await super.connect();
    if (TEST_SERVER_PROCESS) {
      try {
        if (this.testConnectionRole === 'authenticator') {
          const identity = await this.query(`
            SELECT inet_server_addr() = '127.0.0.1'::INET AS is_loopback,
              inet_server_port() AS server_port,
              current_setting('server_version') AS server_version;
          `);
          if (identity.rows[0]?.is_loopback !== true
            || identity.rows[0]?.server_port !== TEST_PORT
            || identity.rows[0]?.server_version !== '17.12') {
            throw new TestServerSafetyError(
              `The authenticator session connected to an unexpected PostgreSQL test server: ${JSON.stringify(identity.rows[0])}`
            );
          }
        } else {
          await verifyTestServerIdentity(this, TEST_CLUSTER.dataDirectory);
        }
        verifyOwnedServerProcess(TEST_SERVER_PROCESS, {
          requireRunning: true,
          requirePostmasterPid: true,
        });
      } catch (error) {
        await super.end().catch(() => {});
        throw error;
      }
    }
    return result;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForProcessSpawn(proc) {
  return new Promise((resolve, reject) => {
    const onSpawn = () => {
      proc.removeListener('error', onError);
      resolve();
    };
    const onError = (error) => {
      proc.removeListener('spawn', onSpawn);
      reject(error);
    };
    proc.once('spawn', onSpawn);
    proc.once('error', onError);
  });
}

async function waitForLockBlocker(monitorClient, blockedPid, blockerPid, isSettled, label) {
  const deadline = Date.now() + 10000;

  while (Date.now() < deadline) {
    const { rows } = await monitorClient.query(`
      SELECT wait_event_type, pg_blocking_pids(pid) AS blockers
      FROM pg_stat_activity
      WHERE pid = $1;
    `, [blockedPid]);
    const activity = rows[0];
    if (activity?.wait_event_type === 'Lock' && activity.blockers.includes(blockerPid)) {
      return;
    }
    if (isSettled()) {
      throw new Error(`${label}: operation completed before the expected lock wait was observed`);
    }
    await sleep(20);
  }

  throw new Error(`${label}: timed out waiting for the expected database lock`);
}

// 1. Dynamic PostgreSQL Binary Detection
function detectPostgresBin() {
  if (process.env.PG_BIN && fs.existsSync(path.join(process.env.PG_BIN, 'postgres.exe'))) {
    return process.env.PG_BIN;
  }
  if (process.env.PG_BIN && fs.existsSync(path.join(process.env.PG_BIN, 'postgres'))) {
    return process.env.PG_BIN;
  }

  // Windows PATH check
  try {
    const stdout = execSync('where.exe postgres.exe', { stdio: 'pipe' }).toString().trim();
    if (stdout) {
      return path.dirname(stdout.split('\n')[0].trim());
    }
  } catch (err) {
    // Ignore not found error and continue searching
    void err;
  }

  // Unix PATH check
  try {
    const stdout = execSync('which postgres', { stdio: 'pipe' }).toString().trim();
    if (stdout) {
      return path.dirname(stdout);
    }
  } catch (err) {
    // Ignore not found error and continue searching
    void err;
  }

  // Common Windows installation paths
  const standardRoots = [
    'C:\\Program Files\\PostgreSQL',
    'C:\\Program Files (x86)\\PostgreSQL'
  ];
  for (const root of standardRoots) {
    if (fs.existsSync(root)) {
      const versions = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const v of versions) {
        const bin = path.join(root, v, 'bin');
        if (fs.existsSync(path.join(bin, 'postgres.exe'))) {
          return bin;
        }
      }
    }
  }

  throw new Error(
    'PostgreSQL 17.12 binaries could not be detected automatically.\n' +
    'Please install PostgreSQL 17.12 or set PG_BIN to its local bin directory.\n' +
    'Example: $env:PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin"'
  );
}

// 2. Initialize only the empty data directory created inside this run's owned root.
function ensureTestClusterInitialized(pgBin, cluster) {
  verifyOwnedTestCluster(cluster);
  const versionFile = path.join(cluster.dataDirectory, 'PG_VERSION');
  if (fs.existsSync(versionFile) || fs.readdirSync(cluster.dataDirectory).length !== 0) {
    throw new TestServerSafetyError('The newly created test data directory is not empty; refusing to reuse it.');
  }

  console.log(`[PostgreSQL Runner] Initializing owned test cluster in ${cluster.dataDirectory}...`);

  const initdbName = process.platform === 'win32' ? 'initdb.exe' : 'initdb';
  const initdbPath = path.join(pgBin, initdbName);
  const passwordFile = path.join(cluster.rootDirectory, '.initdb-password');

  try {
    fs.writeFileSync(passwordFile, `${TEST_DB_PASSWORD}\n`, { flag: 'wx', mode: 0o600 });
    execFileSync(initdbPath, [
      '-D', cluster.dataDirectory,
      '-U', TEST_DB_USER,
      '-A', 'scram-sha-256',
      '--pwfile', passwordFile,
      '-E', 'UTF8',
    ], { stdio: 'pipe' });
  } finally {
    if (fs.existsSync(passwordFile)) fs.unlinkSync(passwordFile);
  }

  // Configure safe local-only network settings
  const confPath = path.join(cluster.dataDirectory, 'postgresql.conf');
  fs.appendFileSync(confPath, `\nport = ${TEST_PORT}\nlisten_addresses = '127.0.0.1'\n`);
  verifyOwnedTestCluster(cluster);
  console.log('[PostgreSQL Runner] Owned test cluster successfully initialized.');
}

// 3. Start only this run's server after confirming the requested loopback port is free.
async function ensureServerRunning(pgBin, cluster, onProcessStarted) {
  await assertPortAvailable(TEST_PORT);

  const postgresName = process.platform === 'win32' ? 'postgres.exe' : 'postgres';
  const postgresPath = path.join(pgBin, postgresName);
  const pgCtlName = process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl';
  const pgCtlPath = path.join(pgBin, pgCtlName);
  console.log(`[PostgreSQL Runner] Starting owned PostgreSQL instance on port ${TEST_PORT}...`);
  const proc = spawn(postgresPath, [
    '-D', cluster.dataDirectory,
    '-p', String(TEST_PORT)
  ], { stdio: 'pipe' });

  let startupStderr = '';
  proc.stderr.on('data', (d) => {
    const msg = d.toString();
    startupStderr = `${startupStderr}${msg}`.slice(-8000);
  });

  try {
    await waitForProcessSpawn(proc);
    const server = createOwnedServerProcess(proc, cluster, {
      postgresPath,
      pgCtlPath,
      port: TEST_PORT,
    });
    onProcessStarted(server);

    for (let i = 0; i < 35; i++) {
      await sleep(400);
      if (proc.exitCode !== null || proc.signalCode !== null) {
        throw new Error(`PostgreSQL test process exited during startup (code ${proc.exitCode}, signal ${proc.signalCode}).`);
      }

      const client = new Client({
        host: '127.0.0.1',
        port: TEST_PORT,
        user: 'postgres',
        database: 'postgres'
      });
      try {
        await client.connect();
        const res = await client.query('SELECT version();');
        verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
        console.log(`[PostgreSQL Runner] ${res.rows[0].version}`);
        await client.end();
        return server;
      } catch (err) {
        await client.end().catch(() => {});
        if (err instanceof TestServerSafetyError) throw err;
        // Retry connection errors until PostgreSQL finishes starting.
      }
    }

    throw new Error(`Timeout waiting for PostgreSQL to start on port ${TEST_PORT}.`);
  } catch (error) {
    const diagnostic = startupStderr.trim();
    if (diagnostic) {
      throw new Error(`${error.message}\nPostgreSQL startup output:\n${diagnostic}`);
    }
    throw error;
  }
}

// 4. Create fresh test database
async function createFreshDatabase() {
  const rootClient = new Client({
    host: '127.0.0.1',
    port: TEST_PORT,
    user: 'postgres',
    database: 'postgres'
  });
  await rootClient.connect();

  try {
    await createIsolatedDatabase(rootClient, TEST_SERVER_PROCESS, DB_NAME);
  } finally {
    await rootClient.end();
  }
}

// 5. Setup Supabase PostgREST emulation shim (ROLES & SCHEMAS ONLY - NO FUNCTION EXECUTE PRIVILEGE CONTAMINATION)
async function setupSupabaseShim(client) {
  console.log('  -> Setting up Supabase system roles, auth schema, and storage tables...');
  await client.query(`
    -- Create standard Supabase roles
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
        CREATE ROLE authenticator LOGIN NOINHERIT;
      END IF;
    END
    $$;
    ALTER ROLE authenticator WITH PASSWORD '${TEST_AUTHENTICATOR_PASSWORD}';
    GRANT anon, authenticated, service_role TO authenticator;

    -- Create auth schema and auth.users
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT,
      raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Emulate auth.uid() and auth.role() session accessors
    CREATE OR REPLACE FUNCTION auth.uid()
    RETURNS UUID
    LANGUAGE sql STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE OR REPLACE FUNCTION auth.role()
    RETURNS TEXT
    LANGUAGE sql STABLE
    AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
    $$;

    -- Create storage schema and tables
    CREATE SCHEMA IF NOT EXISTS storage;
    CREATE TABLE IF NOT EXISTS storage.buckets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      public BOOLEAN DEFAULT false,
      file_size_limit BIGINT,
      allowed_mime_types TEXT[],
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS storage.objects (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id TEXT REFERENCES storage.buckets(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      owner UUID,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      last_accessed_at TIMESTAMPTZ DEFAULT NOW(),
      metadata JSONB DEFAULT '{}'::jsonb
    );

    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

    CREATE OR REPLACE FUNCTION storage.foldername(name text)
    RETURNS text[]
    LANGUAGE plpgsql IMMUTABLE
    AS $$
    BEGIN
      RETURN string_to_array(name, '/');
    END;
    $$;

    -- Schema usage grants
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    GRANT SELECT ON auth.users TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
  `);
}

// 6. Grant only table and sequence privileges (NEVER GRANT ROUTINES - let migrations manage function grants!)
async function grantPostgrestTablePrivileges(client) {
  console.log('  -> Granting table and sequence privileges to PostgREST roles (ROUTINES EXCLUDED)...');
  await client.query(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
  `);
}

// 7. Migration runners
async function runMigrationFile(client, filename) {
  const filePath = path.join(migrationsDir, filename);
  const sql = fs.readFileSync(filePath, 'utf-8');
  console.log(`  -> Executing migration: ${filename}...`);
  const start = Date.now();
  await client.query(sql);
  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`     ✓ Applied ${filename} cleanly in ${elapsed}s`);
}

async function runSeedFile(client) {
  if (!fs.existsSync(seedFile)) return;
  const sql = fs.readFileSync(seedFile, 'utf-8');
  console.log(`  -> Executing development seed data: seed.sql...`);
  const start = Date.now();
  await client.query(sql);
  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`     ✓ Applied seed.sql cleanly in ${elapsed}s`);
}

async function executeMigrationCycle(cycleNumber) {
  console.log(`\n======================================================================`);
  console.log(`[MIGRATION RUN #${cycleNumber}] Executing Clean Migration Sequence on Real PostgreSQL`);
  console.log(`======================================================================`);

  const migrationFilesOnDisk = fs.readdirSync(migrationsDir)
    .filter((filename) => /^\d{14}_.*\.sql$/.test(filename))
    .sort();
  if (migrationFilesOnDisk.length !== 38) {
    throw new Error(
      `Expected 38 chronological migration files, found ${migrationFilesOnDisk.length}.`,
    );
  }
  if (!migrationFilesOnDisk.includes('20261212100000_harden_public_contractor_directory.sql')) {
    throw new Error('Required contractor-directory security migration is missing.');
  }
  if (!migrationFilesOnDisk.includes('20261212180000_fix_published_package_discovery.sql')) {
    throw new Error('Required published-package discovery migration is missing.');
  }
  if (!migrationFilesOnDisk.includes('20261216180000_restore_safe_contractor_profile_rpcs.sql')) {
    throw new Error('Required contractor profile RPC migration is missing.');
  }
  if (!migrationFilesOnDisk.includes('20261216190000_limit_contractor_self_profile_fields.sql')) {
    throw new Error('Required contractor self-profile privacy migration is missing.');
  }
  if (!migrationFilesOnDisk.includes('20261216200000_secure_contractor_directory_view.sql')) {
    throw new Error('Required invoker-secured contractor directory migration is missing.');
  }
  if (!migrationFilesOnDisk.includes('20261216210000_restrict_private_contractor_profile_helper.sql')) {
    throw new Error('Required private contractor helper privilege migration is missing.');
  }
  console.log(`[MIGRATION RUN #${cycleNumber}] Migration inventory: ${migrationFilesOnDisk.length} SQL files`);

  await createFreshDatabase();

  const client = new Client({
    host: '127.0.0.1',
    port: TEST_PORT,
    user: 'postgres',
    database: DB_NAME
  });
  await client.connect();

  try {
    await setupSupabaseShim(client);
    // Existing Auth identities without app profiles exercise migration backfill.
    await client.query(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('00000000-0000-0000-0000-000000000060', 'legacy-contractor@buildmatch.local', '{"role":"contractor","full_name":"Legacy Contractor","city":"Giza"}'),
        ('00000000-0000-0000-0000-000000000061', 'legacy-admin@buildmatch.local', '{"role":"admin","full_name":"Legacy Admin"}');
    `);
    await runMigrationFile(client, '20261116000001_initial_schema.sql');
    await runMigrationFile(client, '20261116000002_rls_policies.sql');
    await runMigrationFile(client, '20261116000003_functions_and_rpc.sql');
    await runMigrationFile(client, '20261116000004_storage_buckets.sql');
    await runMigrationFile(client, '20261117000001_fix_rpc_authorization.sql');
    await runMigrationFile(client, '20261117000002_set_view_security_invoker.sql');
    await grantPostgrestTablePrivileges(client);
    // Simulate legacy independent column ACLs to verify migration 07 revokes them too.
    await client.query('GRANT UPDATE (status, title) ON public.milestones TO anon, authenticated;');
    await runMigrationFile(client, '20261117000003_limit_milestone_status_updates.sql');
    await runMigrationFile(client, '20261117175421_auth_profile_bootstrap.sql');
    await runMigrationFile(client, '20261117181620_harden_business_update_paths.sql');
    await runMigrationFile(client, '20261127130000_close_security_gaps.sql');
    await runMigrationFile(client, '20261211000000_require_package_before_project_publish.sql');
    await runMigrationFile(client, '20261211010000_submit_proposal_with_boq.sql');
    await runMigrationFile(client, '20261211020000_enforce_rpc_only_proposal_submission.sql');
    await runMigrationFile(client, '20261211030000_harden_business_rpc_search_paths.sql');
    await runMigrationFile(client, '20261211040000_enforce_project_update_contract.sql');
    await runMigrationFile(client, '20261211050000_enforce_verification_document_ownership.sql');
    await runMigrationFile(client, '20261211060000_harden_execution_and_storage_paths.sql');
    await runMigrationFile(client, '20261211070000_harden_admin_verification_rpc.sql');
    await runMigrationFile(client, '20261211080000_harden_package_and_proposal_lifecycle.sql');
    await runMigrationFile(client, '20261211090000_complete_execution_lifecycle.sql');
    await runMigrationFile(client, '20261211090100_remediate_phase4_security_findings.sql');
    await runMigrationFile(client, '20261211090200_lock_and_harden_change_request_decisions.sql');
    await runMigrationFile(client, '20261211090300_phase41_admin_audit_and_storage_hardening.sql');
    await runMigrationFile(client, '20261212010000_add_project_cancellation_rpc.sql');
    await runMigrationFile(client, '20261212020000_harden_project_cancellation_concurrency.sql');
    await runMigrationFile(client, '20261212030000_harden_project_completion_lock_order.sql');
    await runMigrationFile(client, '20261212040000_preserve_handover_notifications.sql');
    await runMigrationFile(client, '20261212050000_block_completed_change_request_approval.sql');
    await runMigrationFile(client, '20261212060000_secure_directory_and_report_validation.sql');
    await runMigrationFile(client, '20261212070000_resolve_admin_reports_rpc.sql');
    await runMigrationFile(client, '20261212080000_admin_user_directory_rpc.sql');
    await runMigrationFile(client, '20261212090000_admin_dashboard_metrics_and_report_duplicates.sql');
    await runMigrationFile(client, '20261212100000_harden_public_contractor_directory.sql');
    await runMigrationFile(client, '20261212180000_fix_published_package_discovery.sql');
    await runMigrationFile(client, '20261216180000_restore_safe_contractor_profile_rpcs.sql');
    await runMigrationFile(client, '20261216190000_limit_contractor_self_profile_fields.sql');
    await runMigrationFile(client, '20261216200000_secure_contractor_directory_view.sql');
    await runMigrationFile(client, '20261216210000_restrict_private_contractor_profile_helper.sql');
    await runSeedFile(client);
    console.log(`\n✓ [MIGRATION RUN #${cycleNumber} SUCCESS]: All ${migrationFilesOnDisk.length} forward migrations and seed applied with ZERO skipped statements!`);
  } finally {
    await client.end();
  }
}

// 8. Comprehensive Database Security & Authorization Tests
async function runRealSecurityTests() {
  console.log(`\n======================================================================`);
  console.log(`[DATABASE SECURITY & AUTHORIZATION TESTS] Runtime RLS, Concurrency & Privilege Checks`);
  console.log(`======================================================================`);

  const client = new Client({
    host: '127.0.0.1',
    port: TEST_PORT,
    user: 'postgres',
    database: DB_NAME
  });
  await client.connect();

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL: ${name}`);
      console.error(`        Error: ${err.message}`);
      failed++;
    }
  }

  async function asUser(uid, role, queryFn, targetClient = client) {
    await targetClient.query('BEGIN;');
    try {
      await targetClient.query(`SET LOCAL ROLE ${role};`);
      if (uid) {
        await targetClient.query(`SET LOCAL "request.jwt.claim.sub" = '${uid}';`);
      }
      await targetClient.query(`SET LOCAL "request.jwt.claim.role" = '${role}';`);
      const res = await queryFn();
      await targetClient.query('COMMIT;');
      return res;
    } catch (e) {
      await targetClient.query('ROLLBACK;');
      throw e;
    }
  }

  async function beginAsUserTransaction(targetClient, uid, role = 'authenticated') {
    await targetClient.query('BEGIN;');
    await targetClient.query(`SET LOCAL ROLE ${role};`);
    if (uid) {
      await targetClient.query(`SET LOCAL "request.jwt.claim.sub" = '${uid}';`);
    }
    await targetClient.query(`SET LOCAL "request.jwt.claim.role" = '${role}';`);
  }

  const ADMIN_ID = '00000000-0000-0000-0000-000000000001';
  const LANDOWNER_ID = '00000000-0000-0000-0000-000000000002';
  const CONTRACTOR1_APPROVED = '00000000-0000-0000-0000-000000000003';
  const CONTRACTOR2_PENDING = '00000000-0000-0000-0000-000000000004';
  const CONTRACTOR3_APPROVED = '00000000-0000-0000-0000-000000000005';
  const CONTRACTOR4_REJECTED = '00000000-0000-0000-0000-000000000006';
  const CONTRACTOR5_NO_PROFILE = '00000000-0000-0000-0000-000000000007';
  const STRANGER_ID = '00000000-0000-0000-0000-000000000099';

  const PROJECT_ID = '11111111-1111-1111-1111-111111111111';
  const PKG1_ID = '22222222-2222-2222-2222-222222222221';
  const PROP1_APPROVED = '33333333-3333-3333-3333-333333333331';
  const MILESTONE_POLICY_PACKAGE_ID = '22222222-2222-2222-2222-222222222298';
  const MILESTONE_PENDING_ID = '44444444-4444-4444-4444-444444444498';
  const MILESTONE_REVIEW_ID = '44444444-4444-4444-4444-444444444497';
  const MILESTONE_CONCURRENCY_ID = '44444444-4444-4444-4444-444444444496';
  const MILESTONE_ADMIN_ID = '44444444-4444-4444-4444-444444444495';
  const OTHER_PROJECT_ID = '11111111-1111-1111-1111-111111111199';
  const OTHER_PACKAGE_ID = '22222222-2222-2222-2222-222222222297';
  const OTHER_MILESTONE_ID = '44444444-4444-4444-4444-444444444494';

  async function seedMilestone(id, sequence, status, assignedContractorId = CONTRACTOR1_APPROVED) {
    const assignedContractorSql = assignedContractorId ? `'${assignedContractorId}'` : 'NULL';
    await client.query(`
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id)
      VALUES ('${MILESTONE_POLICY_PACKAGE_ID}', '${PROJECT_ID}', 'Milestone security test', 'masonry', 'Test package', 'Test scope', 'in_progress', ${assignedContractorSql})
      ON CONFLICT (id) DO UPDATE SET assigned_contractor_id = EXCLUDED.assigned_contractor_id, status = 'in_progress';
      INSERT INTO public.milestones (id, package_id, title, description, sequence_order, status, submitted_at, approved_at, rework_notes)
      VALUES ('${id}', '${MILESTONE_POLICY_PACKAGE_ID}', 'Security test milestone', 'Fixture', ${sequence}, '${status}', NULL, NULL, NULL)
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, submitted_at = NULL, approved_at = NULL, rework_notes = NULL;
    `);
  }

  // Seed contractor 3 for multi-bidder scenarios
  await client.query(`
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${CONTRACTOR3_APPROVED}', 'contractor3@buildmatch.local', '{"role":"contractor","full_name":"Contractor Three"}') ON CONFLICT DO NOTHING;
    INSERT INTO public.profiles (id, role, full_name, phone, city)
    VALUES ('${CONTRACTOR3_APPROVED}', 'contractor', 'م. حسام الدين (شركة التعمير)', '+201000000005', 'Cairo')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.contractor_profiles (id, business_name, bio, specializations, years_of_experience, verification_status)
    VALUES ('${CONTRACTOR3_APPROVED}', 'شركة التعمير الهندسية', 'مقاولات عامة', ARRAY['concrete_skeleton'], 10, 'approved')
    ON CONFLICT (id) DO UPDATE SET verification_status = 'approved';
  `);
  await client.query(`
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${CONTRACTOR4_REJECTED}', 'contractor4@buildmatch.local', '{"role":"contractor","full_name":"Contractor Four"}'),
      ('${CONTRACTOR5_NO_PROFILE}', 'contractor5@buildmatch.local', '{"role":"landowner","full_name":"Contractor Five"}')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.profiles (id, role, full_name, phone, city) VALUES
      ('${CONTRACTOR4_REJECTED}', 'contractor', 'Contractor Four', '+201000000006', 'Cairo'),
      ('${CONTRACTOR5_NO_PROFILE}', 'landowner', 'Contractor Five', '+201000000007', 'Cairo')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.contractor_profiles (
      id, business_name, bio, specializations, years_of_experience,
      verification_status, verification_notes
    ) VALUES (
      '${CONTRACTOR4_REJECTED}', 'Rejected Contractor', 'Security fixture',
      ARRAY['masonry'], 5, 'rejected', 'Rejected fixture reason'
    )
    ON CONFLICT (id) DO UPDATE SET
      verification_status = 'rejected',
      verification_notes = 'Rejected fixture reason';
    UPDATE public.profiles
    SET role = 'contractor'
    WHERE id = '${CONTRACTOR5_NO_PROFILE}';
    DELETE FROM public.contractor_profiles
    WHERE id = '${CONTRACTOR5_NO_PROFILE}';
  `);

  await test('Auth Profiles: Signup trigger creates supported profiles without granting admin self-registration', async () => {
    const contractor = await client.query(`
      SELECT p.role, p.full_name, p.city, cp.business_name, cp.verification_status
      FROM public.profiles p JOIN public.contractor_profiles cp ON cp.id = p.id
      WHERE p.id = '00000000-0000-0000-0000-000000000060';
    `);
    const legacyAdmin = await client.query(`SELECT id FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000061';`);
    if (contractor.rows.length !== 1 || contractor.rows[0].role !== 'contractor'
      || contractor.rows[0].full_name !== 'Legacy Contractor' || contractor.rows[0].city !== 'Giza'
      || contractor.rows[0].business_name !== 'Legacy Contractor' || contractor.rows[0].verification_status !== 'pending') {
      throw new Error('Legacy contractor profile was not safely backfilled with pending verification');
    }
    if (legacyAdmin.rows.length !== 0) throw new Error('Legacy admin metadata must not create a self-assigned profile');

    await client.query(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('00000000-0000-0000-0000-000000000050', 'new-contractor@buildmatch.local', '{"role":"contractor","full_name":"New Contractor","city":"Cairo"}'),
        ('00000000-0000-0000-0000-000000000051', 'attempted-admin@buildmatch.local', '{"role":"admin","full_name":"Attempted Admin"}');
    `);
    const newContractor = await client.query(`
      SELECT p.role, cp.verification_status FROM public.profiles p
      JOIN public.contractor_profiles cp ON cp.id = p.id
      WHERE p.id = '00000000-0000-0000-0000-000000000050';
    `);
    const attemptedAdmin = await client.query(`SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000051';`);
    if (newContractor.rows.length !== 1 || newContractor.rows[0].role !== 'contractor'
      || newContractor.rows[0].verification_status !== 'pending') {
      throw new Error('Auth signup trigger did not create a pending contractor profile');
    }
    if (attemptedAdmin.rows.length !== 1 || attemptedAdmin.rows[0].role !== 'landowner') {
      throw new Error('User-controlled Auth metadata assigned an administrative profile');
    }
  });

  await test('Auth Trigger Security: Bootstrap function is not directly executable by API roles and timestamp path is fixed', async () => {
    const fn = 'public.handle_new_auth_user()';
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const { rows } = await client.query(`SELECT has_function_privilege('${role}', '${fn}', 'EXECUTE') AS can_exec;`);
      if (rows[0].can_exec) throw new Error(`Auth trigger function is directly executable by ${role}`);
    }
    const { rows } = await client.query(`
      SELECT p.proconfig FROM pg_proc p
      WHERE p.oid = 'public.handle_updated_at()'::regprocedure;
    `);
    if (!rows[0].proconfig?.some((setting) => setting.startsWith('search_path='))) {
      throw new Error('handle_updated_at must have a fixed search_path');
    }
  });

  // ----------------------------------------------------------------------------
  // GROUP 1: FUNCTION PRIVILEGE CHECKS (Verifying migrations without test contamination)
  // ----------------------------------------------------------------------------
  await test('Function Grants: Sensitive RPCs are revoked from anon and granted to authenticated', async () => {
    const sensitiveFunctions = [
      'public.select_contractor_for_package(uuid, uuid)',
      'public.admin_verify_contractor(uuid, text, text)',
      'public.request_package_handover(uuid)',
      'public.approve_package_completion(uuid)',
      'public.decide_change_request(uuid, text, text)',
      'public.publish_project_package(uuid)',
      'public.publish_project(uuid)',
      'public.withdraw_proposal(uuid)',
      'public.submit_proposal_with_boq(uuid, jsonb, jsonb)',
      'public.cancel_project(uuid)',
      'public.resolve_admin_report(uuid, text, text)',
      'public.admin_list_users(text, text, text, integer, integer)',
      'public.admin_get_user_by_id(uuid)',
      'public.admin_get_dashboard_metrics()',
      'public.update_my_contractor_profile(text, text, integer, text[])'
    ];

    for (const fn of sensitiveFunctions) {
      const anonRes = await client.query(`SELECT has_function_privilege('anon', '${fn}', 'EXECUTE') as can_exec;`);
      if (anonRes.rows[0].can_exec !== false) {
        throw new Error(`SECURITY LEAK: Function ${fn} is executable by anon role!`);
      }

      const authRes = await client.query(`SELECT has_function_privilege('authenticated', '${fn}', 'EXECUTE') as can_exec;`);
      if (authRes.rows[0].can_exec !== true) {
        throw new Error(`CONFIGURATION ERROR: Function ${fn} should be executable by authenticated role!`);
      }
      const serviceRes = await client.query(`SELECT has_function_privilege('service_role', '${fn}', 'EXECUTE') AS can_exec;`);
      if (serviceRes.rows[0].can_exec) throw new Error(`User workflow RPC ${fn} should not be directly executable by service_role`);
    }

    const privateProfileFunctions = [
      'public.get_my_contractor_profile()',
      'public.update_my_contractor_profile(text, text, integer, text[])',
      'public.admin_get_pending_verifications()',
      'public.admin_get_user_by_id(uuid)',
      'public.admin_list_users(text, text, text, integer, integer)',
      'public.admin_get_dashboard_metrics()',
    ];
    for (const fn of privateProfileFunctions) {
      const anonRes = await client.query(`SELECT has_function_privilege('anon', '${fn}', 'EXECUTE') AS can_exec;`);
      const authRes = await client.query(`SELECT has_function_privilege('authenticated', '${fn}', 'EXECUTE') AS can_exec;`);
      const serviceRes = await client.query(`SELECT has_function_privilege('service_role', '${fn}', 'EXECUTE') AS can_exec;`);
      if (anonRes.rows[0].can_exec || serviceRes.rows[0].can_exec || !authRes.rows[0].can_exec) {
        throw new Error(`Private profile RPC ${fn} must be authenticated-only`);
      }
    }

    const securedFunctions = await client.query(`
      SELECT namespace.nspname, procedure.proname, procedure.prosecdef, procedure.proconfig
      FROM pg_catalog.pg_proc AS procedure
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
      WHERE (namespace.nspname, procedure.proname) IN (
        ('public', 'admin_get_dashboard_metrics'),
        ('private', 'prevent_duplicate_active_report')
      );
    `);
    if (securedFunctions.rows.length !== 2
        || securedFunctions.rows.some((fn) => !fn.prosecdef || !fn.proconfig?.includes('search_path=pg_catalog'))) {
      throw new Error('Dashboard metrics and duplicate-report functions must be SECURITY DEFINER with a fixed search_path');
    }
    const triggerFunctionGrant = await client.query(`
      SELECT has_function_privilege(
        'authenticated',
        'private.prevent_duplicate_active_report()',
        'EXECUTE'
      ) AS can_execute;
    `);
    if (triggerFunctionGrant.rows[0].can_execute) {
      throw new Error('Authenticated clients can directly execute the private report trigger function');
    }

    // Public lookup function MUST be executable by anon and authenticated
    const pubResAnon = await client.query(`SELECT has_function_privilege('anon', 'public.get_public_contractor_profile(uuid)', 'EXECUTE') as can_exec;`);
    const pubResAuth = await client.query(`SELECT has_function_privilege('authenticated', 'public.get_public_contractor_profile(uuid)', 'EXECUTE') as can_exec;`);
    const pubResService = await client.query(`SELECT has_function_privilege('service_role', 'public.get_public_contractor_profile(uuid)', 'EXECUTE') as can_exec;`);
    const pubResPublic = await client.query(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS procedure
        CROSS JOIN LATERAL pg_catalog.aclexplode(
          COALESCE(procedure.proacl, pg_catalog.acldefault('f', procedure.proowner))
        ) AS privilege
        WHERE procedure.oid = 'public.get_public_contractor_profile(uuid)'::regprocedure
          AND privilege.grantee = 0
          AND privilege.privilege_type = 'EXECUTE'
      ) AS can_exec;
    `);
    if (pubResAnon.rows[0].can_exec !== true
      || pubResAuth.rows[0].can_exec !== true
      || pubResService.rows[0].can_exec !== false
      || pubResPublic.rows[0].can_exec) {
      throw new Error('Public contractor profile function must be executable by anon and authenticated');
    }
  });

  await test('Contractor profile RPC chain: private helper is owner-only and wrapper executes under authenticated', async () => {
    const { rows: functionRows } = await client.query(`
      SELECT namespace.nspname || '.' || procedure.proname AS function_name,
        procedure.prosecdef,
        procedure.proconfig,
        procedure.proacl::text AS proacl,
        pg_catalog.pg_get_userbyid(procedure.proowner) AS owner,
        pg_catalog.has_function_privilege('anon', procedure.oid, 'EXECUTE') AS anon_execute,
        pg_catalog.has_function_privilege('authenticated', procedure.oid, 'EXECUTE') AS authenticated_execute,
        pg_catalog.has_function_privilege('service_role', procedure.oid, 'EXECUTE') AS service_execute,
        pg_catalog.has_function_privilege(pg_catalog.pg_get_userbyid(procedure.proowner), procedure.oid, 'EXECUTE') AS owner_execute,
        EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(
            COALESCE(procedure.proacl, pg_catalog.acldefault('f', procedure.proowner))
          ) AS privilege
          WHERE privilege.grantee = 0 AND privilege.privilege_type = 'EXECUTE'
        ) AS public_acl_execute
      FROM pg_catalog.pg_proc AS procedure
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
      WHERE procedure.oid IN (
        'public.get_public_contractor_profile(uuid)'::regprocedure,
        'private.get_public_contractor_profile(uuid)'::regprocedure
      );
    `);
    const publicFunction = functionRows.find((row) => row.function_name === 'public.get_public_contractor_profile');
    const privateFunction = functionRows.find((row) => row.function_name === 'private.get_public_contractor_profile');
    if (!publicFunction || !privateFunction) {
      throw new Error(`Missing contractor profile functions: ${JSON.stringify(functionRows)}`);
    }

    const apiRoles = ['anon', 'authenticated', 'service_role'];
    if (!publicFunction.prosecdef
      || !publicFunction.proconfig?.includes('search_path=pg_catalog')
      || publicFunction.owner !== privateFunction.owner
      || apiRoles.includes(publicFunction.owner)
      || publicFunction.public_acl_execute
      || !publicFunction.anon_execute
      || !publicFunction.authenticated_execute
      || publicFunction.service_execute
      || !publicFunction.owner_execute) {
      throw new Error(`Unexpected public contractor wrapper privileges: ${JSON.stringify(publicFunction)}`);
    }
    if (!privateFunction.prosecdef
      || !privateFunction.proconfig?.includes('search_path=pg_catalog')
      || privateFunction.public_acl_execute
      || privateFunction.anon_execute
      || privateFunction.authenticated_execute
      || privateFunction.service_execute
      || !privateFunction.owner_execute) {
      throw new Error(`Unexpected private contractor helper privileges: ${JSON.stringify(privateFunction)}`);
    }

    const { rows: schemaRows } = await client.query(`
      SELECT pg_catalog.has_schema_privilege('authenticated', 'private', 'USAGE') AS authenticated_usage,
        pg_catalog.has_schema_privilege('anon', 'private', 'USAGE') AS anon_usage,
        pg_catalog.has_schema_privilege($1::name, 'private', 'USAGE') AS owner_usage,
        pg_catalog.has_function_privilege($1::name, 'private.get_public_contractor_profile(uuid)', 'EXECUTE') AS owner_execute
      FROM pg_catalog.pg_roles
      WHERE rolname = $1;
    `, [privateFunction.owner]);
    if (schemaRows.length !== 1
      || !schemaRows[0].authenticated_usage
      || !schemaRows[0].anon_usage
      || !schemaRows[0].owner_usage
      || !schemaRows[0].owner_execute) {
      throw new Error(`Unexpected private schema/helper access: ${JSON.stringify(schemaRows[0])}`);
    }

    const requiredDirectoryColumns = [
      'id',
      'business_name',
      'bio',
      'specializations',
      'years_of_experience',
      'portfolio_items',
      'verification_status',
    ];
    for (const column of requiredDirectoryColumns) {
      const { rows } = await client.query(
        `SELECT pg_catalog.has_column_privilege('authenticated', 'public.contractor_profiles', '${column}', 'SELECT') AS allowed;`
      );
      if (!rows[0].allowed) {
        throw new Error(`authenticated lacks required directory column privilege: contractor_profiles.${column}`);
      }
    }
    const { rows: tableGrantRows } = await client.query(`
      SELECT pg_catalog.has_table_privilege('authenticated', 'public.contractor_profiles', 'SELECT') AS table_select;
    `);
    if (tableGrantRows[0].table_select) {
      throw new Error('Authenticated has an unnecessary table-wide SELECT grant on contractor_profiles');
    }

    console.log(`[Contractor profile RPC catalog] ${JSON.stringify(functionRows)}`);
    console.log(`[Contractor profile schema privileges] ${JSON.stringify(schemaRows[0])}`);

    const authClient = new Client({
      host: '127.0.0.1',
      port: TEST_PORT,
      user: 'authenticator',
      database: DB_NAME,
    });
    let connected = false;
    try {
      await authClient.connect();
      connected = true;

      const authResult = await asUser(LANDOWNER_ID, 'authenticated', async () => {
        const identity = await authClient.query(`
          SELECT current_user AS current_user,
            session_user AS session_user,
            auth.uid() AS auth_uid,
            COALESCE(
              (SELECT role.rolsuper FROM pg_catalog.pg_roles AS role WHERE role.rolname = session_user),
              true
            ) AS session_is_superuser;
        `);
        const approved = await authClient.query(
          'SELECT public.get_public_contractor_profile($1) AS profile;',
          [CONTRACTOR1_APPROVED]
        );
        const pending = await authClient.query(
          'SELECT public.get_public_contractor_profile($1) AS profile;',
          [CONTRACTOR2_PENDING]
        );
        const rejected = await authClient.query(
          'SELECT public.get_public_contractor_profile($1) AS profile;',
          [CONTRACTOR4_REJECTED]
        );
        const directory = await authClient.query(
          'SELECT * FROM public.contractor_public_directory ORDER BY id;'
        );
        return { identity: identity.rows[0], approved, pending, rejected, directory };
      }, authClient);

      const expectedFields = [
        'id',
        'business_name',
        'bio',
        'specializations',
        'years_of_experience',
        'portfolio_items',
        'city',
        'avatar_url',
      ];
      const identity = authResult.identity;
      if (identity.current_user !== 'authenticated'
        || identity.session_user !== 'authenticator'
        || identity.auth_uid !== LANDOWNER_ID
        || identity.session_is_superuser) {
        throw new Error(`Authenticated query used an unexpected database identity: ${JSON.stringify(identity)}`);
      }
      const approvedProfile = authResult.approved.rows[0]?.profile;
      if (!approvedProfile
        || Object.keys(approvedProfile).sort().join(',') !== expectedFields.slice().sort().join(',')
        || authResult.pending.rows[0]?.profile !== null
        || authResult.rejected.rows[0]?.profile !== null) {
        throw new Error('Authenticated public wrapper returned missing, unapproved, or unsafe profile data');
      }
      if (!authResult.directory.rows.some((row) => row.id === CONTRACTOR1_APPROVED)
        || authResult.directory.rows.some((row) =>
          row.id === CONTRACTOR2_PENDING || row.id === CONTRACTOR4_REJECTED)
        || authResult.directory.rows.some((row) =>
          Object.keys(row).sort().join(',') !== expectedFields.slice().sort().join(','))) {
        throw new Error('Authenticated directory query returned unexpected rows or fields');
      }
      console.log(`[Contractor profile RPC authenticated result] ${JSON.stringify({
        identity,
        approved_profile_fields: Object.keys(approvedProfile).sort(),
        pending_profile: authResult.pending.rows[0]?.profile,
        rejected_profile: authResult.rejected.rows[0]?.profile,
        directory_ids: authResult.directory.rows.map((row) => row.id),
        directory_fields: authResult.directory.rows[0] ? Object.keys(authResult.directory.rows[0]).sort() : [],
      })}`);

      let authenticatedIdentity;
      let authenticatedPrivateError;
      try {
        await asUser(LANDOWNER_ID, 'authenticated', async () => {
          const identityResult = await authClient.query(`
            SELECT current_user AS current_user,
              session_user AS session_user,
              auth.uid() AS auth_uid,
              COALESCE(
                (SELECT role.rolsuper FROM pg_catalog.pg_roles AS role WHERE role.rolname = session_user),
                true
              ) AS session_is_superuser;
          `);
          authenticatedIdentity = identityResult.rows[0];
          await authClient.query(
            'SELECT private.get_public_contractor_profile($1);',
            [CONTRACTOR1_APPROVED]
          );
        }, authClient);
      } catch (error) {
        authenticatedPrivateError = error;
      }
      if (!authenticatedPrivateError || authenticatedPrivateError.code !== '42501'
        || authenticatedIdentity?.current_user !== 'authenticated'
        || authenticatedIdentity?.session_user !== 'authenticator'
        || authenticatedIdentity?.auth_uid !== LANDOWNER_ID
        || authenticatedIdentity?.session_is_superuser) {
        throw new Error(
          `Direct authenticated helper call did not fail with 42501 under the expected identity: ${JSON.stringify({
            identity: authenticatedIdentity,
            sqlstate: authenticatedPrivateError?.code,
          })}`
        );
      }

      let anonymousIdentity;
      let anonymousPrivateError;
      try {
        await asUser(null, 'anon', async () => {
          const identityResult = await authClient.query(`
            SELECT current_user AS current_user,
              session_user AS session_user,
              auth.uid() AS auth_uid,
              COALESCE(
                (SELECT role.rolsuper FROM pg_catalog.pg_roles AS role WHERE role.rolname = session_user),
                true
              ) AS session_is_superuser;
          `);
          anonymousIdentity = identityResult.rows[0];
          await authClient.query(
            'SELECT private.get_public_contractor_profile($1);',
            [CONTRACTOR1_APPROVED]
          );
        }, authClient);
      } catch (error) {
        anonymousPrivateError = error;
      }
      if (!anonymousPrivateError || anonymousPrivateError.code !== '42501'
        || anonymousIdentity?.current_user !== 'anon'
        || anonymousIdentity?.session_user !== 'authenticator'
        || anonymousIdentity?.auth_uid !== null
        || anonymousIdentity?.session_is_superuser) {
        throw new Error(
          `Direct anonymous helper call did not fail with 42501 under the expected identity: ${JSON.stringify({
            identity: anonymousIdentity,
            sqlstate: anonymousPrivateError?.code,
          })}`
        );
      }
      console.log(`[Contractor profile RPC direct-call denials] ${JSON.stringify({
        authenticated: { identity: authenticatedIdentity, sqlstate: authenticatedPrivateError.code },
        anon: { identity: anonymousIdentity, sqlstate: anonymousPrivateError.code },
      })}`);
    } finally {
      if (connected) await authClient.end();
    }
  });

  await test('Proposal BOQ RPC: atomic submission requires an eligible approved contractor', async () => {
    const projectId = '11111111-1111-1111-1111-111111111193';
    const packageId = '22222222-2222-2222-2222-222222222193';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${projectId}', '${LANDOWNER_ID}', 'BOQ submission security', 'RPC fixture', 'Cairo', 100, 2, 'renovation', 'open_for_proposals')
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, status = EXCLUDED.status;
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status)
      VALUES ('${packageId}', '${projectId}', 'BOQ package', 'masonry', 'RPC fixture', 'RPC fixture', 'open')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = EXCLUDED.status, assigned_contractor_id = NULL;
    `);

    const proposal = {
      total_price: 300,
      currency: 'EGP',
      proposed_duration_days: 20,
      scope_summary: 'Complete the masonry scope in the package.',
      payment_schedule_terms: '50 percent at start and 50 percent at handover.',
      contractor_id: STRANGER_ID,
      status: 'accepted',
      submitted_at: '1900-01-01T00:00:00Z',
    };
    const items = [
      { item_description: 'First BOQ line', quantity: 10, unit: 'm2', unit_price: 10 },
      { item_description: 'Second BOQ line', quantity: 4, unit: 'm2', unit_price: 50 },
    ];

    let mismatchedTotalRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
        [packageId, JSON.stringify({ ...proposal, total_price: 301 }), JSON.stringify(items)]
      ));
    } catch (err) { mismatchedTotalRejected = err.code === '23514'; }
    if (!mismatchedTotalRejected) throw new Error('BOQ RPC accepted a proposal total that did not match its line totals');
    const rolledBack = await client.query(`SELECT count(*)::int AS count FROM public.proposals WHERE package_id = '${packageId}';`);
    if (rolledBack.rows[0].count !== 0) throw new Error('Invalid BOQ submission left a partial proposal behind');

    const submitted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      'SELECT (public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb)).id AS id;',
      [packageId, JSON.stringify(proposal), JSON.stringify(items)]
    ));
    const storedProposal = await client.query('SELECT * FROM public.proposals WHERE id = $1;', [submitted.rows[0].id]);
    const proposalRow = storedProposal.rows[0];
    if (!proposalRow || proposalRow.status !== 'submitted' || proposalRow.contractor_id !== CONTRACTOR1_APPROVED
      || proposalRow.submitted_at === null || Number(proposalRow.total_price) !== 300) {
      throw new Error('BOQ RPC did not submit with authenticated contractor identity and server-owned status');
    }

    const visibleItems = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      'SELECT count(*)::int AS count, sum(total_price)::numeric AS total FROM public.proposal_items WHERE proposal_id = $1;',
      [proposalRow.id]
    ));
    if (visibleItems.rows[0].count !== 2 || Number(visibleItems.rows[0].total) !== 300) {
      throw new Error('BOQ RPC failed to persist all proposal items in the same transaction');
    }

    const strangerProposal = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      'SELECT id FROM public.proposals WHERE id = $1;', [proposalRow.id]
    ));
    if (strangerProposal.rows.length !== 0) throw new Error('Another contractor saw private proposal data');

    let duplicateRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
        [packageId, JSON.stringify(proposal), JSON.stringify(items)]
      ));
    } catch (err) { duplicateRejected = err.code === '23505'; }
    if (!duplicateRejected) throw new Error('Contractor submitted a second active proposal for the same package');
    const afterDuplicate = await client.query(
      `SELECT count(*)::int AS count FROM public.proposals WHERE package_id = '${packageId}' AND contractor_id = '${CONTRACTOR1_APPROVED}';`
    );
    if (afterDuplicate.rows[0].count !== 1) throw new Error('Rejected duplicate submission left an extra proposal');

    await client.query(`UPDATE public.project_packages SET status = 'closed' WHERE id = '${packageId}';`);
    let closedPackageRejected = false;
    try {
      await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
        'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
        [packageId, JSON.stringify(proposal), JSON.stringify(items)]
      ));
    } catch (err) { closedPackageRejected = err.code === '42501'; }
    if (!closedPackageRejected) throw new Error('Approved contractor submitted a proposal to a closed package');

    let pendingContractorRejected = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
        'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
        [packageId, JSON.stringify(proposal), JSON.stringify(items)]
      ));
    } catch (err) { pendingContractorRejected = err.code === '42501'; }
    if (!pendingContractorRejected) throw new Error('Unverified contractor submitted a proposal');

    const assigned = await client.query(`SELECT assigned_contractor_id FROM public.project_packages WHERE id = '${packageId}';`);
    if (assigned.rows[0].assigned_contractor_id !== null) throw new Error('Proposal submission self-assigned the contractor');
  });

  await test('Proposal DML ACLs: authenticated roles cannot directly create proposals or BOQ rows', async () => {
    const { rows } = await client.query(`
      SELECT
        has_table_privilege('authenticated', 'public.proposals', 'INSERT') AS proposal_insert,
        has_table_privilege('authenticated', 'public.proposals', 'DELETE') AS proposal_delete,
        has_column_privilege('authenticated', 'public.proposals', 'notes', 'UPDATE') AS proposal_term_update,
        has_column_privilege('authenticated', 'public.proposals', 'total_price', 'UPDATE') AS proposal_total_update,
        has_column_privilege('authenticated', 'public.proposals', 'currency', 'UPDATE') AS proposal_currency_update,
        has_column_privilege('authenticated', 'public.proposals', 'status', 'UPDATE') AS status_update,
        has_table_privilege('authenticated', 'public.proposal_items', 'INSERT') AS item_insert,
        has_table_privilege('authenticated', 'public.proposal_items', 'UPDATE') AS item_update,
        has_table_privilege('authenticated', 'public.proposal_items', 'DELETE') AS item_delete,
        has_function_privilege('authenticated', 'public.submit_proposal_with_boq(uuid,jsonb,jsonb)', 'EXECUTE') AS rpc_execute;
    `);
    const acl = rows[0];
    if (acl.proposal_insert || acl.proposal_delete || acl.proposal_total_update || acl.proposal_currency_update || acl.status_update
      || acl.item_insert || acl.item_update || acl.item_delete || !acl.rpc_execute) {
      throw new Error(`Unexpected proposal ACLs: ${JSON.stringify(acl)}`);
    }
    // Term edits remain explicitly allowed; status is not.
    if (!acl.proposal_term_update) throw new Error('Contractor proposal term editing was unintentionally revoked');

    const proposal = {
      package_id: PKG1_ID, contractor_id: CONTRACTOR1_APPROVED, total_price: 10,
      proposed_duration_days: 1, scope_summary: 'A valid direct insert attempt.',
      payment_schedule_terms: 'Due after completion.', status: 'submitted',
    };
    let directInsertDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `INSERT INTO public.proposals (package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7);`,
        [proposal.package_id, proposal.contractor_id, proposal.total_price, proposal.proposed_duration_days,
          proposal.scope_summary, proposal.payment_schedule_terms, proposal.status]
      ));
    } catch (err) { directInsertDenied = err.code === '42501'; }
    if (!directInsertDenied) throw new Error('Authenticated contractor directly inserted a submitted proposal');

    // Draft creation is not a supported client workflow either; the RPC uses a
    // transient draft state inside its own transaction before final submission.
    let directDraftDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `INSERT INTO public.proposals (package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status)
         VALUES ($1, $2, 10, 1, 'A valid direct draft attempt.', 'Due after completion.', 'draft');`,
        [PKG1_ID, CONTRACTOR1_APPROVED]
      ));
    } catch (err) { directDraftDenied = err.code === '42501'; }
    if (!directDraftDenied) throw new Error('Authenticated contractor created an unsupported direct draft');
  });

  await test('Proposal DML ACLs: draft promotion, BOQ forgery, and ineligible-project bypass are denied', async () => {
    const ineligibleProjectId = '11111111-1111-1111-1111-111111111192';
    const ineligiblePackageId = '22222222-2222-2222-2222-222222222192';
    const draftProposalId = '33333333-3333-3333-3333-333333333398';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${ineligibleProjectId}', '${LANDOWNER_ID}', 'Ineligible direct write', 'Fixture', 'Cairo', 80, 1, 'renovation', 'draft')
      ON CONFLICT (id) DO UPDATE SET status = 'draft';
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status)
      VALUES ('${ineligiblePackageId}', '${ineligibleProjectId}', 'Open package under draft project', 'masonry', 'Fixture', 'Fixture', 'open')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = 'open';
      INSERT INTO public.proposals (id, package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status)
      VALUES ('${draftProposalId}', '${ineligiblePackageId}', '${CONTRACTOR1_APPROVED}', 10, 1, 'Draft promotion security fixture.', 'Due after completion.', 'draft')
      ON CONFLICT (id) DO UPDATE SET status = 'draft';
      INSERT INTO public.proposal_items (proposal_id, item_description, quantity, unit, unit_price, total_price)
      VALUES ('${PROP1_APPROVED}', 'Security fixture item', 1, 'item', 1, 1)
      ON CONFLICT DO NOTHING;
    `);

    const directAttempts = [
      ['draft status promotion', `UPDATE public.proposals SET status = 'submitted' WHERE id = '${draftProposalId}'`],
      ['submitted proposal total tampering', `UPDATE public.proposals SET total_price = 11 WHERE id = '${PROP1_APPROVED}'`],
      ['BOQ item forgery', `INSERT INTO public.proposal_items (proposal_id, item_description, quantity, unit, unit_price, total_price) VALUES ('${PROP1_APPROVED}', 'Forged item', 1, 'item', 1, 1)`],
    ];
    for (const [label, sql] of directAttempts) {
      let denied = false;
      try { await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(sql)); }
      catch (err) { denied = err.code === '42501'; }
      if (!denied) throw new Error(`Contractor performed direct ${label}`);
    }

    let ineligibleRpcDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
        [ineligiblePackageId,
          JSON.stringify({ total_price: 1, currency: 'EGP', proposed_duration_days: 1,
            scope_summary: 'This parent project is still a draft.', payment_schedule_terms: 'Due after completion.' }),
          JSON.stringify([{ item_description: 'Valid item', quantity: 1, unit: 'item', unit_price: 1 }])]
      ));
    } catch (err) { ineligibleRpcDenied = err.code === '42501'; }
    if (!ineligibleRpcDenied) throw new Error('Submission RPC accepted a package whose parent project is ineligible');

    let ineligibleInsertDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `INSERT INTO public.proposals (package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status)
         VALUES ($1, $2, 10, 1, 'Bypass an ineligible parent project.', 'Due after completion.', 'submitted');`,
        [ineligiblePackageId, CONTRACTOR1_APPROVED]
      ));
    } catch (err) { ineligibleInsertDenied = err.code === '42501'; }
    if (!ineligibleInsertDenied) throw new Error('Direct DML bypassed the parent-project eligibility check');
  });

  await test('Proposal RLS: another contractor cannot read or modify proposal terms or BOQ', async () => {
    const proposalRead = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      'SELECT id FROM public.proposals WHERE id = $1;', [PROP1_APPROVED]
    ));
    const itemRead = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      'SELECT id FROM public.proposal_items WHERE proposal_id = $1;', [PROP1_APPROVED]
    ));
    if (proposalRead.rowCount !== 0 || itemRead.rowCount !== 0) throw new Error('Another contractor read private proposal/BOQ data');

    const proposalUpdate = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      "UPDATE public.proposals SET notes = 'unauthorized change' WHERE id = $1;", [PROP1_APPROVED]
    ));
    if (proposalUpdate.rowCount !== 0) throw new Error('Another contractor changed proposal terms');

    let itemUpdateDenied = false;
    try {
      await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
        "UPDATE public.proposal_items SET item_description = 'unauthorized change' WHERE proposal_id = $1;", [PROP1_APPROVED]
      ));
    } catch (err) { itemUpdateDenied = err.code === '42501'; }
    if (!itemUpdateDenied) throw new Error('Another contractor changed BOQ rows');
  });

  await test('Proposal BOQ RPC: SQL accepts configured maxima and rejects values above them or beyond cents', async () => {
    const cases = [
      { suffix: '185', total: 0.01, items: [{ item_description: 'Minimum accepted value', quantity: 0.01, unit: 'item', unit_price: 1 }], expected: true },
      {
        suffix: '191', total: 999999999999,
        items: [
          { item_description: 'Maximum quantity line', quantity: 99999999, unit: 'item', unit_price: 10000 },
          { item_description: 'Remainder line', quantity: 1, unit: 'item', unit_price: 9999 },
        ], expected: true,
      },
      { suffix: '190', total: 99999999.01, items: [{ item_description: 'Quantity over maximum', quantity: 99999999.01, unit: 'item', unit_price: 1 }], expected: false },
      { suffix: '189', total: 99999999.001, items: [{ item_description: 'Quantity fractional over maximum', quantity: 99999999.001, unit: 'item', unit_price: 1 }], expected: false },
      { suffix: '188', total: 999999999.01, items: [{ item_description: 'Price over maximum', quantity: 1, unit: 'item', unit_price: 999999999.01 }], expected: false },
      { suffix: '187', total: 999999999.001, items: [{ item_description: 'Price fractional over maximum', quantity: 1, unit: 'item', unit_price: 999999999.001 }], expected: false },
      {
        suffix: '186', total: 999999999999.01,
        items: [
          { item_description: 'Maximum total line', quantity: 99999999, unit: 'item', unit_price: 10000 },
          { item_description: 'Total one cent over', quantity: 1, unit: 'item', unit_price: 9999.01 },
        ], expected: false,
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const projectId = `11111111-1111-1111-1111-111111111${testCase.suffix}`;
      const packageId = `22222222-2222-2222-2222-222222222${testCase.suffix}`;
      await client.query(`
        INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
        VALUES ($1, $2, 'BOQ numeric boundary', 'Fixture', 'Cairo', 80, 1, 'renovation', 'open_for_proposals')
        ON CONFLICT (id) DO UPDATE SET status = 'open_for_proposals';
      `, [projectId, LANDOWNER_ID]);
      await client.query(`
        INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status)
        VALUES ($2, $1, 'BOQ numeric boundary', 'masonry', 'Fixture', 'Fixture', 'open')
        ON CONFLICT (id) DO UPDATE SET status = 'open';
      `, [projectId, packageId]);

      const payload = {
        total_price: testCase.total,
        currency: 'EGP',
        proposed_duration_days: 1,
        scope_summary: 'Validate exact numeric limits for BOQ submission.',
        payment_schedule_terms: 'Payment is due after completion.',
      };
      let accepted = false;
      try {
        await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
          'SELECT public.submit_proposal_with_boq($1, $2::jsonb, $3::jsonb);',
          [packageId, JSON.stringify(payload), JSON.stringify(testCase.items)]
        ));
        accepted = true;
      } catch (err) {
        if (testCase.expected) throw err;
      }
      if (accepted !== testCase.expected) throw new Error(`Unexpected SQL numeric boundary result for case ${index + 1}`);
      if (!testCase.expected) {
        const residue = await client.query('SELECT count(*)::int AS count FROM public.proposals WHERE package_id = $1;', [packageId]);
        if (residue.rows[0].count !== 0) throw new Error(`Rejected numeric case ${index + 1} left a partial proposal`);
      }
    }
  });

  await test('Function Hardening: exposed helpers are invoker wrappers and private definers have fixed paths', async () => {
    const { rows } = await client.query(`
      SELECT n.nspname, p.proname, p.prosecdef, p.proconfig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.oid IN (
        'public.is_admin()'::regprocedure,
        'public.is_approved_contractor()'::regprocedure,
        'public.current_user_role()'::regprocedure,
        'public.get_public_contractor_profile(uuid)'::regprocedure,
        'private.is_admin()'::regprocedure,
        'private.is_approved_contractor()'::regprocedure,
        'private.current_user_role()'::regprocedure,
        'private.get_public_contractor_profile(uuid)'::regprocedure
      );
    `);
    for (const row of rows) {
      if (!row.proconfig?.some((setting) => setting === 'search_path=pg_catalog')) {
        throw new Error(`${row.nspname}.${row.proname} lacks fixed search_path=pg_catalog`);
      }
      const mustDefiner = row.nspname === 'private'
        || (row.nspname === 'public' && row.proname === 'get_public_contractor_profile');
      if (row.prosecdef !== mustDefiner) {
        throw new Error(`${row.nspname}.${row.proname} unexpected SECURITY DEFINER=${row.prosecdef}`);
      }
    }
    const selfProfileFunction = await client.query(`
      SELECT p.prosecdef, p.proconfig
      FROM pg_proc AS p
      WHERE p.oid = 'public.get_my_contractor_profile()'::regprocedure;
    `);
    if (selfProfileFunction.rows.length !== 1
      || selfProfileFunction.rows[0].prosecdef !== true
      || !selfProfileFunction.rows[0].proconfig?.includes('search_path=pg_catalog')) {
      throw new Error('Contractor self-profile RPC must be SECURITY DEFINER with fixed search_path=pg_catalog');
    }
    const selfProfileOwner = await client.query(`
      SELECT roles.rolname
      FROM pg_proc AS procedures
      JOIN pg_roles AS roles ON roles.oid = procedures.proowner
      WHERE procedures.oid = 'public.get_my_contractor_profile()'::regprocedure;
    `);
    if (selfProfileOwner.rows.length !== 1
      || ['anon', 'authenticated', 'service_role'].includes(selfProfileOwner.rows[0].rolname)) {
      throw new Error('Contractor self-profile RPC must be owned by a trusted database role');
    }
    const hardenedBusinessFunctions = await client.query(`
      SELECT p.oid::regprocedure AS function_name, p.proconfig
      FROM pg_proc p
      WHERE p.oid IN (
        'public.select_contractor_for_package(uuid,uuid)'::regprocedure,
        'public.request_package_handover(uuid)'::regprocedure,
        'public.approve_package_completion(uuid)'::regprocedure,
        'public.decide_change_request(uuid,text,text)'::regprocedure,
        'public.admin_verify_contractor(uuid,text,text)'::regprocedure,
        'public.update_milestone_status(uuid,text,text)'::regprocedure,
        'public.cancel_project(uuid)'::regprocedure,
        'public.update_my_contractor_profile(text,text,integer,text[])'::regprocedure
      );
    `);
    for (const row of hardenedBusinessFunctions.rows) {
      if (!row.proconfig?.some((setting) => setting === 'search_path=pg_catalog')) {
        throw new Error(`${row.function_name} lacks fixed search_path=pg_catalog`);
      }
    }
    const allDefiners = await client.query(`
      SELECT n.nspname, p.proname, p.proconfig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE p.prosecdef AND n.nspname IN ('public', 'private');
    `);
    for (const row of allDefiners.rows) {
      if (!row.proconfig?.some((setting) => setting.startsWith('search_path='))) {
        throw new Error(`SECURITY DEFINER ${row.nspname}.${row.proname} has mutable search_path`);
      }
    }
    const { rows: rpcExposure } = await client.query(`
      SELECT has_function_privilege('anon', 'public.current_user_role()', 'EXECUTE') AS anon_role,
        has_function_privilege('authenticated', 'public.current_user_role()', 'EXECUTE') AS auth_role,
        has_function_privilege('authenticated', 'private.current_user_role()', 'EXECUTE') AS private_role,
        has_schema_privilege('authenticated', 'private', 'USAGE') AS private_usage;
    `);
    if (rpcExposure[0].anon_role || rpcExposure[0].auth_role || rpcExposure[0].private_role || !rpcExposure[0].private_usage) {
      throw new Error('Role helper grant or private helper invocation grants are incorrect');
    }
  });

  await test('Least Privilege: anonymous users have no application-table grants and audit logs are client immutable', async () => {
    const { rows } = await client.query(`
      SELECT count(*)::int AS granted FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m')
        AND (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'INSERT')
          OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE'));
    `);
    if (rows[0].granted !== 0) throw new Error('anon retains grants on application tables');
    const audit = await client.query(`SELECT has_table_privilege('authenticated','public.audit_logs','SELECT') AS can_select,
      has_table_privilege('authenticated','public.audit_logs','INSERT') AS can_insert,
      has_table_privilege('authenticated','public.audit_logs','UPDATE') AS can_update,
      has_table_privilege('authenticated','public.audit_logs','DELETE') AS can_delete;`);
    if (!audit.rows[0].can_select || audit.rows[0].can_insert || audit.rows[0].can_update || audit.rows[0].can_delete) {
      throw new Error('Audit logs must be admin-readable and client-immutable');
    }
    const directAuditFixture = '66666666-6666-6666-6666-666666666602';
    let directAuditDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.audit_logs (id, actor_id, action, entity_type, entity_id)
        VALUES ('${directAuditFixture}', '${LANDOWNER_ID}', 'FORGED_AUDIT_EVENT', 'test', '${directAuditFixture}');
      `));
    } catch (err) {
      directAuditDenied = err.code === '42501';
    }
    if (!directAuditDenied) throw new Error('Authenticated user directly inserted an audit log');
    const directAuditRows = await client.query(`
      SELECT id FROM public.audit_logs WHERE id = '${directAuditFixture}';
    `);
    if (directAuditRows.rows.length !== 0) {
      throw new Error('Unauthorized direct audit insertion persisted an audit row');
    }
    const auditFixture = '66666666-6666-6666-6666-666666666601';
    await client.query(`INSERT INTO public.audit_logs (id, actor_id, action, entity_type, entity_id)
      VALUES ('${auditFixture}', '${LANDOWNER_ID}', 'SECURITY_TEST', 'test', '${auditFixture}');`);
    const adminAudit = await asUser(ADMIN_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.audit_logs WHERE id = '${auditFixture}';`
    ));
    const ownerAudit = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.audit_logs WHERE id = '${auditFixture}';`
    ));
    if (adminAudit.rows.length !== 1 || ownerAudit.rows.length !== 0) {
      throw new Error('Audit log SELECT policy must be admin-only');
    }
    const columns = [
      ['profiles', 'role', 'UPDATE', false], ['profiles', 'full_name', 'UPDATE', true],
      ['contractor_profiles', 'verification_status', 'UPDATE', false], ['contractor_profiles', 'business_name', 'UPDATE', false],
      ['contractor_profiles', 'business_name', 'SELECT', true], ['contractor_profiles', 'verification_status', 'SELECT', true],
      ['contractor_profiles', 'verification_notes', 'SELECT', false], ['contractor_profiles', 'verified_at', 'SELECT', false],
      ['contractor_profiles', 'verified_by', 'SELECT', false],
      ['projects', 'status', 'INSERT', false], ['projects', 'status', 'UPDATE', false], ['projects', 'title', 'UPDATE', true],
      ['milestones', 'status', 'INSERT', false], ['milestones', 'submitted_at', 'INSERT', false],
      ['change_requests', 'status', 'INSERT', false], ['change_requests', 'decision_by', 'INSERT', false],
      ['reviews', 'is_verified_completion', 'INSERT', false], ['reviews', 'status', 'INSERT', false], ['reviews', 'status', 'UPDATE', true],
      ['notifications', 'user_id', 'UPDATE', false], ['notifications', 'is_read', 'UPDATE', true],
      ['reports', 'admin_notes', 'INSERT', false], ['reports', 'status', 'INSERT', false], ['reports', 'resolved_by', 'INSERT', false],
      ['reports', 'status', 'UPDATE', false], ['reports', 'admin_notes', 'UPDATE', false],
      ['reports', 'resolved_by', 'UPDATE', false], ['reports', 'resolved_at', 'UPDATE', false],
    ];
    for (const [table, column, privilege, expected] of columns) {
      const { rows: result } = await client.query(`SELECT has_column_privilege('authenticated', 'public.${table}', '${column}', '${privilege}') AS allowed;`);
      if (result[0].allowed !== expected) throw new Error(`authenticated ${privilege} on ${table}.${column} expected ${expected}`);
    }
  });

  await test('Change Request Insert Integrity: only participant may create an undecided submitted request', async () => {
    const inserted = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      INSERT INTO public.change_requests (package_id, requested_by, title, reason, scope_change_description)
      VALUES ('${PKG1_ID}', '${LANDOWNER_ID}', 'Change request test', 'Need adjustment', 'Small scope change')
      RETURNING status, decision_by, decision_notes, decided_at;
    `));
    if (inserted.rows[0]?.status !== 'submitted' || inserted.rows[0].decision_by !== null
      || inserted.rows[0].decision_notes !== null || inserted.rows[0].decided_at !== null) {
      throw new Error('Change request did not default to a clean submitted state');
    }
    let forgedDecisionDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.change_requests (package_id, requested_by, title, reason, scope_change_description, status)
        VALUES ('${PKG1_ID}', '${LANDOWNER_ID}', 'Forged decision', 'reason', 'scope', 'approved');
      `));
    } catch (err) { forgedDecisionDenied = err.code === '42501'; }
    if (!forgedDecisionDenied) throw new Error('Client forged an approved status on change request INSERT');
    let strangerDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.change_requests (package_id, requested_by, title, reason, scope_change_description)
        VALUES ('${PKG1_ID}', '${STRANGER_ID}', 'Unauthorized', 'reason', 'scope');
      `));
    } catch (err) { strangerDenied = err.code === '42501'; }
    if (!strangerDenied) throw new Error('Nonparticipant created a change request');
  });

  await test('Change Request Submission Audit: successful insert creates exactly one actor-bound event', async () => {
    const submitted = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      SELECT (public.submit_change_request(
        '${PKG1_ID}',
        'Audited request',
        'Audit fixture',
        'Audit scope',
        100,
        1
      )).id AS id;
    `));
    const actualRequestId = submitted.rows[0]?.id;
    if (!actualRequestId) throw new Error('Audited Change Request RPC did not create a request');
    const eventCount = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE entity_type = 'change_requests'
        AND entity_id = '${actualRequestId}'
        AND action = 'SUBMIT_CHANGE_REQUEST';
    `);
    if (eventCount.rows[0].count !== 1) throw new Error('Change Request submission did not create exactly one audit event');
    const actor = await client.query(`
      SELECT actor_id
      FROM public.audit_logs
      WHERE entity_type = 'change_requests'
        AND entity_id = '${actualRequestId}'
        AND action = 'SUBMIT_CHANGE_REQUEST';
    `);
    if (actor.rows[0]?.actor_id !== LANDOWNER_ID) throw new Error('Change Request audit actor identity was forged or incorrect');

    const failedId = 'c0000000-0000-0000-0000-000000000013';
    let unauthorized = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`
        SELECT public.submit_change_request(
          '${PKG1_ID}',
          'Unauthorized audit fixture',
          'Blocked',
          'Blocked',
          0,
          0
        );
      `));
    } catch (err) { unauthorized = err.code === '42501'; }
    if (!unauthorized) throw new Error('Unauthorized Change Request submission succeeded');
    const failedEventCount = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE entity_type = 'change_requests'
        AND entity_id = '${failedId}'
        AND action = 'SUBMIT_CHANGE_REQUEST';
    `);
    if (failedEventCount.rows[0].count !== 0) throw new Error('Failed Change Request submission created an audit success event');
  });

  await test('Change Request Decisions: Only owner succeeds, duplicate/concurrent decisions are serialized', async () => {
    const crId = 'c0000000-0000-0000-0000-000000000010';
    await client.query(`
      INSERT INTO public.change_requests (
        id, package_id, requested_by, title, reason,
        scope_change_description, cost_impact, time_impact_days, status
      )
      VALUES (
        '${crId}', '${PKG1_ID}', '${CONTRACTOR1_APPROVED}',
        'Serialized change', 'Need scope adjustment',
        'Extend scope', 2500, 3, 'submitted'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'submitted',
        cost_impact = 2500,
        time_impact_days = 3,
        decision_by = NULL,
        decision_notes = NULL,
        decided_at = NULL;
    `);

    let adminDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.decide_change_request('${crId}', 'rejected', 'Admin blocked');
      `));
    } catch (err) { adminDenied = err.code === '42501'; }
    if (!adminDenied) throw new Error('Admin decided a Change Request');

    let contractorDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        SELECT public.decide_change_request('${crId}', 'rejected', 'Contractor blocked');
      `));
    } catch (err) { contractorDenied = err.code === '42501'; }
    if (!contractorDenied) throw new Error('Contractor decided a Change Request');

    let unrelatedOwnerDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`
        SELECT public.decide_change_request('${crId}', 'rejected', 'Unrelated owner blocked');
      `));
    } catch (err) { unrelatedOwnerDenied = err.code === '42501'; }
    if (!unrelatedOwnerDenied) throw new Error('Unrelated landowner decided a Change Request');

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    await clientA.connect();
    await clientB.connect();
    try {
      const taskA = asUser(LANDOWNER_ID, 'authenticated', () => clientA.query(
        `SELECT public.decide_change_request('${crId}', 'approved', 'Concurrent decision A');`
      ), clientA);
      const taskB = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        `SELECT public.decide_change_request('${crId}', 'rejected', 'Concurrent decision B');`
      ), clientB);
      const outcomes = await Promise.allSettled([taskA, taskB]);
      const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
      const duplicateDenied = outcomes.filter((outcome) =>
        outcome.status === 'rejected'
        && ['23514', '40001'].includes(outcome.reason?.code)
      ).length;
      if (successes !== 1 || duplicateDenied !== 1) {
        throw new Error(`Concurrent Change Request decisions did not serialize: ${successes} success / ${duplicateDenied} denied`);
      }
    } finally {
      await clientA.end();
      await clientB.end();
    }

    let duplicateDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.decide_change_request('${crId}', 'rejected', 'Duplicate');`
      ));
    } catch (err) { duplicateDenied = err.code === '23514'; }
    if (!duplicateDenied) throw new Error('Duplicate Change Request decision was accepted');

    const rejectedCrId = 'c0000000-0000-0000-0000-000000000011';
    await client.query(`
      INSERT INTO public.change_requests (
        id, package_id, requested_by, title, reason,
        scope_change_description, cost_impact, time_impact_days, status
      )
      VALUES (
        '${rejectedCrId}', '${PKG1_ID}', '${CONTRACTOR1_APPROVED}',
        'Rejected change', 'Outside scope',
        'No implementation', 500000, 30, 'submitted'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'submitted';
    `);
    const before = await client.query(`
      SELECT estimated_budget, target_duration_days
      FROM public.project_packages
      WHERE id = '${PKG1_ID}';
    `);
    await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      SELECT public.decide_change_request('${rejectedCrId}', 'rejected', 'Rejected safely');
    `));
    const after = await client.query(`
      SELECT estimated_budget, target_duration_days
      FROM public.project_packages
      WHERE id = '${PKG1_ID}';
    `);
    if (before.rows[0].estimated_budget !== after.rows[0].estimated_budget
      || before.rows[0].target_duration_days !== after.rows[0].target_duration_days) {
      throw new Error('Rejected Change Request changed package terms');
    }
  });

  await test('Milestone Insert Integrity: owner can create pending milestone but cannot forge transition metadata', async () => {
    const isolatedMilestonePackageId = '22222222-2222-2222-2222-222222222290';
    await client.query(`INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status)
      VALUES ('${isolatedMilestonePackageId}', '${PROJECT_ID}', 'Milestone insert test', 'masonry', 'Fixture', 'Fixture', 'assigned')
      ON CONFLICT (id) DO UPDATE SET status = 'assigned';`);
    await client.query(`DELETE FROM public.milestones WHERE package_id = '${isolatedMilestonePackageId}';`);
    let forgedDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.milestones (package_id, title, description, sequence_order, status)
        VALUES ('${isolatedMilestonePackageId}', 'Forged milestone', 'Invalid', 2, 'approved');
      `));
    } catch (err) { forgedDenied = err.code === '42501'; }
    if (!forgedDenied) throw new Error('Client forged approved milestone status on INSERT');
  });

  await test('Milestone Management: Owner creates milestones through RPC; contractor and Admin cannot create', async () => {
    const packageId = '22222222-2222-2222-2222-222222222291';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${packageId}', '${PROJECT_ID}', 'Milestone creation test',
        'masonry', 'Fixture', 'Fixture', 'assigned', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'assigned',
        assigned_contractor_id = '${CONTRACTOR1_APPROVED}';
    `);

    const created = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      SELECT (public.create_milestone(
        '${packageId}',
        'Foundation review',
        'Review all foundations and evidence.',
        1,
        NULL,
        25,
        50000
      )).status AS status;
    `));
    if (created.rows[0]?.status !== 'pending') throw new Error('Owner could not create a pending milestone');

    let contractorDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        SELECT public.create_milestone(
          '${packageId}', 'Unauthorized milestone', 'Fixture', 2, NULL, 0, NULL
        );
      `));
    } catch (err) { contractorDenied = err.code === '42501'; }
    if (!contractorDenied) throw new Error('Contractor created a milestone');

    let adminDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.create_milestone(
          '${packageId}', 'Admin milestone', 'Fixture', 3, NULL, 0, NULL
        );
      `));
    } catch (err) { adminDenied = err.code === '42501'; }
    if (!adminDenied) throw new Error('Admin created a milestone');
  });

  await test('Project Lifecycle: direct status writes fail and publishing requires a package', async () => {
    const projectId = '11111111-1111-1111-1111-111111111198';
    const packageId = '11111111-1111-1111-1111-111111111199';
    await client.query(`INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type)
      VALUES ('${projectId}', '${LANDOWNER_ID}', 'Draft lifecycle', 'Lifecycle test', 'Cairo', 120, 'renovation')
      ON CONFLICT (id) DO UPDATE SET status = 'draft';`);
    let directDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`UPDATE public.projects SET status='completed' WHERE id='${projectId}';`));
    } catch (err) { directDenied = err.code === '42501'; }
    if (!directDenied) throw new Error('Owner directly changed project status');

    let emptyPublishRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`SELECT public.publish_project('${projectId}');`));
    } catch (err) { emptyPublishRejected = err.code === '23514'; }
    if (!emptyPublishRejected) throw new Error('Project published without a work package');

    await client.query(`INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work)
      VALUES ('${packageId}', '${projectId}', 'Lifecycle package', 'masonry', 'Lifecycle test', 'Lifecycle test')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = 'draft';`);
    await client.query(`UPDATE public.project_packages SET status = 'cancelled' WHERE id = '${packageId}';`);
    let terminalPackageRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`SELECT public.publish_project('${projectId}');`));
    } catch (err) { terminalPackageRejected = err.code === '23514'; }
    if (!terminalPackageRejected) throw new Error('Project published with only a cancelled package');

    await client.query(`UPDATE public.project_packages SET status = 'draft' WHERE id = '${packageId}';`);
    const published = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`SELECT (public.publish_project('${projectId}')).status AS status;`));
    if (published.rows[0]?.status !== 'open_for_proposals') throw new Error('Owner project publication RPC failed');

    let packageInsertAfterPublishDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work, status
        )
        VALUES (
          '${projectId}', 'Late draft package', 'masonry',
          'Must not be created after publication', 'Must not be created', 'draft'
        );
      `));
    } catch (err) { packageInsertAfterPublishDenied = err.code === '42501'; }
    if (!packageInsertAfterPublishDenied) throw new Error('Owner created a new draft package after project publication');

    let packageEditAfterPublishDenied = false;
    try {
      const packageEditResult = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        UPDATE public.project_packages
        SET description = 'Late package edit'
        WHERE id = '${packageId}'
        RETURNING id;
      `));
      packageEditAfterPublishDenied = packageEditResult.rows.length === 0;
    } catch (err) { packageEditAfterPublishDenied = err.code === '42501'; }
    if (!packageEditAfterPublishDenied) {
      throw new Error('Owner directly edited a draft package after project publication');
    }

    let lockedTermsRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `UPDATE public.projects SET estimated_budget = 500 WHERE id = '${projectId}';`
      ));
    } catch (err) { lockedTermsRejected = err.code === '23514'; }
    if (!lockedTermsRejected) throw new Error('Owner changed proposal-critical project terms after publication');

    const editablePublishedProject = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `UPDATE public.projects SET title = 'Lifecycle renamed' WHERE id = '${projectId}' RETURNING title;`
    ));
    if (editablePublishedProject.rows[0]?.title !== 'Lifecycle renamed') {
      throw new Error('Owner could not update an editable project field after publication');
    }

    let strangerDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`SELECT public.publish_project('${projectId}');`));
    } catch (err) { strangerDenied = err.code === '42501'; }
    if (!strangerDenied) throw new Error('Unrelated user published the project');

    await client.query(`UPDATE public.projects SET status = 'assigned' WHERE id = '${projectId}';`);
    let terminalEditRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `UPDATE public.projects SET title = 'Late edit' WHERE id = '${projectId}';`
      ));
    } catch (err) { terminalEditRejected = err.code === '42501'; }
    if (!terminalEditRejected) throw new Error('Owner edited a project outside the supported editable statuses');
  });

  await test('Project Cancellation: only the owner can atomically cancel eligible projects and packages', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111901';
    const packageId = 'a2222222-2222-2222-2222-222222222901';
    const proposalId = 'a3333333-3333-3333-3333-333333333901';
    const unauthorizedProjectId = 'a1111111-1111-1111-1111-111111111902';
    const completedProjectId = 'a1111111-1111-1111-1111-111111111903';
    const assignedProjectId = 'a1111111-1111-1111-1111-111111111904';
    const assignedPackageId = 'a2222222-2222-2222-2222-222222222904';

    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
      VALUES
        ('${projectId}', '${LANDOWNER_ID}', 'Cancellation fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review'),
        ('${unauthorizedProjectId}', '${LANDOWNER_ID}', 'Unauthorized cancellation fixture', 'Test', 'Cairo', 120, 'renovation', 'open_for_proposals'),
        ('${completedProjectId}', '${LANDOWNER_ID}', 'Completed cancellation fixture', 'Test', 'Cairo', 120, 'renovation', 'completed'),
        ('${assignedProjectId}', '${LANDOWNER_ID}', 'Assigned cancellation fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review');
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES (
        '${packageId}', '${projectId}', 'Unassigned package', 'masonry', 'Test', 'Test', 'under_review'
      );
      INSERT INTO public.proposals (
        id, package_id, contractor_id, total_price, proposed_duration_days,
        scope_summary, payment_schedule_terms, status
      ) VALUES (
        '${proposalId}', '${packageId}', '${CONTRACTOR1_APPROVED}', 1000, 5,
        'Submitted proposal retained after cancellation', 'Payment at milestones', 'submitted'
      );
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
      ) VALUES (
        '${assignedPackageId}', '${assignedProjectId}', 'Assigned package', 'masonry', 'Test', 'Test',
        'assigned', '${CONTRACTOR1_APPROVED}'
      );
    `);

    let unauthorizedDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(
        `SELECT (public.cancel_project('${unauthorizedProjectId}')).status;`
      ));
    } catch (err) { unauthorizedDenied = err.code === '42501'; }
    if (!unauthorizedDenied) throw new Error('An unrelated user cancelled a project');

    let completedRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT (public.cancel_project('${completedProjectId}')).status;`
      ));
    } catch (err) { completedRejected = err.code === '23514'; }
    if (!completedRejected) throw new Error('A completed project was cancelled');

    let assignedRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT (public.cancel_project('${assignedProjectId}')).status;`
      ));
    } catch (err) { assignedRejected = err.code === '23514'; }
    if (!assignedRejected) throw new Error('A project with an assigned package was cancelled');

    const cancelled = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT (public.cancel_project('${projectId}')).status AS status;`
    ));
    if (cancelled.rows[0]?.status !== 'cancelled') throw new Error('The project owner could not cancel an eligible project');

    const integrity = await client.query(`
      SELECT project.status AS project_status, package.status AS package_status,
        proposal.status AS proposal_status
      FROM public.projects AS project
      JOIN public.project_packages AS package ON package.project_id = project.id
      JOIN public.proposals AS proposal ON proposal.package_id = package.id
      WHERE project.id = '${projectId}' AND package.id = '${packageId}' AND proposal.id = '${proposalId}';
    `);
    if (integrity.rows[0]?.project_status !== 'cancelled'
      || integrity.rows[0]?.package_status !== 'cancelled'
      || integrity.rows[0]?.proposal_status !== 'submitted') {
      throw new Error('Cancellation did not preserve the project/package/proposal records and states');
    }

    const audit = await client.query(`
      SELECT action, details
      FROM public.audit_logs
      WHERE entity_type = 'projects' AND entity_id = '${projectId}' AND action = 'CANCEL_PROJECT';
    `);
    if (audit.rows.length !== 1 || audit.rows[0].details.cancelled_package_count !== 1) {
      throw new Error('Cancellation did not create its expected audit record');
    }

    let repeatedRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT (public.cancel_project('${projectId}')).status;`
      ));
    } catch (err) { repeatedRejected = err.code === '23514'; }
    if (!repeatedRejected) throw new Error('Repeated project cancellation was accepted');

    const stillCancelled = await client.query(`SELECT status FROM public.projects WHERE id = '${projectId}';`);
    if (stillCancelled.rows[0]?.status !== 'cancelled') throw new Error('A failed repeat changed the cancelled project');
  });

  await test('Project Cancellation: authentication, privileges, and full project-state matrix', async () => {
    const cases = [
      { id: 'a1111111-1111-1111-1111-111111111910', status: 'draft', cancellable: true },
      { id: 'a1111111-1111-1111-1111-111111111911', status: 'open_for_proposals', cancellable: true },
      { id: 'a1111111-1111-1111-1111-111111111912', status: 'under_review', cancellable: true },
      { id: 'a1111111-1111-1111-1111-111111111913', status: 'completed', cancellable: false },
      { id: 'a1111111-1111-1111-1111-111111111914', status: 'partially_assigned', cancellable: false },
      { id: 'a1111111-1111-1111-1111-111111111915', status: 'assigned', cancellable: false },
      { id: 'a1111111-1111-1111-1111-111111111916', status: 'in_progress', cancellable: false },
      { id: 'a1111111-1111-1111-1111-111111111917', status: 'cancelled', cancellable: false },
      { id: 'a1111111-1111-1111-1111-111111111918', status: 'closed', cancellable: false },
    ];

    for (const project of cases) {
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, $3, 'Cancellation state fixture', 'Cairo', 120, 'renovation', $4);
      `, [project.id, LANDOWNER_ID, `Cancellation ${project.status}`, project.status]);
    }

    const functionPrivileges = await client.query(`
      SELECT
        has_function_privilege('anon', 'public.cancel_project(uuid)', 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', 'public.cancel_project(uuid)', 'EXECUTE') AS authenticated_exec,
        has_function_privilege('service_role', 'public.cancel_project(uuid)', 'EXECUTE') AS service_exec;
    `);
    if (functionPrivileges.rows[0].anon_exec
      || !functionPrivileges.rows[0].authenticated_exec
      || functionPrivileges.rows[0].service_exec) {
      throw new Error('Project cancellation function grants do not match the authenticated-only contract');
    }
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const { rows } = await client.query(
        `SELECT has_function_privilege($1, 'private.guard_project_package_parent_state()', 'EXECUTE') AS can_exec;`,
        [role]
      );
      if (rows[0].can_exec) {
        throw new Error(`Package parent trigger function is directly executable by ${role}`);
      }
    }

    let nullIdentityRejected = false;
    try {
      await asUser(null, 'authenticated', () => client.query(
        `SELECT public.cancel_project('${cases[0].id}');`
      ));
    } catch (err) { nullIdentityRejected = err.code === '42501'; }
    if (!nullIdentityRejected) throw new Error('Authenticated role without auth.uid() cancelled a project');

    for (const role of ['anon', 'service_role']) {
      let roleDenied = false;
      try {
        await asUser(null, role, () => client.query(
          `SELECT public.cancel_project('${cases[0].id}');`
        ));
      } catch (err) { roleDenied = err.code === '42501'; }
      if (!roleDenied) throw new Error(`${role} executed project cancellation`);
    }

    let unrelatedOwnerDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(
        `SELECT public.cancel_project('${cases[0].id}');`
      ));
    } catch (err) { unrelatedOwnerDenied = err.code === '42501'; }
    if (!unrelatedOwnerDenied) throw new Error('A non-owner cancelled an eligible project');

    for (const project of cases) {
      if (project.cancellable) {
        const result = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
          `SELECT (public.cancel_project($1)).status AS status;`,
          [project.id]
        ));
        if (result.rows[0]?.status !== 'cancelled') {
          throw new Error(`Owner could not cancel project in ${project.status}`);
        }
      } else {
        let stateRejected = false;
        try {
          await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
            `SELECT public.cancel_project($1);`,
            [project.id]
          ));
        } catch (err) { stateRejected = err.code === '23514'; }
        if (!stateRejected) throw new Error(`Project in ${project.status} was cancellable`);
        const unchanged = await client.query(
          'SELECT status FROM public.projects WHERE id = $1;',
          [project.id]
        );
        if (unchanged.rows[0]?.status !== project.status) {
          throw new Error(`Rejected cancellation changed project state ${project.status}`);
        }
      }
    }
  });

  await test('Project Cancellation: package insertion, movement, and lifecycle guards', async () => {
    const draftProjectId = 'a1111111-1111-1111-1111-111111111920';
    const publishedProjectId = 'a1111111-1111-1111-1111-111111111921';
    const cancelledProjectId = 'a1111111-1111-1111-1111-111111111922';
    const alternateDraftProjectId = 'a1111111-1111-1111-1111-111111111935';
    const projectOwner = await client.query(`
      SELECT owner_role.rolname,
        owner_role.oid = (SELECT session_role.oid
          FROM pg_catalog.pg_roles AS session_role
          WHERE session_role.rolname = session_user) AS is_session_owner
      FROM pg_catalog.pg_class AS relation
      JOIN pg_catalog.pg_roles AS owner_role ON owner_role.oid = relation.relowner
      WHERE relation.oid = 'public.projects'::pg_catalog.regclass;
    `);
    if (!projectOwner.rows[0]
      || !projectOwner.rows[0].is_session_owner
      || ['anon', 'authenticated', 'service_role', 'authenticator'].includes(projectOwner.rows[0].rolname)) {
      throw new Error('The isolated migration session must own projects, not an API role');
    }
    const ownerMembership = await client.query(`
      SELECT pg_has_role('authenticated'::name, $1::name, 'USAGE') AS auth_owner_usage,
        pg_has_role('anon'::name, $1::name, 'USAGE') AS anon_owner_usage,
        pg_has_role('service_role'::name, $1::name, 'USAGE') AS service_owner_usage,
        pg_has_role('authenticator'::name, $1::name, 'SET') AS authenticator_owner_set,
        pg_has_role('anon'::name, $1::name, 'SET') AS anon_owner_set,
        pg_has_role('authenticated'::name, $1::name, 'SET') AS auth_owner_set,
        pg_has_role('service_role'::name, $1::name, 'SET') AS service_owner_set;
    `, [projectOwner.rows[0].rolname]);
    if (ownerMembership.rows[0]?.auth_owner_usage
      || ownerMembership.rows[0]?.anon_owner_usage
      || ownerMembership.rows[0]?.service_owner_usage
      || ownerMembership.rows[0]?.authenticator_owner_set
      || ownerMembership.rows[0]?.anon_owner_set
      || ownerMembership.rows[0]?.auth_owner_set
      || ownerMembership.rows[0]?.service_owner_set) {
      throw new Error('An API role inherits the projects-table owner role');
    }
    const triggerFunction = await client.query(`
      SELECT pg_catalog.pg_get_userbyid(proc.proowner) AS function_owner,
        proc.prosecdef, proc.proconfig,
        has_function_privilege('anon', proc.oid, 'EXECUTE') AS anon_execute,
        has_function_privilege('authenticated', proc.oid, 'EXECUTE') AS authenticated_execute,
        has_function_privilege('service_role', proc.oid, 'EXECUTE') AS service_execute
      FROM pg_catalog.pg_proc AS proc
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = proc.pronamespace
      WHERE namespace.nspname = 'private'
        AND proc.proname = 'guard_project_package_parent_state';
    `);
    const triggerDefinition = await client.query(`
      SELECT pg_catalog.pg_get_triggerdef(trigger.oid) AS definition
      FROM pg_catalog.pg_trigger AS trigger
      WHERE trigger.tgrelid = 'public.project_packages'::pg_catalog.regclass
        AND trigger.tgname = 'guard_project_package_parent_state'
        AND NOT trigger.tgisinternal;
    `);
    const triggerMeta = triggerFunction.rows[0];
    if (!triggerMeta
      || triggerMeta.function_owner !== projectOwner.rows[0].rolname
      || triggerMeta.prosecdef
      || !triggerMeta.proconfig?.includes('search_path=pg_catalog')
      || triggerMeta.anon_execute
      || triggerMeta.authenticated_execute
      || triggerMeta.service_execute
      || triggerDefinition.rows.length !== 1
      || !triggerDefinition.rows[0].definition.includes('BEFORE INSERT OR UPDATE OF project_id')) {
      throw new Error('The package-parent trigger owner, invoker boundary, ACL, search_path, or event definition changed');
    }
    const projectRows = [
      [draftProjectId, 'draft'],
      [publishedProjectId, 'open_for_proposals'],
      [cancelledProjectId, 'cancelled'],
      [alternateDraftProjectId, 'draft'],
    ];
    for (const [projectId, status] of projectRows) {
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, $3, 'Package guard fixture', 'Cairo', 120, 'renovation', $4);
      `, [projectId, LANDOWNER_ID, `Package guard ${status}`, status]);
    }

    const validInsert = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      INSERT INTO public.project_packages (
        project_id, title, category, description, scope_of_work
      ) VALUES ($1, 'Valid draft package', 'masonry', 'Test', 'Test')
      RETURNING id;
    `, [draftProjectId]));
    const packageId = validInsert.rows[0].id;

    let strangerInsertDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Unauthorized package', 'masonry', 'Test', 'Test');
      `, [draftProjectId]));
    } catch (err) { strangerInsertDenied = err.code === '42501'; }
    if (!strangerInsertDenied) throw new Error('Unrelated user inserted a package into another owner project');

    let publishedInsertDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Late package', 'masonry', 'Test', 'Test');
      `, [publishedProjectId]));
    } catch (err) { publishedInsertDenied = ['42501', '23514'].includes(err.code); }
    if (!publishedInsertDenied) throw new Error('Package insertion after publication was not rejected');
    const publishedPackageCount = await client.query(`
      SELECT count(*)::int AS count
      FROM public.project_packages
      WHERE project_id = $1 AND title = 'Late package';
    `, [publishedProjectId]);
    if (publishedPackageCount.rows[0]?.count !== 0) {
      throw new Error('A package was persisted after project publication');
    }

    const apiClient = new Client({
      host: '127.0.0.1',
      port: TEST_PORT,
      user: 'authenticator',
      database: DB_NAME,
    });
    await apiClient.connect();
    try {
      const apiServer = await apiClient.query(`
        SELECT current_setting('server_version') AS server_version,
          inet_server_port() AS server_port;
      `);
      if (apiServer.rows[0]?.server_version !== '17.12'
        || apiServer.rows[0]?.server_port !== TEST_PORT) {
        throw new Error('The authenticator session connected to an unexpected PostgreSQL test server');
      }
      const apiIdentity = await asUser(null, 'authenticated', () => apiClient.query(`
        SELECT current_user::text AS current_role, session_user::text AS session_role,
          pg_has_role(session_user, $1::name, 'SET') AS can_assume_project_owner;
      `, [projectOwner.rows[0].rolname]), apiClient);
      if (apiIdentity.rows[0]?.current_role !== 'authenticated'
        || apiIdentity.rows[0]?.session_role !== 'authenticator'
        || apiIdentity.rows[0]?.can_assume_project_owner) {
        throw new Error('The local API session does not match the expected authenticator role boundary');
      }

      let ownerRoleImpersonationDenied = false;
      try {
        await asUser(null, 'authenticated', () => apiClient.query(`SET ROLE ${TEST_DB_USER};`), apiClient);
      } catch (err) { ownerRoleImpersonationDenied = err.code === '42501'; }
      if (!ownerRoleImpersonationDenied) {
        throw new Error('An authenticator-backed API role impersonated the projects-table owner');
      }

      const serviceIdentity = await asUser(null, 'service_role', () => apiClient.query(`
        SELECT current_user::text AS current_role, session_user::text AS session_role;
      `), apiClient);
      if (serviceIdentity.rows[0]?.current_role !== 'service_role'
        || serviceIdentity.rows[0]?.session_role !== 'authenticator') {
        throw new Error('Service-role behavior was not exercised through the authenticator session');
      }

      let privilegedPublishedInsertDenied = false;
      try {
        await asUser(null, 'service_role', () => apiClient.query(`
          INSERT INTO public.project_packages (
            project_id, title, category, description, scope_of_work, status
          ) VALUES ($1, 'Service role published package', 'masonry', 'Test', 'Test', 'draft');
        `, [publishedProjectId]), apiClient);
      } catch (err) { privilegedPublishedInsertDenied = err.code === '23514'; }
      if (!privilegedPublishedInsertDenied) {
        throw new Error('A service-role insert bypassed the draft-project package guard');
      }

      let authenticatedPublishedInsertDenied = false;
      try {
        await asUser(LANDOWNER_ID, 'authenticated', () => apiClient.query(`
          INSERT INTO public.project_packages (
            project_id, title, category, description, scope_of_work
          ) VALUES ($1, 'Authenticator published package', 'masonry', 'Test', 'Test');
        `, [publishedProjectId]), apiClient);
      } catch (err) { authenticatedPublishedInsertDenied = ['42501', '23514'].includes(err.code); }
      if (!authenticatedPublishedInsertDenied) {
        throw new Error('An authenticated API session inserted into a published project');
      }

      await client.query(`
        CREATE OR REPLACE FUNCTION public.test_parent_guard_definer_insert(p_project_id UUID)
        RETURNS VOID
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = pg_catalog
        AS $$
        BEGIN
          INSERT INTO public.project_packages (
            project_id, title, category, description, scope_of_work, status
          ) VALUES (
            p_project_id, 'Security definer published package',
            'masonry', 'Test', 'Test', 'draft'
          );
        END;
        $$;
        REVOKE ALL ON FUNCTION public.test_parent_guard_definer_insert(UUID) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.test_parent_guard_definer_insert(UUID) TO authenticated;
      `);
      let definerOwnerExceptionDenied = false;
      try {
        await asUser(LANDOWNER_ID, 'authenticated', () => apiClient.query(
          'SELECT public.test_parent_guard_definer_insert($1);',
          [publishedProjectId]
        ), apiClient);
      } catch (err) { definerOwnerExceptionDenied = err.code === '23514'; }
      finally {
        await client.query('DROP FUNCTION public.test_parent_guard_definer_insert(UUID);');
      }
      if (!definerOwnerExceptionDenied) {
        throw new Error('A SECURITY DEFINER API call inherited the direct table-owner exception');
      }
    } finally {
      await apiClient.end();
    }

    const deniedApiInsertCount = await client.query(`
      SELECT count(*)::int AS count
      FROM public.project_packages
      WHERE project_id = $1 AND title IN (
        'Service role published package',
        'Authenticator published package',
        'Security definer published package'
      );
    `, [publishedProjectId]);
    if (deniedApiInsertCount.rows[0]?.count !== 0) {
      throw new Error('A denied API package insert was persisted');
    }

    const ownerPublishedInsert = await asUser(null, TEST_DB_USER, () => client.query(`
      INSERT INTO public.project_packages (
        project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, 'Trusted owner seed package', 'masonry', 'Test', 'Test', 'draft')
      RETURNING id;
    `, [publishedProjectId]));
    if (!ownerPublishedInsert.rows[0]?.id) {
      throw new Error('The direct projects-table owner could not perform trusted seed insertion');
    }

    let authenticatedMoveDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [alternateDraftProjectId, packageId]
      ));
    } catch (err) { authenticatedMoveDenied = err.code === '42501'; }
    if (!authenticatedMoveDenied) throw new Error('Authenticated users changed a package parent');

    let nullParentRejected = false;
    try {
      await asUser(null, 'service_role', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work, status
        ) VALUES (NULL, 'Null parent package', 'masonry', 'Test', 'Test', 'draft');
      `));
    } catch (err) { nullParentRejected = err.code === '23502'; }
    if (!nullParentRejected) throw new Error('A package with a NULL project_id was accepted');

    let missingParentRejected = false;
    try {
      await asUser(null, 'service_role', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work, status
        ) VALUES ('a1111111-1111-1111-1111-111111111999', 'Missing parent package',
          'masonry', 'Test', 'Test', 'draft');
      `));
    } catch (err) { missingParentRejected = err.code === '23503'; }
    if (!missingParentRejected) throw new Error('A package with a missing project was accepted');

    await asUser(null, 'service_role', () => client.query(
      'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
      [alternateDraftProjectId, packageId]
    ));
    const validMove = await client.query(
      'SELECT project_id FROM public.project_packages WHERE id = $1;',
      [packageId]
    );
    if (validMove.rows[0]?.project_id !== alternateDraftProjectId) {
      throw new Error('A valid move between draft projects was rejected');
    }

    await client.query(
      `UPDATE public.project_packages SET status = 'completed' WHERE id = $1;`,
      [packageId]
    );
    let completedPackageMoveDenied = false;
    try {
      await asUser(null, 'service_role', () => client.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [draftProjectId, packageId]
      ));
    } catch (err) { completedPackageMoveDenied = err.code === '23514'; }
    if (!completedPackageMoveDenied) throw new Error('A privileged role moved a completed package');
    await client.query(
      `UPDATE public.project_packages SET status = 'draft' WHERE id = $1;`,
      [packageId]
    );

    let publishedMoveDenied = false;
    try {
      await asUser(null, 'service_role', () => client.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [publishedProjectId, packageId]
      ));
    } catch (err) { publishedMoveDenied = err.code === '23514'; }
    if (!publishedMoveDenied) throw new Error('A privileged move bypassed the draft-project package guard');

    let directLifecycleWriteDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `UPDATE public.project_packages SET status = 'cancelled' WHERE id = $1;`,
        [packageId]
      ));
    } catch (err) { directLifecycleWriteDenied = err.code === '42501'; }
    if (!directLifecycleWriteDenied) throw new Error('Owner bypassed package lifecycle RPC protections');

    let cancelledInsertDenied = false;
    try {
      await asUser(null, 'service_role', () => client.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work, status
        ) VALUES ($1, 'Service role cancelled package', 'masonry', 'Test', 'Test', 'draft');
      `, [cancelledProjectId]));
    } catch (err) { cancelledInsertDenied = err.code === '23514'; }
    if (!cancelledInsertDenied) throw new Error('RLS-bypassing role inserted a package into a cancelled project');

    let cancelledMoveDenied = false;
    try {
      await asUser(null, 'service_role', () => client.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [cancelledProjectId, packageId]
      ));
    } catch (err) { cancelledMoveDenied = err.code === '23514'; }
    if (!cancelledMoveDenied) throw new Error('RLS-bypassing role moved a package into a cancelled project');

    const packageAfterDeniedMove = await client.query(
      'SELECT project_id FROM public.project_packages WHERE id = $1;',
      [packageId]
    );
    if (packageAfterDeniedMove.rows[0]?.project_id !== alternateDraftProjectId) {
      throw new Error('Rejected package move changed its parent project');
    }
  });

  await test('Project Cancellation: proposal assignment and blocked package states remain protected', async () => {
    const assignedProposalProjectId = 'a1111111-1111-1111-1111-111111111923';
    const assignedProposalPackageId = 'a2222222-2222-2222-2222-222222222923';
    const assignedProposalId = 'a3333333-3333-3333-3333-333333333923';

    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Assigned proposal guard', 'Test', 'Cairo', 120, 'renovation', 'under_review');
    `, [assignedProposalProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Assigned proposal package', 'masonry', 'Test', 'Test', 'draft');
    `, [assignedProposalPackageId, assignedProposalProjectId]);
    await client.query(`
      INSERT INTO public.proposals (
        id, package_id, contractor_id, total_price, proposed_duration_days,
        scope_summary, payment_schedule_terms, status
      ) VALUES ($1, $2, $3, 1000, 5, 'Test', 'Test', 'submitted');
    `, [assignedProposalId, assignedProposalPackageId, CONTRACTOR1_APPROVED]);
    await client.query(
      'UPDATE public.project_packages SET assigned_proposal_id = $1 WHERE id = $2;',
      [assignedProposalId, assignedProposalPackageId]
    );

    let assignedProposalRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        'SELECT public.cancel_project($1);',
        [assignedProposalProjectId]
      ));
    } catch (err) { assignedProposalRejected = err.code === '23514'; }
    if (!assignedProposalRejected) throw new Error('Project with an assigned proposal was cancelled');

    let strangerGuardDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(
        'SELECT public.cancel_project($1);',
        [assignedProposalProjectId]
      ));
    } catch (err) { strangerGuardDenied = err.code === '42501'; }
    if (!strangerGuardDenied) throw new Error('Unrelated user bypassed the assigned-proposal cancellation guard');

    const blockedStatuses = ['assigned', 'in_progress', 'pending_handover', 'completed', 'closed'];
    for (let index = 0; index < blockedStatuses.length; index++) {
      const status = blockedStatuses[index];
      const suffix = 924 + index;
      const projectId = `a1111111-1111-1111-1111-${String(suffix).padStart(12, '0')}`;
      const packageId = `a2222222-2222-2222-2222-${String(suffix).padStart(12, '0')}`;
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, $3, 'Package state guard', 'Cairo', 120, 'renovation', 'under_review');
      `, [projectId, LANDOWNER_ID, `Blocked package ${status}`]);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, status
        ) VALUES ($1, $2, $3, 'masonry', 'Test', 'Test', $4);
      `, [packageId, projectId, `Package ${status}`, status]);

      let packageStateRejected = false;
      try {
        await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
          'SELECT public.cancel_project($1);',
          [projectId]
        ));
      } catch (err) { packageStateRejected = err.code === '23514'; }
      if (!packageStateRejected) throw new Error(`Project with package state ${status} was cancelled`);
    }
  });

  await test('Project Cancellation: audit failure rolls back project and package changes', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111929';
    const packageId = 'a2222222-2222-2222-2222-222222222929';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Audit rollback fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review');
    `, [projectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Audit rollback package', 'masonry', 'Test', 'Test', 'under_review');
    `, [packageId, projectId]);

    await client.query(`
      CREATE OR REPLACE FUNCTION public.reject_project_cancel_audit_for_test()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SET search_path = pg_catalog
      AS $$
      BEGIN
        IF NEW.action = 'CANCEL_PROJECT' THEN
          RAISE EXCEPTION 'Intentional cancellation audit failure'
            USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER reject_project_cancel_audit_for_test
        BEFORE INSERT ON public.audit_logs
        FOR EACH ROW EXECUTE FUNCTION public.reject_project_cancel_audit_for_test();
    `);

    let auditRejected = false;
    try {
      try {
        await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
          'SELECT public.cancel_project($1);',
          [projectId]
        ));
      } catch (err) { auditRejected = err.code === 'P0001'; }
    } finally {
      await client.query(`
        DROP TRIGGER IF EXISTS reject_project_cancel_audit_for_test ON public.audit_logs;
        DROP FUNCTION IF EXISTS public.reject_project_cancel_audit_for_test();
      `);
    }
    if (!auditRejected) throw new Error('Cancellation did not surface a required audit failure');

    const unchanged = await client.query(`
      SELECT project.status AS project_status, package.status AS package_status
      FROM public.projects AS project
      JOIN public.project_packages AS package ON package.project_id = project.id
      WHERE project.id = $1 AND package.id = $2;
    `, [projectId, packageId]);
    if (unchanged.rows[0]?.project_status !== 'under_review'
      || unchanged.rows[0]?.package_status !== 'under_review') {
      throw new Error('Audit failure left the project or package partially cancelled');
    }
    const auditRows = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE action = 'CANCEL_PROJECT'
        AND entity_type = 'projects'
        AND entity_id = $1;
    `, [projectId]);
    if (auditRows.rows[0]?.count !== 0) {
      throw new Error('Audit failure left a cancellation audit record behind');
    }
  });

  await test('Project Cancellation Concurrency A: package-first lock is included in cancellation', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111930';
    let packageId;
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Concurrency A fixture', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [projectId, LANDOWNER_ID]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let cancellationTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const packageInsert = await clientA.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Concurrent draft package', 'masonry', 'Test', 'Test')
        RETURNING id;
      `, [projectId]);
      packageId = packageInsert.rows[0].id;
      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;

      cancellationTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT (public.cancel_project($1)).status AS status;',
        [projectId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Scenario A');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await cancellationTask;
      if (outcome.error) throw outcome.error;
      if (outcome.result.rows[0]?.status !== 'cancelled') {
        throw new Error('Cancellation did not complete after the package transaction committed');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status, package.status AS package_status
        FROM public.projects AS project
        JOIN public.project_packages AS package ON package.project_id = project.id
        WHERE project.id = $1 AND package.id = $2;
      `, [projectId, packageId]);
      if (finalState.rows[0]?.project_status !== 'cancelled'
        || finalState.rows[0]?.package_status !== 'cancelled') {
        throw new Error('Cancellation did not observe and cancel the committed package');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Scenario A rollback failed:', error.message);
        });
      }
      if (cancellationTask && !taskSettled) await cancellationTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Project Cancellation Concurrency B: cancellation-first lock rejects package insertion', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111931';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Concurrency B fixture', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [projectId, LANDOWNER_ID]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let packageTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const cancellation = await clientA.query(
        'SELECT (public.cancel_project($1)).status AS status;',
        [projectId]
      );
      if (cancellation.rows[0]?.status !== 'cancelled') {
        throw new Error('Owner cancellation did not reach its transaction-local cancelled state');
      }
      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;

      packageTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Late concurrent package', 'masonry', 'Test', 'Test');
      `, [projectId]), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Scenario B');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await packageTask;
      if (!outcome.error || outcome.error.code !== '23514') {
        throw new Error('Package insertion was not rejected after cancellation committed');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status,
          (SELECT count(*)::int FROM public.project_packages WHERE project_id = $1) AS package_count
        FROM public.projects AS project
        WHERE project.id = $1;
      `, [projectId]);
      if (finalState.rows[0]?.project_status !== 'cancelled'
        || finalState.rows[0]?.package_count !== 0) {
        throw new Error('A package was persisted after cancellation committed');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Scenario B rollback failed:', error.message);
        });
      }
      if (packageTask && !taskSettled) await packageTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Project Publication Concurrency: publication-first lock rejects a late package insert', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111932';
    const existingPackageId = 'a2222222-2222-2222-2222-222222222932';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, $3, 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [projectId, LANDOWNER_ID, `Publication concurrency ${projectId}`]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Existing package', 'masonry', 'Test', 'Test', 'draft');
    `, [existingPackageId, projectId]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let packageTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const publication = await clientA.query(
        'SELECT (public.publish_project($1)).status AS status;',
        [projectId]
      );
      if (publication.rows[0]?.status !== 'open_for_proposals') {
        throw new Error('Project publication did not reach its transaction-local state');
      }

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      packageTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Late package', 'masonry', 'Test', 'Test');
      `, [projectId]), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Publication concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await packageTask;
      if (!outcome.error || outcome.error.code !== '23514') {
        throw new Error('Package insertion was not rejected after project publication committed');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status,
          (SELECT count(*)::int FROM public.project_packages WHERE project_id = $1) AS package_count,
          (SELECT count(*)::int FROM public.project_packages
            WHERE project_id = $1 AND title = 'Late package') AS late_package_count
        FROM public.projects AS project
        WHERE project.id = $1;
      `, [projectId]);
      if (finalState.rows[0]?.project_status !== 'open_for_proposals'
        || finalState.rows[0]?.package_count !== 1
        || finalState.rows[0]?.late_package_count !== 0) {
        throw new Error('Late package insertion changed the published project or its package set');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Publication concurrency rollback failed:', error.message);
        });
      }
      if (packageTask && !taskSettled) await packageTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Project Publication Concurrency: package-first lock allows publication to observe the package', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111942';
    const packageId = 'a2222222-2222-2222-2222-222222222942';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Package-first publication fixture', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [projectId, LANDOWNER_ID]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let publicationTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      await clientA.query(`
        INSERT INTO public.project_packages (
          project_id, title, category, description, scope_of_work
        ) VALUES ($1, 'Early package', 'masonry', 'Test', 'Test');
      `, [projectId]);
      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      publicationTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT (public.publish_project($1)).status AS status;',
        [projectId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Package-first publication concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await publicationTask;
      if (outcome.error || outcome.result.rows[0]?.status !== 'open_for_proposals') {
        throw new Error('Publication did not observe the package inserted before it');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status,
          (SELECT count(*)::int FROM public.project_packages WHERE project_id = $1) AS package_count
        FROM public.projects AS project
        WHERE project.id = $1;
      `, [projectId]);
      if (finalState.rows[0]?.project_status !== 'open_for_proposals'
        || finalState.rows[0]?.package_count !== 1) {
        throw new Error('Package-first publication left an inconsistent project');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Package-first publication rollback failed:', error.message);
        });
      }
      if (publicationTask && !taskSettled) await publicationTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Project Cancellation Concurrency: cancelled target rejects a blocked package move', async () => {
    const sourceProjectId = 'a1111111-1111-1111-1111-111111111933';
    const targetProjectId = 'a1111111-1111-1111-1111-111111111934';
    const packageId = 'a2222222-2222-2222-2222-222222222934';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Move source fixture', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [sourceProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Move target fixture', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [targetProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Move concurrency package', 'masonry', 'Test', 'Test', 'draft');
    `, [packageId, sourceProjectId]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let moveTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const cancellation = await clientA.query(
        'SELECT (public.cancel_project($1)).status AS status;',
        [targetProjectId]
      );
      if (cancellation.rows[0]?.status !== 'cancelled') {
        throw new Error('Target project cancellation did not reach its transaction-local state');
      }

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      moveTask = asUser(null, 'service_role', () => clientB.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [targetProjectId, packageId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Package move concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await moveTask;
      if (!outcome.error || outcome.error.code !== '23514') {
        throw new Error('Package movement was not rejected after cancellation committed');
      }
      const finalState = await client.query(`
        SELECT project.status AS target_status, package.project_id AS package_project_id
        FROM public.projects AS project
        JOIN public.project_packages AS package ON package.id = $2
        WHERE project.id = $1;
      `, [targetProjectId, packageId]);
      if (finalState.rows[0]?.target_status !== 'cancelled'
        || finalState.rows[0]?.package_project_id !== sourceProjectId) {
        throw new Error('A package was moved into a cancelled project');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Package move concurrency rollback failed:', error.message);
        });
      }
      if (moveTask && !taskSettled) await moveTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Project Cancellation Concurrency: assignment-first lock preserves an assigned package', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111936';
    const packageId = 'a2222222-2222-2222-2222-222222222936';
    const proposalId = 'a3333333-3333-3333-3333-333333333936';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Assignment concurrency fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review');
    `, [projectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Assignment concurrency package', 'masonry', 'Test', 'Test', 'under_review');
    `, [packageId, projectId]);
    await client.query(`
      INSERT INTO public.proposals (
        id, package_id, contractor_id, total_price, proposed_duration_days,
        scope_summary, payment_schedule_terms, status
      ) VALUES ($1, $2, $3, 1000, 5, 'Test', 'Payment at milestones', 'submitted');
    `, [proposalId, packageId, CONTRACTOR1_APPROVED]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let cancellationTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const assignment = await clientA.query(
        'SELECT public.select_contractor_for_package($1, $2) AS result;',
        [packageId, proposalId]
      );
      if (!assignment.rows[0]?.result?.success) {
        throw new Error('Proposal assignment did not reach its transaction-local state');
      }

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      cancellationTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT public.cancel_project($1);',
        [projectId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Assignment concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await cancellationTask;
      if (!outcome.error || outcome.error.code !== '23514') {
        throw new Error('Cancellation succeeded after the package assignment committed');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status, package.status AS package_status,
          package.assigned_contractor_id, package.assigned_proposal_id, proposal.status AS proposal_status
        FROM public.projects AS project
        JOIN public.project_packages AS package ON package.project_id = project.id
        JOIN public.proposals AS proposal ON proposal.id = package.assigned_proposal_id
        WHERE project.id = $1 AND package.id = $2 AND proposal.id = $3;
      `, [projectId, packageId, proposalId]);
      if (finalState.rows[0]?.project_status !== 'assigned'
        || finalState.rows[0]?.package_status !== 'assigned'
        || finalState.rows[0]?.assigned_contractor_id !== CONTRACTOR1_APPROVED
        || finalState.rows[0]?.assigned_proposal_id !== proposalId
        || finalState.rows[0]?.proposal_status !== 'accepted') {
        throw new Error('Assignment/cancellation ordering produced an inconsistent final state');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Assignment concurrency rollback failed:', error.message);
        });
      }
      if (cancellationTask && !taskSettled) await cancellationTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Assignment and completion concurrency: both lock orders preserve lifecycle integrity', async () => {
    const fixtures = [
      {
        suffix: '937',
        projectStatus: 'under_review',
        packageStatus: 'under_review',
        firstAction: 'assignment',
      },
      {
        suffix: '938',
        projectStatus: 'assigned',
        packageStatus: 'pending_handover',
        firstAction: 'completion',
      },
    ];

    for (const fixture of fixtures) {
      const projectId = `a1111111-1111-1111-1111-111111111${fixture.suffix}`;
      const packageId = `a2222222-2222-2222-2222-222222222${fixture.suffix}`;
      const proposalId = `a3333333-3333-3333-3333-333333333${fixture.suffix}`;
      const milestoneId = `a4444444-4444-4444-4444-444444444${fixture.suffix}`;
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, 'Assignment/completion concurrency', 'Test', 'Cairo', 120, 'renovation', $3);
      `, [projectId, LANDOWNER_ID, fixture.projectStatus]);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
        ) VALUES ($1, $2, 'Completion race package', 'masonry', 'Test', 'Test', $3, $4);
      `, [
        packageId,
        projectId,
        fixture.packageStatus,
        fixture.firstAction === 'completion' ? CONTRACTOR1_APPROVED : null,
      ]);
      await client.query(`
        INSERT INTO public.proposals (
          id, package_id, contractor_id, total_price, proposed_duration_days,
          scope_summary, payment_schedule_terms, status
        ) VALUES ($1, $2, $3, 1000, 5, 'Test', 'Payment at milestones', 'submitted');
      `, [proposalId, packageId, CONTRACTOR1_APPROVED]);
      if (fixture.firstAction === 'completion') {
        await client.query(`
          INSERT INTO public.milestones (
            id, package_id, title, description, sequence_order, status, approved_at
          ) VALUES ($1, $2, 'Approved completion milestone', 'Test', 1, 'approved', NOW());
        `, [milestoneId, packageId]);
      }

      const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      let clientAConnected = false;
      let clientBConnected = false;
      let transactionOpen = false;
      let taskSettled = false;
      let competingTask;
      try {
        await clientA.connect();
        clientAConnected = true;
        await clientB.connect();
        clientBConnected = true;
        await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
        await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
        await beginAsUserTransaction(clientA, LANDOWNER_ID);
        transactionOpen = true;

        if (fixture.firstAction === 'assignment') {
          const assignment = await clientA.query(
            'SELECT public.select_contractor_for_package($1, $2) AS result;',
            [packageId, proposalId]
          );
          if (!assignment.rows[0]?.result?.success) {
            throw new Error('Assignment-first transaction did not reach its assigned state');
          }
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT public.approve_package_completion($1);',
            [packageId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
        } else {
          const completion = await clientA.query(
            'SELECT public.approve_package_completion($1) AS result;',
            [packageId]
          );
          if (!completion.rows[0]?.result?.success) {
            throw new Error('Completion-first transaction did not reach its completed state');
          }
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT public.select_contractor_for_package($1, $2);',
            [packageId, proposalId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
        }

        const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
        const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
        await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Assignment/completion concurrency');
        await clientA.query('COMMIT;');
        transactionOpen = false;

        const outcome = await competingTask;
        const expectedMessage = fixture.firstAction === 'assignment'
          ? 'Package must be in pending_handover state'
          : 'Package is not currently open for selection';
        if (!outcome.error || !outcome.error.message.includes(expectedMessage)) {
          throw new Error('The competing operation did not reject the committed lifecycle state');
        }
        const finalState = await client.query(`
          SELECT project.status AS project_status, package.status AS package_status,
            package.assigned_contractor_id, package.assigned_proposal_id,
            proposal.status AS proposal_status,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE action = 'SELECT_CONTRACTOR_PROPOSAL' AND entity_id = $2) AS assignment_audits
          FROM public.projects AS project
          JOIN public.project_packages AS package ON package.project_id = project.id
          JOIN public.proposals AS proposal ON proposal.id = $3
          WHERE project.id = $1 AND package.id = $2;
        `, [projectId, packageId, proposalId]);
        const row = finalState.rows[0];
        if (!row) throw new Error('Concurrency fixture disappeared');
        if (fixture.firstAction === 'assignment'
          && (row.project_status !== 'assigned'
            || row.package_status !== 'assigned'
            || row.assigned_contractor_id !== CONTRACTOR1_APPROVED
            || row.assigned_proposal_id !== proposalId
            || row.proposal_status !== 'accepted'
            || row.assignment_audits !== 1)) {
          throw new Error('Assignment-first ordering left inconsistent project or proposal state');
        }
        if (fixture.firstAction === 'completion'
          && (row.project_status !== 'completed'
            || row.package_status !== 'completed'
            || row.proposal_status !== 'submitted'
            || row.assignment_audits !== 0)) {
          throw new Error('Completion-first ordering left inconsistent project or proposal state');
        }
      } finally {
        if (transactionOpen) {
          await clientA.query('ROLLBACK;').catch((error) => {
            console.error('Assignment/completion rollback failed:', error.message);
          });
        }
        if (competingTask && !taskSettled) await competingTask;
        await Promise.all([
          clientAConnected ? clientA.end() : Promise.resolve(),
          clientBConnected ? clientB.end() : Promise.resolve(),
        ]);
      }
    }
  });

  await test('Project cancellation and assignment concurrency: cancellation-first rejects assignment', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111939';
    const packageId = 'a2222222-2222-2222-2222-222222222939';
    const proposalId = 'a3333333-3333-3333-3333-333333333939';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Cancellation/assignment fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review');
    `, [projectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Cancellation/assignment package', 'masonry', 'Test', 'Test', 'under_review');
    `, [packageId, projectId]);
    await client.query(`
      INSERT INTO public.proposals (
        id, package_id, contractor_id, total_price, proposed_duration_days,
        scope_summary, payment_schedule_terms, status
      ) VALUES ($1, $2, $3, 1000, 5, 'Test', 'Payment at milestones', 'submitted');
    `, [proposalId, packageId, CONTRACTOR1_APPROVED]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let assignmentTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const cancellation = await clientA.query(
        'SELECT (public.cancel_project($1)).status AS status;',
        [projectId]
      );
      if (cancellation.rows[0]?.status !== 'cancelled') {
        throw new Error('Cancellation-first transaction did not reach its cancelled state');
      }
      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      assignmentTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT public.select_contractor_for_package($1, $2);',
        [packageId, proposalId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Cancellation/assignment concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await assignmentTask;
      if (!outcome.error || !outcome.error.message.includes('not currently open for selection')) {
        throw new Error('Assignment did not reject the cancelled package');
      }
      const finalState = await client.query(`
        SELECT project.status AS project_status, package.status AS package_status,
          package.assigned_proposal_id, proposal.status AS proposal_status,
          (SELECT count(*)::int FROM public.audit_logs
            WHERE action = 'CANCEL_PROJECT' AND entity_id = $1) AS cancellation_audits
        FROM public.projects AS project
        JOIN public.project_packages AS package ON package.project_id = project.id
        JOIN public.proposals AS proposal ON proposal.id = $3
        WHERE project.id = $1 AND package.id = $2;
      `, [projectId, packageId, proposalId]);
      const row = finalState.rows[0];
      if (row?.project_status !== 'cancelled'
        || row.package_status !== 'cancelled'
        || row.assigned_proposal_id !== null
        || row.proposal_status !== 'submitted'
        || row.cancellation_audits !== 1) {
        throw new Error('Cancellation-first ordering altered assignment or audit integrity');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Cancellation/assignment rollback failed:', error.message);
        });
      }
      if (assignmentTask && !taskSettled) await assignmentTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Package movement and cancellation concurrency: cancellation observes movement-first package', async () => {
    const sourceProjectId = 'a1111111-1111-1111-1111-111111111940';
    const targetProjectId = 'a1111111-1111-1111-1111-111111111941';
    const packageId = 'a2222222-2222-2222-2222-222222222940';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES
        ($1, $3, 'Move-first source', 'Test', 'Cairo', 120, 'renovation', 'draft'),
        ($2, $3, 'Move-first target', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [sourceProjectId, targetProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Move-first package', 'masonry', 'Test', 'Test', 'draft');
    `, [packageId, sourceProjectId]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let cancellationTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, null, 'service_role');
      transactionOpen = true;
      await clientA.query('UPDATE public.project_packages SET project_id = $1 WHERE id = $2;', [targetProjectId, packageId]);
      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      cancellationTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT (public.cancel_project($1)).status AS status;',
        [targetProjectId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Move-first cancellation concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await cancellationTask;
      if (outcome.error || outcome.result.rows[0]?.status !== 'cancelled') {
        throw new Error('Cancellation did not complete after the package moved into its target');
      }
      const finalState = await client.query(`
        SELECT target.status AS target_status, package.project_id AS package_project_id,
          package.status AS package_status,
          (SELECT count(*)::int FROM public.project_packages WHERE project_id = $1) AS target_package_count
        FROM public.projects AS target
        JOIN public.project_packages AS package ON package.id = $3
        WHERE target.id = $2;
      `, [targetProjectId, targetProjectId, packageId]);
      if (finalState.rows[0]?.target_status !== 'cancelled'
        || finalState.rows[0]?.package_project_id !== targetProjectId
        || finalState.rows[0]?.package_status !== 'cancelled'
        || finalState.rows[0]?.target_package_count !== 1) {
        throw new Error('Cancellation did not include the moved package in its transaction');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Move-first cancellation rollback failed:', error.message);
        });
      }
      if (cancellationTask && !taskSettled) await cancellationTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Package movement and completion concurrency: completion revalidates a moved package parent', async () => {
    const sourceProjectId = 'a1111111-1111-1111-1111-111111111946';
    const targetProjectId = 'a1111111-1111-1111-1111-111111111947';
    const packageId = 'a2222222-2222-2222-2222-222222222946';
    const milestoneId = 'a4444444-4444-4444-4444-444444444946';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES
        ($1, $3, 'Completion move source', 'Test', 'Cairo', 120, 'renovation', 'assigned'),
        ($2, $3, 'Completion move target', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [sourceProjectId, targetProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
      ) VALUES ($1, $2, 'Completion move package', 'masonry', 'Test', 'Test', 'pending_handover', $3);
    `, [packageId, sourceProjectId, CONTRACTOR1_APPROVED]);
    await client.query(`
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status, approved_at
      ) VALUES ($1, $2, 'Completion move milestone', 'Test', 1, 'approved', NOW());
    `, [milestoneId, packageId]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let completionTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, null, 'service_role');
      transactionOpen = true;
      await clientA.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [targetProjectId, packageId]
      );

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      completionTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT public.approve_package_completion($1);',
        [packageId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Package movement/completion concurrency');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await completionTask;
      if (!outcome.error || outcome.error.code !== 'P0002') {
        throw new Error('Completion did not reject a package whose parent changed while waiting');
      }
      const finalState = await client.query(`
        SELECT source.status AS source_status, target.status AS target_status,
          package.project_id AS package_project_id, package.status AS package_status,
          (SELECT count(*)::int FROM public.audit_logs
            WHERE action = 'APPROVE_PACKAGE_COMPLETION' AND entity_id = $3) AS completion_audits
        FROM public.projects AS source
        JOIN public.projects AS target ON target.id = $2
        JOIN public.project_packages AS package ON package.id = $3
        WHERE source.id = $1;
      `, [sourceProjectId, targetProjectId, packageId]);
      const row = finalState.rows[0];
      if (row?.source_status !== 'assigned'
        || row.target_status !== 'draft'
        || row.package_project_id !== targetProjectId
        || row.package_status !== 'pending_handover'
        || row.completion_audits !== 0) {
        throw new Error('Moved-package completion race changed lifecycle state or created an audit');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Package movement/completion rollback failed:', error.message);
        });
      }
      if (completionTask && !taskSettled) await completionTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Package movement and completion concurrency: completed package cannot move after waiting', async () => {
    const sourceProjectId = 'a1111111-1111-1111-1111-111111111948';
    const targetProjectId = 'a1111111-1111-1111-1111-111111111949';
    const packageId = 'a2222222-2222-2222-2222-222222222948';
    const milestoneId = 'a4444444-4444-4444-4444-444444444948';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES
        ($1, $3, 'Completion-first move source', 'Test', 'Cairo', 120, 'renovation', 'assigned'),
        ($2, $3, 'Completion-first move target', 'Test', 'Cairo', 120, 'renovation', 'draft');
    `, [sourceProjectId, targetProjectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
      ) VALUES ($1, $2, 'Completion-first move package', 'masonry', 'Test', 'Test', 'pending_handover', $3);
    `, [packageId, sourceProjectId, CONTRACTOR1_APPROVED]);
    await client.query(`
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status, approved_at
      ) VALUES ($1, $2, 'Completion-first move milestone', 'Test', 1, 'approved', NOW());
    `, [milestoneId, packageId]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let moveTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await beginAsUserTransaction(clientA, LANDOWNER_ID);
      transactionOpen = true;
      const completion = await clientA.query(
        'SELECT public.approve_package_completion($1) AS result;',
        [packageId]
      );
      if (completion.rows[0]?.result?.success !== true) {
        throw new Error('Completion-first transaction did not complete the package');
      }

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      moveTask = asUser(null, 'service_role', () => clientB.query(
        'UPDATE public.project_packages SET project_id = $1 WHERE id = $2;',
        [targetProjectId, packageId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Completion-first package movement');
      await clientA.query('COMMIT;');
      transactionOpen = false;

      const outcome = await moveTask;
      if (!outcome.error || outcome.error.code !== '23514') {
        throw new Error('Package movement was not rejected after completion committed');
      }
      const finalState = await client.query(`
        SELECT source.status AS source_status, target.status AS target_status,
          package.project_id AS package_project_id, package.status AS package_status,
          (SELECT count(*)::int FROM public.audit_logs
            WHERE action = 'APPROVE_PACKAGE_COMPLETION' AND entity_id = $3) AS completion_audits,
          (SELECT count(*)::int FROM public.notifications
            WHERE user_id = $4
              AND link = '/contractor/packages/' || $3::text
              AND type = 'package_completed') AS completion_notifications
        FROM public.projects AS source
        JOIN public.projects AS target ON target.id = $2
        JOIN public.project_packages AS package ON package.id = $3
        WHERE source.id = $1;
      `, [sourceProjectId, targetProjectId, packageId, CONTRACTOR1_APPROVED]);
      const row = finalState.rows[0];
      if (row?.source_status !== 'completed'
        || row.target_status !== 'draft'
        || row.package_project_id !== sourceProjectId
        || row.package_status !== 'completed'
        || row.completion_audits !== 1
        || row.completion_notifications !== 1) {
        throw new Error('Completed package movement race changed lifecycle or completion effects');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Completion-first package movement rollback failed:', error.message);
        });
      }
      if (moveTask && !taskSettled) await moveTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Handover and cancellation concurrency: both orderings preserve the active-package guard', async () => {
    const fixtures = [
      { projectId: 'a1111111-1111-1111-1111-111111111950', packageId: 'a2222222-2222-2222-2222-222222222950', milestoneId: 'a4444444-4444-4444-4444-444444444950' },
      { projectId: 'a1111111-1111-1111-1111-111111111951', packageId: 'a2222222-2222-2222-2222-222222222951', milestoneId: 'a4444444-4444-4444-4444-444444444951' },
    ];
    for (const [index, fixture] of fixtures.entries()) {
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, 'Handover cancellation fixture', 'Test', 'Cairo', 120, 'renovation', 'under_review');
      `, [fixture.projectId, LANDOWNER_ID]);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
        ) VALUES ($1, $2, 'Handover cancellation package', 'masonry', 'Test', 'Test', 'in_progress', $3);
      `, [fixture.packageId, fixture.projectId, CONTRACTOR1_APPROVED]);
      await client.query(`
        INSERT INTO public.milestones (
          id, package_id, title, description, sequence_order, status, approved_at
        ) VALUES ($1, $2, 'Handover cancellation milestone', 'Test', 1, 'approved', NOW());
      `, [fixture.milestoneId, fixture.packageId]);

      const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      let clientAConnected = false;
      let clientBConnected = false;
      let transactionOpen = false;
      let taskSettled = false;
      let cancellationTask;
      try {
        await clientA.connect();
        clientAConnected = true;
        await clientB.connect();
        clientBConnected = true;
        await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
        await verifyTestServerIdentity(clientB, TEST_DATA_DIR);

        if (index === 0) {
          await beginAsUserTransaction(clientA, CONTRACTOR1_APPROVED);
          transactionOpen = true;
          const handover = await clientA.query(
            'SELECT public.request_package_handover($1) AS result;',
            [fixture.packageId]
          );
          if (handover.rows[0]?.result?.status !== 'pending_handover') {
            throw new Error('Handover-first transaction did not reach pending_handover');
          }

          const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          cancellationTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT (public.cancel_project($1)).status AS status;',
            [fixture.projectId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
          await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Handover-first cancellation');
          await clientA.query('COMMIT;');
          transactionOpen = false;

          const outcome = await cancellationTask;
          if (!outcome.error || outcome.error.code !== '23514') {
            throw new Error('Cancellation did not reject the handed-over active package');
          }
        } else {
          await beginAsUserTransaction(clientA, LANDOWNER_ID);
          transactionOpen = true;
          let cancellationRejected = false;
          try {
            await clientA.query(
              'SELECT (public.cancel_project($1)).status AS status;',
              [fixture.projectId]
            );
          } catch (error) {
            cancellationRejected = error.code === '23514';
          }
          if (!cancellationRejected) {
            throw new Error('Cancellation-first ordering did not reject the assigned package');
          }
          await clientA.query('ROLLBACK;');
          transactionOpen = false;
          const handover = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => clientB.query(
            'SELECT public.request_package_handover($1) AS result;',
            [fixture.packageId]
          ), clientB);
          if (handover.rows[0]?.result?.status !== 'pending_handover') {
            throw new Error('Handover did not proceed after the rejected cancellation rolled back');
          }
        }

        const finalState = await client.query(`
          SELECT project.status AS project_status, package.status AS package_status,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE action = 'SUBMIT_HANDOVER' AND entity_id = $2) AS handover_audits,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE action = 'CANCEL_PROJECT' AND entity_id = $1) AS cancellation_audits,
            (SELECT count(*)::int FROM public.notifications
              WHERE user_id = $3
                AND link = '/landowner/packages/' || $2::text
                AND type = 'handover_requested') AS handover_notifications
          FROM public.projects AS project
          JOIN public.project_packages AS package ON package.project_id = project.id
          WHERE project.id = $1 AND package.id = $2;
        `, [fixture.projectId, fixture.packageId, LANDOWNER_ID]);
        const row = finalState.rows[0];
        if (row?.project_status !== 'under_review'
          || row.package_status !== 'pending_handover'
          || row.handover_audits !== 1
          || row.cancellation_audits !== 0
          || row.handover_notifications !== 1) {
          throw new Error('Handover/cancellation ordering changed package state or audit integrity');
        }
      } finally {
        if (transactionOpen) {
          await clientA.query('ROLLBACK;').catch((error) => {
            console.error('Handover/cancellation rollback failed:', error.message);
          });
        }
        if (cancellationTask && !taskSettled) await cancellationTask;
        await Promise.all([
          clientAConnected ? clientA.end() : Promise.resolve(),
          clientBConnected ? clientB.end() : Promise.resolve(),
        ]);
      }
    }
  });

  await test('Change Request completion rule: approvals are denied, rejection remains available, and terms stay fixed', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111954';
    const packageId = 'a2222222-2222-2222-2222-222222222954';
    const milestoneId = 'a4444444-4444-4444-4444-444444444954';
    const pendingRequestId = 'c0000000-0000-0000-0000-000000000954';

    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Completed change request fixture', 'Test', 'Cairo', 120, 'renovation', 'assigned');
    `, [projectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status,
        assigned_contractor_id, estimated_budget, target_duration_days
      ) VALUES ($1, $2, 'Completed change request package', 'masonry', 'Test', 'Test',
        'pending_handover', $3, 1000, 10);
    `, [packageId, projectId, CONTRACTOR1_APPROVED]);
    await client.query(`
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status, approved_at
      ) VALUES ($1, $2, 'Completed change request milestone', 'Test', 1, 'approved', NOW());
    `, [milestoneId, packageId]);
    await client.query(`
      INSERT INTO public.change_requests (
        id, package_id, requested_by, title, reason, scope_change_description,
        cost_impact, time_impact_days, status
      ) VALUES ($1, $2, $3, 'Pending completion decision', 'Test',
        'Test', 100, 2, 'submitted');
    `, [pendingRequestId, packageId, CONTRACTOR1_APPROVED]);

    const completion = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      'SELECT public.approve_package_completion($1) AS result;',
      [packageId]
    ));
    if (completion.rows[0]?.result?.success !== true) {
      throw new Error('Package fixture did not complete successfully');
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
          `SELECT public.decide_change_request($1, 'approved', 'Approval after completion') AS result;`,
          [pendingRequestId]
        ));
        throw new Error('Approval after completion unexpectedly succeeded');
      } catch (error) {
        if (error.code !== 'BM001') throw error;
      }
    }

    const rejection = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT public.decide_change_request($1, 'rejected', 'Terms remain unchanged') AS result;`,
      [pendingRequestId]
    ));
    if (rejection.rows[0]?.result?.status !== 'rejected') {
      throw new Error('Rejection of a pending request after completion was not allowed');
    }

    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.decide_change_request($1, 'approved', 'Repeated approval') AS result;`,
        [pendingRequestId]
      ));
      throw new Error('A previously rejected request unexpectedly accepted another decision');
    } catch (error) {
      if (error.code !== '23514') throw error;
    }

    const newRequest = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      SELECT submitted.id, submitted.status
      FROM public.submit_change_request(
        $1, 'Post-completion request', 'Test', 'Test', 250, 3
      ) AS submitted;
    `, [packageId]));
    const postCompletionRequestId = newRequest.rows[0]?.id;
    if (!postCompletionRequestId || newRequest.rows[0]?.status !== 'submitted') {
      throw new Error('Post-completion request submission did not preserve the existing submission behavior');
    }

    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.decide_change_request($1, 'approved', 'Approval after completion') AS result;`,
        [postCompletionRequestId]
      ));
      throw new Error('A newly submitted post-completion request was unexpectedly approved');
    } catch (error) {
      if (error.code !== 'BM001') throw error;
    }

    const state = await client.query(`
      SELECT package.status AS package_status,
        package.estimated_budget, package.target_duration_days,
        pending.status AS pending_status, later.status AS later_status,
        (SELECT count(*)::int FROM public.audit_logs
          WHERE action = 'DECIDE_CHANGE_REQUEST'
            AND entity_id IN ($2, $3)) AS decision_audits,
        (SELECT count(*)::int FROM public.audit_logs
          WHERE action = 'DECIDE_CHANGE_REQUEST'
            AND entity_id = $2 AND details->>'decision' = 'rejected') AS rejection_audits,
        (SELECT count(*)::int FROM public.notifications
          WHERE user_id = $4 AND link = '/execution/change-requests/' || $2::text
            AND type = 'change_request_rejected') AS rejection_notifications,
        (SELECT count(*)::int FROM public.notifications
          WHERE user_id = $4 AND link IN (
            '/execution/change-requests/' || $2::text,
            '/execution/change-requests/' || $3::text
          ) AND type = 'change_request_approved') AS approval_notifications
      FROM public.project_packages AS package
      JOIN public.change_requests AS pending ON pending.id = $2
      JOIN public.change_requests AS later ON later.id = $3
      WHERE package.id = $1;
    `, [packageId, pendingRequestId, postCompletionRequestId, CONTRACTOR1_APPROVED]);
    const row = state.rows[0];
    if (row?.package_status !== 'completed'
      || Number(row.estimated_budget) !== 1000
      || Number(row.target_duration_days) !== 10
      || row.pending_status !== 'rejected'
      || row.later_status !== 'submitted'
      || row.decision_audits !== 1
      || row.rejection_audits !== 1
      || row.rejection_notifications !== 1
      || row.approval_notifications !== 0) {
      throw new Error('Completed-package decisions changed package terms or produced incorrect statuses, audit rows, or notifications');
    }
  });

  await test('Change request and completion concurrency: approval wins only when its package lock comes first', async () => {
    const fixtures = [
      {
        projectId: 'a1111111-1111-1111-1111-111111111952',
        packageId: 'a2222222-2222-2222-2222-222222222952',
        milestoneId: 'a4444444-4444-4444-4444-444444444952',
        requestId: 'c0000000-0000-0000-0000-000000000952',
        decisionFirst: true,
      },
      {
        projectId: 'a1111111-1111-1111-1111-111111111953',
        packageId: 'a2222222-2222-2222-2222-222222222953',
        milestoneId: 'a4444444-4444-4444-4444-444444444953',
        requestId: 'c0000000-0000-0000-0000-000000000953',
        decisionFirst: false,
      },
    ];

    for (const fixture of fixtures) {
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, 'Change request completion fixture', 'Test', 'Cairo', 120, 'renovation', 'assigned');
      `, [fixture.projectId, LANDOWNER_ID]);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, status,
          assigned_contractor_id, estimated_budget, target_duration_days
        ) VALUES ($1, $2, 'Change request completion package', 'masonry', 'Test', 'Test',
          'pending_handover', $3, 1000, 10);
      `, [fixture.packageId, fixture.projectId, CONTRACTOR1_APPROVED]);
      await client.query(`
        INSERT INTO public.milestones (
          id, package_id, title, description, sequence_order, status, approved_at
        ) VALUES ($1, $2, 'Change request completion milestone', 'Test', 1, 'approved', NOW());
      `, [fixture.milestoneId, fixture.packageId]);
      await client.query(`
        INSERT INTO public.change_requests (
          id, package_id, requested_by, title, reason, scope_change_description,
          cost_impact, time_impact_days, status
        ) VALUES ($1, $2, $3, 'Change request completion fixture', 'Test',
          'Test', 100, 2, 'submitted');
      `, [
        fixture.requestId,
        fixture.packageId,
        CONTRACTOR1_APPROVED,
      ]);

      const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      let clientAConnected = false;
      let clientBConnected = false;
      let transactionOpen = false;
      let taskSettled = false;
      let competingTask;
      try {
        await clientA.connect();
        clientAConnected = true;
        await clientB.connect();
        clientBConnected = true;
        await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
        await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
        await beginAsUserTransaction(clientA, LANDOWNER_ID);
        transactionOpen = true;

        if (fixture.decisionFirst) {
          const decision = await clientA.query(
            `SELECT public.decide_change_request($1, 'approved', 'Concurrent approval') AS result;`,
            [fixture.requestId]
          );
          if (decision.rows[0]?.result?.status !== 'approved') {
            throw new Error('Change-request-first transaction did not approve the request');
          }
          const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT public.approve_package_completion($1) AS result;',
            [fixture.packageId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
          await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Change-request-first completion');
        } else {
          const completion = await clientA.query(
            'SELECT public.approve_package_completion($1) AS result;',
            [fixture.packageId]
          );
          if (completion.rows[0]?.result?.success !== true) {
            throw new Error('Completion-first transaction did not complete the package');
          }
          const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            `SELECT public.decide_change_request($1, 'approved', 'Approved after completion') AS result;`,
            [fixture.requestId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
          await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Completion-first change-request decision');
        }

        await clientA.query('COMMIT;');
        transactionOpen = false;
        const outcome = await competingTask;
        if (fixture.decisionFirst) {
          if (outcome.error || outcome.result.rows[0]?.result?.success !== true) {
            throw new Error(`Completion after approval failed: ${outcome.error?.message || 'missing completion result'}`);
          }
        } else if (outcome.error?.code !== 'BM001') {
          throw new Error(`Approval after completion did not fail with BM001: ${outcome.error?.code || 'missing expected error'}`);
        }

        const finalState = await client.query(`
          SELECT project.status AS project_status, package.status AS package_status,
            package.estimated_budget, package.target_duration_days, request.status AS request_status,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE action = 'APPROVE_PACKAGE_COMPLETION' AND entity_id = $2) AS completion_audits,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE action = 'DECIDE_CHANGE_REQUEST' AND entity_id = $3) AS decision_audits,
            (SELECT count(*)::int FROM public.notifications
              WHERE user_id = $4 AND link = '/contractor/packages/' || $2::text
                AND type = 'package_completed') AS completion_notifications,
            (SELECT count(*)::int FROM public.notifications
              WHERE user_id = $4 AND link = '/execution/change-requests/' || $3::text
                AND type = 'change_request_approved') AS decision_notifications
          FROM public.projects AS project
          JOIN public.project_packages AS package ON package.project_id = project.id
          JOIN public.change_requests AS request ON request.package_id = package.id
          WHERE project.id = $1 AND package.id = $2 AND request.id = $3;
        `, [
          fixture.projectId,
          fixture.packageId,
          fixture.requestId,
          CONTRACTOR1_APPROVED,
        ]);
        const row = finalState.rows[0];
        const expected = fixture.decisionFirst
          ? {
            budget: 1100,
            duration: 12,
            requestStatus: 'approved',
            decisionAudits: 1,
            decisionNotifications: 1,
          }
          : {
            budget: 1000,
            duration: 10,
            requestStatus: 'submitted',
            decisionAudits: 0,
            decisionNotifications: 0,
          };
        if (row?.project_status !== 'completed'
          || row.package_status !== 'completed'
          || Number(row.estimated_budget) !== expected.budget
          || Number(row.target_duration_days) !== expected.duration
          || row.request_status !== expected.requestStatus
          || row.completion_audits !== 1
          || row.decision_audits !== expected.decisionAudits
          || row.completion_notifications !== 1
          || row.decision_notifications !== expected.decisionNotifications) {
          throw new Error('Change-request/completion ordering lost a required state, audit, financial update, or notification');
        }
      } finally {
        if (transactionOpen) {
          await clientA.query('ROLLBACK;').catch((error) => {
            console.error('Change-request/completion rollback failed:', error.message);
          });
        }
        if (competingTask && !taskSettled) await competingTask;
        await Promise.all([
          clientAConnected ? clientA.end() : Promise.resolve(),
          clientBConnected ? clientB.end() : Promise.resolve(),
        ]);
      }
    }
  });

  await test('Project cancellation and completion concurrency: both lock orders preserve terminal state', async () => {
    const fixtures = [
      { suffix: '943', firstAction: 'cancellation', projectStatus: 'under_review', packageStatus: 'under_review' },
      { suffix: '944', firstAction: 'completion', projectStatus: 'assigned', packageStatus: 'pending_handover' },
    ];

    for (const fixture of fixtures) {
      const projectId = `a1111111-1111-1111-1111-111111111${fixture.suffix}`;
      const packageId = `a2222222-2222-2222-2222-222222222${fixture.suffix}`;
      const milestoneId = `a4444444-4444-4444-4444-444444444${fixture.suffix}`;
      await client.query(`
        INSERT INTO public.projects (
          id, owner_id, title, description, city, land_area_sqm, construction_type, status
        ) VALUES ($1, $2, 'Cancellation/completion concurrency', 'Test', 'Cairo', 120, 'renovation', $3);
      `, [projectId, LANDOWNER_ID, fixture.projectStatus]);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id
        ) VALUES ($1, $2, 'Cancellation/completion package', 'masonry', 'Test', 'Test', $3, $4);
      `, [
        packageId,
        projectId,
        fixture.packageStatus,
        fixture.firstAction === 'completion' ? CONTRACTOR1_APPROVED : null,
      ]);
      if (fixture.firstAction === 'completion') {
        await client.query(`
          INSERT INTO public.milestones (
            id, package_id, title, description, sequence_order, status, approved_at
          ) VALUES ($1, $2, 'Approved terminal milestone', 'Test', 1, 'approved', NOW());
        `, [milestoneId, packageId]);
      }

      const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
      let clientAConnected = false;
      let clientBConnected = false;
      let transactionOpen = false;
      let taskSettled = false;
      let competingTask;
      try {
        await clientA.connect();
        clientAConnected = true;
        await clientB.connect();
        clientBConnected = true;
        await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
        await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
        await beginAsUserTransaction(clientA, LANDOWNER_ID);
        transactionOpen = true;

        if (fixture.firstAction === 'cancellation') {
          const cancellation = await clientA.query(
            'SELECT (public.cancel_project($1)).status AS status;',
            [projectId]
          );
          if (cancellation.rows[0]?.status !== 'cancelled') {
            throw new Error('Cancellation-first transaction did not reach its cancelled state');
          }
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT public.approve_package_completion($1);',
            [packageId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
        } else {
          const completion = await clientA.query(
            'SELECT public.approve_package_completion($1) AS result;',
            [packageId]
          );
          if (!completion.rows[0]?.result?.success) {
            throw new Error('Completion-first transaction did not reach its completed state');
          }
          competingTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
            'SELECT public.cancel_project($1);',
            [projectId]
          ), clientB).then(
            (result) => { taskSettled = true; return { result }; },
            (error) => { taskSettled = true; return { error }; }
          );
        }

        const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
        const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
        await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Cancellation/completion concurrency');
        await clientA.query('COMMIT;');
        transactionOpen = false;

        const outcome = await competingTask;
        const expectedMessage = fixture.firstAction === 'cancellation'
          ? 'Package must be in pending_handover state'
          : 'Project cannot be cancelled from its current state';
        if (!outcome.error || !outcome.error.message.includes(expectedMessage)) {
          throw new Error('The competing operation did not reject the committed terminal state');
        }
        const finalState = await client.query(`
          SELECT project.status AS project_status, package.status AS package_status,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE entity_id = $1 AND action = 'CANCEL_PROJECT') AS cancellation_audits,
            (SELECT count(*)::int FROM public.audit_logs
              WHERE entity_id = $2 AND action = 'APPROVE_PACKAGE_COMPLETION') AS completion_audits
          FROM public.projects AS project
          JOIN public.project_packages AS package ON package.project_id = project.id
          WHERE project.id = $1 AND package.id = $2;
        `, [projectId, packageId]);
        const row = finalState.rows[0];
        if (!row) throw new Error('Cancellation/completion fixture disappeared');
        if (fixture.firstAction === 'cancellation'
          && (row.project_status !== 'cancelled'
            || row.package_status !== 'cancelled'
            || row.cancellation_audits !== 1
            || row.completion_audits !== 0)) {
          throw new Error('Cancellation-first ordering left inconsistent state or audit records');
        }
        if (fixture.firstAction === 'completion'
          && (row.project_status !== 'completed'
            || row.package_status !== 'completed'
            || row.cancellation_audits !== 0
            || row.completion_audits !== 1)) {
          throw new Error('Completion-first ordering left inconsistent state or audit records');
        }
      } finally {
        if (transactionOpen) {
          await clientA.query('ROLLBACK;').catch((error) => {
            console.error('Cancellation/completion rollback failed:', error.message);
          });
        }
        if (competingTask && !taskSettled) await competingTask;
        await Promise.all([
          clientAConnected ? clientA.end() : Promise.resolve(),
          clientBConnected ? clientB.end() : Promise.resolve(),
        ]);
      }
    }
  });

  await test('Lock-order negative control: the historical package-first order forms a deadlock cycle', async () => {
    const projectId = 'a1111111-1111-1111-1111-111111111945';
    const packageId = 'a2222222-2222-2222-2222-222222222945';
    const proposalId = 'a3333333-3333-3333-3333-333333333945';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm, construction_type, status
      ) VALUES ($1, $2, 'Historical lock-order negative control', 'Test', 'Cairo', 120, 'renovation', 'under_review');
    `, [projectId, LANDOWNER_ID]);
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, status
      ) VALUES ($1, $2, 'Negative-control package', 'masonry', 'Test', 'Test', 'under_review');
    `, [packageId, projectId]);
    await client.query(`
      INSERT INTO public.proposals (
        id, package_id, contractor_id, total_price, proposed_duration_days,
        scope_summary, payment_schedule_terms, status
      ) VALUES ($1, $2, $3, 1000, 5, 'Test', 'Payment at milestones', 'submitted');
    `, [proposalId, packageId, CONTRACTOR1_APPROVED]);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    let transactionOpen = false;
    let taskSettled = false;
    let assignmentTask;
    try {
      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await verifyTestServerIdentity(clientA, TEST_DATA_DIR);
      await verifyTestServerIdentity(clientB, TEST_DATA_DIR);
      await clientA.query("SET deadlock_timeout = '100ms';");
      await clientA.query('BEGIN;');
      transactionOpen = true;
      await clientA.query('SELECT id FROM public.project_packages WHERE id = $1 FOR UPDATE;', [packageId]);

      const blockerPid = (await clientA.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      const blockedPid = (await clientB.query('SELECT pg_backend_pid() AS pid;')).rows[0].pid;
      assignmentTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        'SELECT public.select_contractor_for_package($1, $2);',
        [packageId, proposalId]
      ), clientB).then(
        (result) => { taskSettled = true; return { result }; },
        (error) => { taskSettled = true; return { error }; }
      );
      await waitForLockBlocker(client, blockedPid, blockerPid, () => taskSettled, 'Historical package-first lock order');

      let blockerError;
      try {
        await clientA.query('SELECT id FROM public.projects WHERE id = $1 FOR UPDATE;', [projectId]);
      } catch (error) {
        blockerError = error;
      }
      const assignmentOutcome = await assignmentTask;
      if (blockerError?.code !== '40P01' && assignmentOutcome.error?.code !== '40P01') {
        throw new Error('The negative control did not observe a PostgreSQL deadlock victim');
      }
      await clientA.query('ROLLBACK;');
      transactionOpen = false;
      const finalState = await client.query(`
        SELECT project.status AS project_status, package.status AS package_status,
          package.assigned_proposal_id, proposal.status AS proposal_status
        FROM public.projects AS project
        JOIN public.project_packages AS package ON package.project_id = project.id
        JOIN public.proposals AS proposal ON proposal.id = $3
        WHERE project.id = $1 AND package.id = $2;
      `, [projectId, packageId, proposalId]);
      const row = finalState.rows[0];
      if (!row
        || !['under_review', 'assigned'].includes(row.project_status)
        || !['under_review', 'assigned'].includes(row.package_status)
        || (row.project_status === 'assigned'
          && (row.package_status !== 'assigned'
            || row.assigned_proposal_id !== proposalId
            || row.proposal_status !== 'accepted'))) {
        throw new Error('The negative control left an invalid fixture state');
      }
    } finally {
      if (transactionOpen) {
        await clientA.query('ROLLBACK;').catch((error) => {
          console.error('Negative-control rollback failed:', error.message);
        });
      }
      if (assignmentTask && !taskSettled) await assignmentTask;
      await Promise.all([
        clientAConnected ? clientA.end() : Promise.resolve(),
        clientBConnected ? clientB.end() : Promise.resolve(),
      ]);
    }
  });

  await test('Contractor Discovery RLS: only approved contractors see open projects and packages', async () => {
    const projectId = '11111111-1111-1111-1111-111111111196';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${projectId}', '${LANDOWNER_ID}', 'Discovery visibility', 'RLS fixture', 'Cairo', 120, 2, 'renovation', 'open_for_proposals')
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, status = 'open_for_proposals';
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id)
      VALUES
        ('22222222-2222-2222-2222-222222222296', '${projectId}', 'Open package', 'masonry', 'RLS fixture', 'RLS fixture', 'open', NULL),
        ('22222222-2222-2222-2222-222222222295', '${projectId}', 'Draft package', 'masonry', 'RLS fixture', 'RLS fixture', 'draft', NULL),
        ('22222222-2222-2222-2222-222222222294', '${projectId}', 'Assigned package', 'masonry', 'RLS fixture', 'RLS fixture', 'assigned', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = EXCLUDED.status,
        assigned_contractor_id = EXCLUDED.assigned_contractor_id;
    `);

    const approvedProjects = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT id FROM public.projects WHERE id = '${projectId}';`
    ));
    if (approvedProjects.rows.length !== 1) throw new Error('Approved contractor could not see a project with an open package');

    const approvedPackages = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT status FROM public.project_packages WHERE project_id = '${projectId}' ORDER BY status;`
    ));
    const visibleStatuses = approvedPackages.rows.map((row) => row.status).sort();
    if (visibleStatuses.join(',') !== 'assigned,open') {
      throw new Error(`Approved contractor saw unexpected package statuses: ${visibleStatuses.join(',')}`);
    }

    const pendingProjects = await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
      `SELECT id FROM public.projects WHERE id = '${projectId}';`
    ));
    if (pendingProjects.rows.length !== 1) throw new Error('Authenticated users lost read access to a published project');

    const pendingPackages = await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
      `SELECT id FROM public.project_packages WHERE project_id = '${projectId}';`
    ));
    if (pendingPackages.rows.length !== 0) throw new Error('Pending contractor saw packages reserved for eligible contractors');

    const ownerPackages = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT status FROM public.project_packages WHERE project_id = '${projectId}';`
    ));
    if (ownerPackages.rows.length !== 3) throw new Error('Landowner lost ownership-based access to all packages');

    const adminPackages = await asUser(ADMIN_ID, 'authenticated', () => client.query(
      `SELECT status FROM public.project_packages WHERE project_id = '${projectId}';`
    ));
    if (adminPackages.rows.length !== 3) throw new Error('Admin lost existing administrative access to project packages');

    const draftProjectId = '11111111-1111-1111-1111-111111111194';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${draftProjectId}', '${LANDOWNER_ID}', 'Private draft', 'RLS fixture', 'Cairo', 120, 2, 'renovation', 'draft')
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, status = 'draft';
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status)
      VALUES ('22222222-2222-2222-2222-222222222292', '${draftProjectId}', 'Private draft package', 'masonry', 'RLS fixture', 'RLS fixture', 'draft')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = 'draft';
    `);
    const strangerDraftProject = await asUser(STRANGER_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.projects WHERE id = '${draftProjectId}';`
    ));
    const strangerDraftPackage = await asUser(STRANGER_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.project_packages WHERE project_id = '${draftProjectId}';`
    ));
    if (strangerDraftProject.rows.length !== 0 || strangerDraftPackage.rows.length !== 0) {
      throw new Error('Unrelated user saw a private draft project or package');
    }

    const assignedProjectId = '11111111-1111-1111-1111-111111111195';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${assignedProjectId}', '${LANDOWNER_ID}', 'Assigned execution', 'RLS fixture', 'Cairo', 120, 2, 'renovation', 'in_progress')
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, status = 'in_progress';
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id)
      VALUES ('22222222-2222-2222-2222-222222222293', '${assignedProjectId}', 'Assigned execution package', 'masonry', 'RLS fixture', 'RLS fixture', 'in_progress', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, status = EXCLUDED.status,
        assigned_contractor_id = EXCLUDED.assigned_contractor_id;
    `);
    const assignedProject = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT id FROM public.projects WHERE id = '${assignedProjectId}';`
    ));
    if (assignedProject.rows.length !== 1) throw new Error('Assigned contractor lost access to the project execution record');
  });

  await test('Business Update Privileges: Client writes are column-limited and decision fields are RPC-only', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const table of ['change_requests', 'project_packages', 'proposals']) {
        const { rows } = await client.query(`SELECT has_table_privilege('${role}', 'public.${table}', 'UPDATE') AS can_update;`);
        if (rows[0].can_update) throw new Error(`${role} still has table-level UPDATE on ${table}`);
      }
    }
    const { rows: publicTableUpdate } = await client.query(`
      SELECT count(*)::int AS count
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
        LATERAL aclexplode(c.relacl) acl
      WHERE n.nspname = 'public' AND c.relname IN ('change_requests', 'project_packages', 'proposals')
        AND acl.grantee = 0 AND acl.privilege_type = 'UPDATE';
    `);
    const { rows: publicColumnUpdate } = await client.query(`
      SELECT count(*)::int AS count
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace,
        LATERAL aclexplode(a.attacl) acl
      WHERE n.nspname = 'public' AND c.relname IN ('change_requests', 'project_packages', 'proposals')
        AND a.attnum > 0 AND NOT a.attisdropped AND acl.grantee = 0 AND acl.privilege_type = 'UPDATE';
    `);
    if (publicTableUpdate[0].count !== 0 || publicColumnUpdate[0].count !== 0) {
      throw new Error('PUBLIC retains direct table or column UPDATE privileges on protected business tables');
    }

    const checks = [
      ['anon', 'milestones', 'id', 'UPDATE', false],
      ['authenticated', 'milestones', 'status', 'UPDATE', false],
      ['service_role', 'milestones', 'status', 'UPDATE', true],
      ['authenticated', 'project_packages', 'title', 'UPDATE', true],
      ['authenticated', 'project_packages', 'status', 'UPDATE', false],
      ['authenticated', 'project_packages', 'assigned_contractor_id', 'UPDATE', false],
      ['anon', 'project_packages', 'title', 'UPDATE', false],
      ['authenticated', 'project_packages', 'title', 'INSERT', true],
      ['authenticated', 'project_packages', 'status', 'INSERT', false],
      ['authenticated', 'proposals', 'total_price', 'UPDATE', false],
      ['authenticated', 'proposals', 'status', 'UPDATE', false],
      ['authenticated', 'proposals', 'submitted_at', 'INSERT', false],
      ['authenticated', 'change_requests', 'status', 'UPDATE', false],
    ];
    for (const [role, table, column, privilege, expected] of checks) {
      const { rows } = await client.query(`SELECT has_column_privilege('${role}', 'public.${table}', '${column}', '${privilege}') AS allowed;`);
      if (rows[0].allowed !== expected) throw new Error(`${role} ${privilege} on ${table}.${column} expected ${expected}, got ${rows[0].allowed}`);
    }
    for (const table of ['change_requests', 'project_packages']) {
      const { rows } = await client.query(`SELECT has_table_privilege('service_role', 'public.${table}', 'UPDATE') AS allowed;`);
      if (!rows[0].allowed) throw new Error(`Trusted service_role UPDATE was not retained on ${table}`);
    }
    const { rows: proposalServiceRoleUpdate } = await client.query(
      "SELECT has_table_privilege('service_role', 'public.proposals', 'UPDATE') AS allowed;"
    );
    if (proposalServiceRoleUpdate[0].allowed) throw new Error('service_role retains a direct proposal UPDATE bypass');
    const { rows: insertRows } = await client.query(`
      SELECT has_column_privilege('authenticated', 'public.change_requests', 'title', 'INSERT') AS change_insert,
        has_table_privilege('authenticated', 'public.project_packages', 'SELECT') AS package_select,
        has_table_privilege('authenticated', 'public.proposals', 'SELECT') AS proposal_select;
    `);
    if (!insertRows[0].change_insert || !insertRows[0].package_select || !insertRows[0].proposal_select) {
      throw new Error('Required request INSERT or business-object SELECT privileges were removed');
    }
  });

  await test('Package Publication: Direct status/assignment writes fail and owner RPC publishes drafts', async () => {
    const packageId = '22222222-2222-2222-2222-222222222296';
    await client.query(`
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work)
      VALUES ('${packageId}', '${PROJECT_ID}', 'Hardened package', 'masonry', 'Package test', 'Test scope')
      ON CONFLICT (id) DO UPDATE SET status = 'draft', assigned_contractor_id = NULL, assigned_proposal_id = NULL;
    `);

    let directWriteDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        UPDATE public.project_packages
        SET status = 'assigned', assigned_contractor_id = '${CONTRACTOR1_APPROVED}'
        WHERE id = '${packageId}';
      `));
    } catch (err) { directWriteDenied = err.code === '42501'; }
    if (!directWriteDenied) throw new Error('Direct package status/assignment UPDATE was not blocked');

    const published = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT (public.publish_project_package('${packageId}')).status AS status;`
    ));
    if (published.rows[0]?.status !== 'open') throw new Error('Project owner could not publish a draft through the RPC');

    let unrelatedUserDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `SELECT public.publish_project_package('${packageId}');`
      ));
    } catch (err) { unrelatedUserDenied = err.code === '42501'; }
    if (!unrelatedUserDenied) throw new Error('Unrelated contractor published a project package');
  });

  await test('Proposal Lifecycle: Accepted proposals are immutable and contractor withdrawal uses its RPC', async () => {
    const packageId = '22222222-2222-2222-2222-222222222296';
    const acceptedId = '33333333-3333-3333-3333-333333333394';
    const submittedId = '33333333-3333-3333-3333-333333333393';
    await client.query(`
      INSERT INTO public.proposals (id, package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status)
      VALUES
        ('${acceptedId}', '${packageId}', '${CONTRACTOR1_APPROVED}', 10000, 10, 'Accepted bid', 'Terms', 'accepted'),
        ('${submittedId}', '${packageId}', '${CONTRACTOR3_APPROVED}', 12000, 12, 'Submitted bid', 'Terms', 'submitted')
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status;
    `);

    let acceptedTotalDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        UPDATE public.proposals SET total_price = 1 WHERE id = '${acceptedId}';
      `));
    } catch (err) { acceptedTotalDenied = err.code === '42501'; }
    if (!acceptedTotalDenied) throw new Error('Authenticated contractor retained direct proposal total UPDATE');
    const acceptedTermsUpdate = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      UPDATE public.proposals SET scope_summary = 'Attempt to edit accepted proposal.' WHERE id = '${acceptedId}' RETURNING id;
    `));
    if (acceptedTermsUpdate.rows.length !== 0) throw new Error('Contractor changed an accepted proposal');

    let directStatusDenied = false;
    try {
      await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(`
        UPDATE public.proposals SET status = 'withdrawn' WHERE id = '${submittedId}';
      `));
    } catch (err) { directStatusDenied = err.code === '42501'; }
    if (!directStatusDenied) throw new Error('Contractor changed proposal status outside the withdrawal RPC');

    await client.query(`UPDATE public.project_packages SET status = 'assigned' WHERE id = '${packageId}';`);
    const submittedAfterAssignment = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(`
      UPDATE public.proposals
      SET scope_summary = 'Attempted post-selection edit'
      WHERE id = '${submittedId}'
      RETURNING id;
    `));
    if (submittedAfterAssignment.rows.length !== 0) {
      throw new Error('Contractor edited proposal terms after package assignment');
    }

    const withdrawn = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      `SELECT (public.withdraw_proposal('${submittedId}')).status AS status;`
    ));
    if (withdrawn.rows[0]?.status !== 'withdrawn') throw new Error('Contractor could not withdraw their submitted proposal');

    let wrongOwnerDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `SELECT public.withdraw_proposal('${submittedId}');`
      ));
    } catch (err) { wrongOwnerDenied = err.code === '42501'; }
    if (!wrongOwnerDenied) throw new Error('A different contractor withdrew this proposal');
  });

  // ----------------------------------------------------------------------------
  // GROUP 2: PROFILES & HORIZONTAL ACCESS
  // ----------------------------------------------------------------------------
  await test('RLS Profiles: Anonymous users cannot access private profiles', async () => {
    let denied = false;
    try {
      const res = await asUser(null, 'anon', () => client.query(`SELECT * FROM public.profiles;`));
      if (res.rows.length !== 0) throw new Error(`Anon was able to access profiles table! Rows: ${res.rows.length}`);
    } catch (err) { denied = err.code === '42501'; }
    if (!denied) throw new Error('Anon must have no direct profile table access');
  });

  await test('RLS Profiles: Stranger authenticated user cannot read Landowner private profile', async () => {
    const res = await asUser(STRANGER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM public.profiles WHERE id = '${LANDOWNER_ID}';`);
    });
    if (res.rows.length !== 0) {
      throw new Error(`Expected 0 rows for stranger querying landowner profile, got ${res.rows.length}`);
    }
  });

  await test('RLS Profiles: Owner can read own complete profile including phone number', async () => {
    const res = await asUser(LANDOWNER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM public.profiles WHERE id = '${LANDOWNER_ID}';`);
    });
    if (res.rows.length !== 1 || !res.rows[0].phone) {
      throw new Error('Owner should see their own complete profile with phone number');
    }
  });

  await test('Contractor Profile RLS: direct writes are denied and validated RPC edits remain self-scoped', async () => {
    let directEditDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
        `UPDATE public.contractor_profiles SET business_name = 'Direct write bypass' WHERE id = '${CONTRACTOR2_PENDING}';`
      ));
    } catch (err) { directEditDenied = err.code === '42501'; }
    if (!directEditDenied) throw new Error('Authenticated contractor directly updated a protected profile table');

    let verificationUpdateDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
        `UPDATE public.contractor_profiles SET verification_status = 'approved' WHERE id = '${CONTRACTOR2_PENDING}';`
      ));
    } catch (err) { verificationUpdateDenied = err.code === '42501'; }
    if (!verificationUpdateDenied) throw new Error('Contractor changed their admin-controlled verification status');

    let nonContractorDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.update_my_contractor_profile('Not a contractor', '', 0, ARRAY['masonry']);`
      ));
    } catch (err) { nonContractorDenied = err.code === '42501'; }
    if (!nonContractorDenied) throw new Error('A non-contractor updated a contractor profile');

    let adminUpdateDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.update_my_contractor_profile('Admin edit', '', 1, ARRAY['masonry']);`
      ));
    } catch (err) { adminUpdateDenied = err.code === '42501'; }
    if (!adminUpdateDenied) throw new Error('Admin used contractor self-service to update a contractor profile');

    const profileTimestampBefore = await client.query(`
      SELECT updated_at::text AS updated_at
      FROM public.contractor_profiles
      WHERE id = $1;
    `, [CONTRACTOR2_PENDING]);
    let invalidProfileDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
        `SELECT public.update_my_contractor_profile('X', '', 81, ARRAY['invalid']);`
      ));
    } catch (err) { invalidProfileDenied = err.code === '22023'; }
    if (!invalidProfileDenied) throw new Error('The contractor profile RPC accepted invalid editable fields');

    const updated = await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(`
      SELECT public.update_my_contractor_profile(
        $1, $2, $3, $4::text[]
      ) AS profile;
    `, [
      'Updated Pending Contractor',
      'Updated through the owner-scoped RPC.',
      7,
      ['masonry'],
    ]));
    const profile = updated.rows[0]?.profile;
    if (profile?.id !== CONTRACTOR2_PENDING
      || profile.business_name !== 'Updated Pending Contractor'
      || profile.bio !== 'Updated through the owner-scoped RPC.'
      || profile.years_of_experience !== 7
      || JSON.stringify(profile.specializations) !== JSON.stringify(['masonry'])
      || Object.prototype.hasOwnProperty.call(profile, 'verification_status')
      || Object.prototype.hasOwnProperty.call(profile, 'verification_notes')) {
      throw new Error('The contractor profile RPC returned unexpected data or exposed protected fields');
    }

    const persistedProfile = await client.query(`
      SELECT business_name, bio, years_of_experience, specializations,
        verification_status, verification_notes
      FROM public.contractor_profiles
      WHERE id = $1;
    `, [CONTRACTOR2_PENDING]);
    if (persistedProfile.rows[0]?.business_name !== 'Updated Pending Contractor'
      || persistedProfile.rows[0]?.verification_status !== 'pending'
      || persistedProfile.rows[0]?.verification_notes !== null) {
      throw new Error('The RPC changed protected verification data or failed to save the owner profile');
    }
    const updatedAtCheck = await client.query(`
      SELECT updated_at > $1::timestamptz AS advanced
      FROM public.contractor_profiles
      WHERE id = $2;
    `, [profileTimestampBefore.rows[0]?.updated_at, CONTRACTOR2_PENDING]);
    if (updatedAtCheck.rows[0]?.advanced !== true) {
      throw new Error('The contractor profile update RPC did not advance updated_at');
    }

    const pending = await client.query(
      `SELECT verification_status FROM public.contractor_profiles WHERE id = '${CONTRACTOR2_PENDING}';`
    );
    if (pending.rows[0]?.verification_status !== 'pending') throw new Error('Rejected verification edit changed the contractor status');
  });

  await test('View Security: contractor_public_directory runs with its safe projection privileges', async () => {
    const res = await client.query(`
      SELECT c.relname, c.reloptions, pg_catalog.pg_get_userbyid(c.relowner) AS owner
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'contractor_public_directory';
    `);
    if (res.rows.length !== 1) {
      throw new Error('View public.contractor_public_directory does not exist');
    }
    const reloptions = res.rows[0].reloptions || [];
    const hasSecInvoker = reloptions.some(opt => opt === 'security_invoker=true' || opt === 'security_invoker=on');
    const hasSecurityBarrier = reloptions.some(opt => opt === 'security_barrier=true' || opt === 'security_barrier=on');
    const apiRoles = ['anon', 'authenticated', 'service_role'];
    if (!hasSecInvoker || !hasSecurityBarrier || apiRoles.includes(res.rows[0].owner)) {
      throw new Error(
        `Unexpected contractor directory security options or owner: ${JSON.stringify(res.rows[0])}`
      );
    }
    const columns = await client.query(`
      SELECT array_agg(column_name::text ORDER BY ordinal_position) AS names
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'contractor_public_directory';
    `);
    const expectedColumns = [
      'id', 'business_name', 'bio', 'specializations', 'years_of_experience',
      'portfolio_items', 'city', 'avatar_url',
    ];
    if (columns.rows[0]?.names?.join(',') !== expectedColumns.join(',')) {
      throw new Error(`Unexpected contractor directory columns: ${JSON.stringify(columns.rows[0]?.names)}`);
    }
    const grants = await client.query(`
      SELECT has_table_privilege('anon', 'public.contractor_public_directory', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.contractor_public_directory', 'SELECT') AS authenticated_select,
        has_table_privilege('anon', 'public.contractor_profiles', 'SELECT') AS anon_profiles_select,
        has_table_privilege('anon', 'public.profiles', 'SELECT') AS anon_public_profiles_select,
        has_column_privilege('authenticated', 'public.contractor_profiles', 'verification_notes', 'SELECT') AS auth_private_column_select;
    `);
    if (grants.rows[0].anon_select || !grants.rows[0].authenticated_select
      || grants.rows[0].anon_profiles_select || grants.rows[0].anon_public_profiles_select
      || grants.rows[0].auth_private_column_select) {
      throw new Error(`Unexpected contractor directory or base-table grants: ${JSON.stringify(grants.rows[0])}`);
    }
  });

  await test('Public Contractor Profile RPC: invoker wrapper returns only approved directory fields', async () => {
    const approved = await asUser(null, 'anon', () => client.query(
      'SELECT public.get_public_contractor_profile($1) AS profile;',
      [CONTRACTOR1_APPROVED]
    ));
    const profile = approved.rows[0]?.profile;
    const expectedFields = [
      'id', 'business_name', 'bio', 'specializations',
      'years_of_experience', 'portfolio_items', 'city', 'avatar_url',
    ];
    if (!profile || Object.keys(profile).sort().join(',') !== expectedFields.sort().join(',')) {
      throw new Error('The public contractor lookup returned an unexpected or unsafe field projection');
    }

    const pending = await asUser(null, 'anon', () => client.query(
      'SELECT public.get_public_contractor_profile($1) AS profile;',
      [CONTRACTOR2_PENDING]
    ));
    if (pending.rows[0]?.profile !== null) {
      throw new Error('The public contractor lookup exposed a non-approved profile');
    }
    const rejected = await asUser(null, 'anon', () => client.query(
      'SELECT public.get_public_contractor_profile($1) AS profile;',
      [CONTRACTOR4_REJECTED]
    ));
    if (rejected.rows[0]?.profile !== null) {
      throw new Error('The public contractor lookup exposed a rejected profile');
    }
  });

  await test('Profiles Privacy: anon is denied the authenticated-only contractor directory view', async () => {
    let denied = false;
    try {
      const res = await asUser(null, 'anon', () => client.query(`SELECT * FROM public.contractor_public_directory;`));
      if (res.rows.length !== 0) throw new Error(`Expected 0 rows for anon in contractor_public_directory, got ${res.rows.length}`);
    } catch (err) { denied = err.code === '42501'; }
    if (!denied) throw new Error('Anon must be denied SELECT on the authenticated contractor directory view');
  });

  await test('Profiles Privacy: landowners see only approved public directory fields', async () => {
    const { rows, helperMismatches } = await asUser(LANDOWNER_ID, 'authenticated', async () => {
      const directory = await client.query(`SELECT * FROM public.contractor_public_directory;`);
      const mismatches = await client.query(`
        SELECT directory.id
        FROM public.contractor_public_directory AS directory
        WHERE directory.city IS DISTINCT FROM
            public.get_public_contractor_profile(directory.id)->>'city'
          OR directory.avatar_url IS DISTINCT FROM
            public.get_public_contractor_profile(directory.id)->>'avatar_url';
      `);
      return { rows: directory.rows, helperMismatches: mismatches.rows };
    });
    if (rows.length < 1) {
      throw new Error('Expected at least 1 approved contractor in public directory for authenticated user');
    }
    if (helperMismatches.length !== 0) {
      throw new Error('Directory city/avatar fields do not match the approved-profile RPC projection');
    }
    for (const c of rows) {
      const expectedFields = [
        'id', 'business_name', 'bio', 'specializations', 'years_of_experience',
        'portfolio_items', 'city', 'avatar_url',
      ];
      if (Object.keys(c).sort().join(',') !== expectedFields.sort().join(',')) {
        throw new Error(`Unexpected contractor directory fields: ${Object.keys(c).join(',')}`);
      }
      if (c.id === CONTRACTOR2_PENDING) throw new Error('Pending contractor visible in public directory');
      if (c.id === CONTRACTOR4_REJECTED) throw new Error('Rejected contractor visible in public directory');
    }
    if (!rows.some((contractor) => contractor.id === CONTRACTOR1_APPROVED)) {
      throw new Error('Approved contractor is missing from the landowner directory');
    }
  });

  await test('Profiles Privacy: direct contractor profile reads deny private verification fields', async () => {
    let privateReadDenied = false;
    try {
      await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
        `SELECT verification_notes, verified_at, verified_by FROM public.contractor_profiles WHERE id = '${CONTRACTOR1_APPROVED}';`
      ));
    } catch (err) { privateReadDenied = err.code === '42501'; }
    if (!privateReadDenied) throw new Error('Authenticated contractor could read private verification fields');

    let landownerReadDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT verification_notes, verified_at, verified_by FROM public.contractor_profiles WHERE id = '${CONTRACTOR1_APPROVED}';`
      ));
    } catch (err) { landownerReadDenied = err.code === '42501'; }
    if (!landownerReadDenied) throw new Error('Landowner could read private contractor verification fields');

    const safeProfile = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      `SELECT id, business_name, verification_status FROM public.contractor_profiles WHERE id = '${CONTRACTOR1_APPROVED}';`
    ));
    if (safeProfile.rows.length !== 1) throw new Error('Approved contractor safe fields should remain available');
  });

  await test('Profiles Privacy: protected profile RPCs enforce self and administrator access', async () => {
    const selfProfile = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT public.get_my_contractor_profile() AS profile;`
    ));
    const selfProfileData = selfProfile.rows[0]?.profile;
    const expectedSelfProfileFields = [
      'bio',
      'business_name',
      'id',
      'portfolio_items',
      'specializations',
      'verification_notes',
      'verification_status',
      'years_of_experience',
    ];
    if (selfProfileData?.id !== CONTRACTOR1_APPROVED) {
      throw new Error('Contractor self-profile RPC returned the wrong profile');
    }
    if (Object.keys(selfProfileData).sort().join(',')
      !== expectedSelfProfileFields.sort().join(',')
      || selfProfileData.verification_status !== 'approved'
      || selfProfileData.verification_notes !== null) {
      throw new Error('Contractor self-profile RPC returned fields outside its approved projection');
    }
    const otherSelfProfile = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(
      `SELECT public.get_my_contractor_profile() AS profile;`
    ));
    if (otherSelfProfile.rows[0]?.profile?.id !== CONTRACTOR3_APPROVED) {
      throw new Error('Contractor self-profile RPC returned another contractor profile');
    }
    const pendingSelfProfile = await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
      `SELECT public.get_my_contractor_profile() AS profile;`
    ));
    if (pendingSelfProfile.rows[0]?.profile?.verification_status !== 'pending'
      || pendingSelfProfile.rows[0]?.profile?.verification_notes !== null) {
      throw new Error('Pending contractor received verification notes or an incorrect status');
    }
    const missingSelfProfile = await asUser(CONTRACTOR5_NO_PROFILE, 'authenticated', () => client.query(
      `SELECT public.get_my_contractor_profile() AS profile;`
    ));
    if (missingSelfProfile.rows[0]?.profile !== null) {
      throw new Error('Contractor without a contractor profile should receive NULL');
    }
    let anonymousDenied = false;
    try {
      await asUser(null, 'anon', () => client.query(
        `SELECT public.get_my_contractor_profile();`
      ));
    } catch (err) { anonymousDenied = err.code === '42501'; }
    if (!anonymousDenied) throw new Error('Anonymous role executed the contractor self-profile RPC');
    let nonContractorDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.get_my_contractor_profile();`
      ));
    } catch (err) { nonContractorDenied = err.code === '42501'; }
    if (!nonContractorDenied) throw new Error('Non-contractor accessed the contractor self-profile RPC');
    let adminDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.get_my_contractor_profile();`
      ));
    } catch (err) { adminDenied = err.code === '42501'; }
    if (!adminDenied) throw new Error('Admin accessed the contractor self-profile RPC');

    const pending = await asUser(ADMIN_ID, 'authenticated', () => client.query(
      `SELECT public.admin_get_pending_verifications() AS verification;`
    ));
    if (!pending.rows.some((row) => row.verification?.id === CONTRACTOR2_PENDING)) {
      throw new Error('Admin verification RPC did not return the pending contractor');
    }
    let nonAdminDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.admin_get_pending_verifications();`
      ));
    } catch (err) { nonAdminDenied = err.code === '42501'; }
    if (!nonAdminDenied) throw new Error('Non-admin accessed the verification queue RPC');

    const adminDirectory = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_list_users(
        '',
        'contractor',
        'approved',
        1,
        20
      ) AS result;
    `));
    const directory = adminDirectory.rows[0].result;
    if (!directory?.users || !Array.isArray(directory.users)) {
      throw new Error('Admin user-directory RPC did not return the expected JSON shape');
    }
    if (!directory.users.some((user) => user.id === CONTRACTOR1_APPROVED)
        || directory.users.some((user) => user.verification_status !== 'approved')) {
      throw new Error('Admin contractor directory filter returned unexpected users');
    }

    const searched = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_list_users(
        '${CONTRACTOR1_APPROVED}',
        NULL,
        NULL,
        1,
        20
      ) AS result;
    `));
    if (!searched.rows[0].result?.users?.some((user) => user.id === CONTRACTOR1_APPROVED)) {
      throw new Error('Admin user-directory ID search did not find the expected user');
    }

    let directoryDeniedForLandowner = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        SELECT public.admin_list_users('', NULL, NULL, 1, 20);
      `));
    } catch (err) { directoryDeniedForLandowner = err.code === '42501'; }
    if (!directoryDeniedForLandowner) throw new Error('Non-admin accessed the Admin user-directory RPC');

    let directoryDeniedForAnon = false;
    try {
      await asUser(null, 'anon', () => client.query(`
        SELECT public.admin_list_users('', NULL, NULL, 1, 20);
      `));
    } catch (err) { directoryDeniedForAnon = err.code === '42501'; }
    if (!directoryDeniedForAnon) throw new Error('Anonymous caller accessed the Admin user-directory RPC');

    const adminUserDetail = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_get_user_by_id('${CONTRACTOR1_APPROVED}') AS result;
    `));
    if (!adminUserDetail.rows[0].result?.email
        || adminUserDetail.rows[0].result?.id !== CONTRACTOR1_APPROVED
        || !Object.prototype.hasOwnProperty.call(adminUserDetail.rows[0].result, 'contractor_profiles')) {
      throw new Error('Admin user-detail RPC did not return the approved safe detail shape');
    }

    const adminProfile = await asUser(ADMIN_ID, 'authenticated', () => client.query(
      `SELECT public.admin_get_user_by_id('${CONTRACTOR1_APPROVED}') AS profile;`
    ));
    if (adminProfile.rows[0].profile?.contractor_profiles?.id !== CONTRACTOR1_APPROVED) {
      throw new Error('Admin user-detail RPC did not return the contractor profile');
    }
    let userDetailDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.admin_get_user_by_id('${CONTRACTOR1_APPROVED}');`
      ));
    } catch (err) { userDetailDenied = err.code === '42501'; }
    if (!userDetailDenied) throw new Error('Non-admin accessed private user detail RPC');
  });

  await test('Admin dashboard metrics: persisted counts, empty reports, safe activity, and role authorization', async () => {
    const adminMetrics = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_get_dashboard_metrics() AS result;
    `));
    const result = adminMetrics.rows[0].result;
    if (!result?.counts || !Array.isArray(result.recentActivity)) {
      throw new Error('Admin dashboard metrics RPC returned an invalid response shape');
    }

    const actualCounts = await client.query(`
      SELECT
        (SELECT pg_catalog.count(*) FROM public.profiles) AS total_users,
        (SELECT pg_catalog.count(*) FROM public.profiles WHERE role = 'landowner') AS total_landowners,
        (SELECT pg_catalog.count(*) FROM public.contractor_profiles) AS total_contractors,
        (SELECT pg_catalog.count(*) FROM public.contractor_profiles WHERE verification_status = 'pending') AS pending_verifications,
        (SELECT pg_catalog.count(*) FROM public.contractor_profiles WHERE verification_status = 'approved') AS approved_contractors,
        (SELECT pg_catalog.count(*) FROM public.contractor_profiles WHERE verification_status = 'rejected') AS rejected_verifications,
        (SELECT pg_catalog.count(*) FROM public.projects) AS total_projects,
        (SELECT pg_catalog.count(*) FROM public.projects WHERE status = 'open_for_proposals') AS open_projects,
        (SELECT pg_catalog.count(*) FROM public.projects WHERE status = 'in_progress') AS projects_in_progress,
        (SELECT pg_catalog.count(*) FROM public.projects WHERE status = 'completed') AS completed_projects,
        (SELECT pg_catalog.count(*) FROM public.reports WHERE status = 'pending') AS pending_reports,
        (SELECT pg_catalog.count(*) FROM public.reports WHERE status = 'investigating') AS investigating_reports,
        (SELECT pg_catalog.count(*) FROM public.reports WHERE status = 'resolved') AS resolved_reports,
        (SELECT pg_catalog.count(*) FROM public.reports WHERE status = 'dismissed') AS dismissed_reports,
        (SELECT pg_catalog.count(*) FROM public.reports) AS total_reports;
    `);
    const expectedMetrics = {
      totalUsers: 'total_users',
      totalLandowners: 'total_landowners',
      totalContractors: 'total_contractors',
      pendingVerifications: 'pending_verifications',
      approvedContractors: 'approved_contractors',
      rejectedVerifications: 'rejected_verifications',
      totalProjects: 'total_projects',
      openProjects: 'open_projects',
      projectsInProgress: 'projects_in_progress',
      completedProjects: 'completed_projects',
      pendingReports: 'pending_reports',
      investigatingReports: 'investigating_reports',
      resolvedReports: 'resolved_reports',
      dismissedReports: 'dismissed_reports',
    };
    for (const [metric, column] of Object.entries(expectedMetrics)) {
      if (result.counts[metric] !== Number(actualCounts.rows[0][column])) {
        throw new Error(`Dashboard metric ${metric} did not match persisted records`);
      }
    }
    if (Number(actualCounts.rows[0].total_reports) === 0
        && Object.keys(expectedMetrics)
          .filter((metric) => metric.endsWith('Reports'))
          .some((metric) => result.counts[metric] !== 0)) {
      throw new Error('Empty report data was not represented by zero status counts');
    }

    for (const activity of result.recentActivity) {
      const keys = Object.keys(activity).sort();
      if (JSON.stringify(keys) !== JSON.stringify(['action', 'actorName', 'createdAt'].sort())
          || !['ADMIN_VERIFY_CONTRACTOR', 'ADMIN_RESOLVE_REPORT'].includes(activity.action)) {
        throw new Error('Dashboard activity exposed unapproved audit fields or action types');
      }
    }

    for (const caller of [
      { uid: null, role: 'anon', label: 'anonymous' },
      { uid: LANDOWNER_ID, role: 'authenticated', label: 'landowner' },
      { uid: CONTRACTOR1_APPROVED, role: 'authenticated', label: 'contractor' },
    ]) {
      let denied = false;
      try {
        await asUser(caller.uid, caller.role, () => client.query(
          'SELECT public.admin_get_dashboard_metrics();'
        ));
      } catch (err) { denied = err.code === '42501'; }
      if (!denied) throw new Error(`${caller.label} accessed the Admin dashboard metrics RPC`);
    }
  });

  await test('Reports RLS: reporters see their own records, admins manage all, and other users see none', async () => {
    const reportProjectId = 'a2000000-0000-0000-0000-000000000001';
    const reportPackageId = 'a3000000-0000-0000-0000-000000000001';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
      VALUES ('${reportProjectId}', '${LANDOWNER_ID}', 'Report test project', 'Report test project description',
        'Cairo', 120, 'concrete_skeleton', 'open_for_proposals')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status
      ) VALUES (
        '${reportPackageId}', '${reportProjectId}', 'Report test package', 'masonry', 'Description',
        'Scope', 10000, 7, 'open'
      )
      ON CONFLICT (id) DO NOTHING;
    `);
    const inserted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
      VALUES ('${CONTRACTOR1_APPROVED}', 'project', '${reportProjectId}', 'Security test report')
      RETURNING id;
    `));
    const reportId = inserted.rows[0].id;

    const ownReport = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT id FROM public.reports WHERE id = '${reportId}';`
    ));
    const otherUserReports = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.reports WHERE id = '${reportId}';`
    ));
    const adminReports = await asUser(ADMIN_ID, 'authenticated', () => client.query(
      `SELECT id FROM public.reports WHERE id = '${reportId}';`
    ));
    if (ownReport.rows.length !== 1 || otherUserReports.rows.length !== 0 || adminReports.rows.length !== 1) {
      throw new Error('Report row visibility did not follow reporter/admin RLS boundaries');
    }

    const resolved = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.resolve_admin_report(
        '${reportId}',
        'resolved',
        'Reviewed by administrator'
      ) AS result;
    `));
    if (resolved.rows[0].result?.status !== 'resolved') {
      throw new Error('Admin could not resolve a report through the RPC');
    }

    let directAdminUpdateDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        UPDATE public.reports
        SET status = 'dismissed', admin_notes = 'Direct bypass attempt'
        WHERE id = '${reportId}'
        RETURNING id;
      `));
    } catch (err) { directAdminUpdateDenied = err.code === '42501'; }
    if (!directAdminUpdateDenied) throw new Error('Admin retained direct report UPDATE privileges');

    let unauthorizedUpdateDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        UPDATE public.reports SET status = 'resolved' WHERE id = '${reportId}' RETURNING id;
      `));
    } catch (err) { unauthorizedUpdateDenied = err.code === '42501'; }
    if (!unauthorizedUpdateDenied) throw new Error('Non-admin updated another user’s report');
    await client.query(`DELETE FROM public.reports WHERE id = '${reportId}';`);
    await client.query(`DELETE FROM public.projects WHERE id = '${reportProjectId}';`);
  });

  await test('Reports Validation: target access, type, and reason are validated on insert', async () => {
    const reportProjectId = 'a2000000-0000-0000-0000-000000000001';
    const reportPackageId = 'a3000000-0000-0000-0000-000000000001';
    const reviewId = 'a1000000-0000-0000-0000-000000000001';
    const hiddenReviewId = 'a1000000-0000-0000-0000-000000000006';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
      VALUES ('${reportProjectId}', '${LANDOWNER_ID}', 'Report validation project', 'Report validation description',
        'Cairo', 120, 'concrete_skeleton', 'open_for_proposals')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status
      ) VALUES (
        '${reportPackageId}', '${reportProjectId}', 'Report validation package', 'masonry', 'Description',
        'Scope', 10000, 7, 'open'
      )
      ON CONFLICT (id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO public.reviews (
        id, package_id, reviewer_id, contractor_id, rating_overall, comment, is_verified_completion, status
      ) VALUES (
        '${reviewId}', '${PKG1_ID}', '${LANDOWNER_ID}', '${CONTRACTOR3_APPROVED}', 5,
        'Report validation fixture', TRUE, 'published'
      )
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.reviews (
        id, package_id, reviewer_id, contractor_id, rating_overall, comment, is_verified_completion, status
      ) VALUES (
        '${hiddenReviewId}', '22222222-2222-2222-2222-222222222222', '${LANDOWNER_ID}', '${CONTRACTOR3_APPROVED}', 4,
        'Hidden report validation fixture', TRUE, 'hidden'
      )
      ON CONFLICT (id) DO NOTHING;
    `);

    const validReports = [
      { actor: CONTRACTOR1_APPROVED, type: 'project', target: reportProjectId },
      { actor: LANDOWNER_ID, type: 'proposal', target: PROP1_APPROVED },
      { actor: LANDOWNER_ID, type: 'contractor', target: CONTRACTOR1_APPROVED },
      { actor: CONTRACTOR1_APPROVED, type: 'review', target: reviewId },
    ];
    for (const report of validReports) {
      const inserted = await asUser(report.actor, 'authenticated', () => client.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${report.actor}', '${report.type}', '${report.target}', 'Valid report reason')
        RETURNING id, reason, status;
      `));
      if (inserted.rows[0]?.status !== 'pending' || inserted.rows[0]?.reason !== 'Valid report reason') {
        throw new Error(`Valid ${report.type} report did not preserve the pending report contract`);
      }
    }

    const invalidReports = [
      { actor: LANDOWNER_ID, type: 'project', target: PROJECT_ID, code: 'BM003', label: 'own project' },
      { actor: LANDOWNER_ID, type: 'user', target: LANDOWNER_ID, code: 'BM003', label: 'own user profile' },
      { actor: CONTRACTOR1_APPROVED, type: 'contractor', target: CONTRACTOR2_PENDING, code: 'BM003', label: 'pending contractor' },
      { actor: CONTRACTOR1_APPROVED, type: 'contractor', target: PROJECT_ID, code: 'BM003', label: 'mismatched target type' },
      { actor: CONTRACTOR1_APPROVED, type: 'review', target: hiddenReviewId, code: 'BM003', label: 'unpublished review' },
      { actor: CONTRACTOR1_APPROVED, type: 'project', target: reportProjectId, code: 'BM004', reason: '   \t  ', label: 'blank reason' },
    ];
    for (const report of invalidReports) {
      let actualCode = null;
      try {
        await asUser(report.actor, 'authenticated', () => client.query(`
          INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
          VALUES ('${report.actor}', '${report.type}', '${report.target}', '${report.reason || 'Invalid report reason'}');
        `));
      } catch (err) { actualCode = err.code; }
      if (actualCode !== report.code) {
        throw new Error(`${report.label} should fail with ${report.code}, got ${actualCode || 'no error'}`);
      }
    }

    await client.query(`
      DELETE FROM public.reports WHERE reason = 'Valid report reason';
      DELETE FROM public.reviews WHERE id IN ('${reviewId}', '${hiddenReviewId}');
      DELETE FROM public.projects WHERE id = '${reportProjectId}';
    `);
  });

  await test('Reports Duplicate Policy: per-reporter active targets, terminal resubmission, and concurrent inserts', async () => {
    const projectIds = [
      'c2000000-0000-0000-0000-000000000001',
      'c2000000-0000-0000-0000-000000000002',
      'c2000000-0000-0000-0000-000000000003',
    ];
    const packageIds = [
      'c3000000-0000-0000-0000-000000000001',
      'c3000000-0000-0000-0000-000000000002',
      'c3000000-0000-0000-0000-000000000003',
    ];
    const reporterIds = [CONTRACTOR1_APPROVED, CONTRACTOR3_APPROVED];
    const previousNotifications = await client.query(`
      SELECT id
      FROM public.notifications
      WHERE type = 'report_resolved' AND user_id = ANY($1::uuid[]);
    `, [reporterIds]);
    const previousNotificationIds = previousNotifications.rows.map((row) => row.id);
    const reportIds = [];

    const insertReport = async (reporterId, projectId, reason) => {
      const inserted = await asUser(reporterId, 'authenticated', () => client.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${reporterId}', 'project', '${projectId}', '${reason}')
        RETURNING id;
      `));
      const reportId = inserted.rows[0]?.id;
      if (!reportId) throw new Error('Report insert did not return its persisted id');
      reportIds.push(reportId);
      return reportId;
    };

    const expectActiveDuplicate = async (reporterId, projectId) => {
      let actualCode = null;
      try {
        await insertReport(reporterId, projectId, 'Repeated active report');
      } catch (err) { actualCode = err.code; }
      if (actualCode !== 'BM006') {
        throw new Error(`Expected active duplicate to fail with BM006, got ${actualCode || 'no error'}`);
      }
    };

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    let clientAConnected = false;
    let clientBConnected = false;
    try {
      await client.query(`
        INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
        VALUES
          ('${projectIds[0]}', '${LANDOWNER_ID}', 'Duplicate policy A', 'Duplicate policy fixture', 'Cairo', 120, 'concrete_skeleton', 'open_for_proposals'),
          ('${projectIds[1]}', '${LANDOWNER_ID}', 'Duplicate policy B', 'Duplicate policy fixture', 'Cairo', 120, 'concrete_skeleton', 'open_for_proposals'),
          ('${projectIds[2]}', '${LANDOWNER_ID}', 'Duplicate policy C', 'Duplicate policy fixture', 'Cairo', 120, 'concrete_skeleton', 'open_for_proposals');
      `);
      await client.query(`
        INSERT INTO public.project_packages (
          id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status
        ) VALUES
          ('${packageIds[0]}', '${projectIds[0]}', 'Duplicate policy package A', 'masonry', 'Fixture', 'Fixture', 10000, 7, 'open'),
          ('${packageIds[1]}', '${projectIds[1]}', 'Duplicate policy package B', 'masonry', 'Fixture', 'Fixture', 10000, 7, 'open'),
          ('${packageIds[2]}', '${projectIds[2]}', 'Duplicate policy package C', 'masonry', 'Fixture', 'Fixture', 10000, 7, 'open');
      `);

      const pendingReportId = await insertReport(CONTRACTOR1_APPROVED, projectIds[0], 'Initial active report');
      await expectActiveDuplicate(CONTRACTOR1_APPROVED, projectIds[0]);

      await insertReport(CONTRACTOR1_APPROVED, projectIds[1], 'Different target is allowed');
      await insertReport(CONTRACTOR3_APPROVED, projectIds[0], 'Different reporter is allowed');

      const investigation = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${pendingReportId}', 'investigating', 'Review started') AS result;
      `));
      if (investigation.rows[0].result?.status !== 'investigating') {
        throw new Error('Admin could not move the report to investigating');
      }
      await expectActiveDuplicate(CONTRACTOR1_APPROVED, projectIds[0]);

      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${pendingReportId}', 'resolved', 'Review completed');
      `));
      await insertReport(CONTRACTOR1_APPROVED, projectIds[0], 'New report after resolution');

      const dismissibleReportId = reportIds[1];
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${dismissibleReportId}', 'dismissed', 'Reviewed and dismissed');
      `));
      await insertReport(CONTRACTOR1_APPROVED, projectIds[1], 'New report after dismissal');

      await clientA.connect();
      clientAConnected = true;
      await clientB.connect();
      clientBConnected = true;
      await beginAsUserTransaction(clientA, CONTRACTOR1_APPROVED);
      await beginAsUserTransaction(clientB, CONTRACTOR1_APPROVED);
      const pidA = (await clientA.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pidB = (await clientB.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const firstConcurrentInsert = await clientA.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${CONTRACTOR1_APPROVED}', 'project', '${projectIds[2]}', 'Concurrent first report')
        RETURNING id;
      `);
      reportIds.push(firstConcurrentInsert.rows[0].id);

      let secondInsertSettled = false;
      const secondConcurrentInsert = clientB.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${CONTRACTOR1_APPROVED}', 'project', '${projectIds[2]}', 'Concurrent duplicate report')
        RETURNING id;
      `).then((result) => {
        secondInsertSettled = true;
        return { status: 'fulfilled', result };
      }).catch((error) => {
        secondInsertSettled = true;
        return { status: 'rejected', error };
      });

      await waitForLockBlocker(client, pidB, pidA, () => secondInsertSettled, 'Concurrent duplicate report');
      await clientA.query('COMMIT;');
      const secondResult = await secondConcurrentInsert;
      if (secondResult.status !== 'rejected' || secondResult.error?.code !== 'BM006') {
        throw new Error('Concurrent duplicate report was not rejected after the first insert committed');
      }
      await clientB.query('ROLLBACK;');

      const concurrentCount = await client.query(`
        SELECT pg_catalog.count(*)::int AS count
        FROM public.reports
        WHERE reporter_id = '${CONTRACTOR1_APPROVED}'
          AND reported_type = 'project'
          AND reported_id = '${projectIds[2]}'
          AND status IN ('pending', 'investigating');
      `);
      if (concurrentCount.rows[0].count !== 1) {
        throw new Error('Concurrent duplicate submissions did not leave exactly one active report');
      }
    } finally {
      if (clientAConnected) {
        await clientA.query('ROLLBACK;').catch(() => {});
        await clientA.end().catch(() => {});
      }
      if (clientBConnected) {
        await clientB.query('ROLLBACK;').catch(() => {});
        await clientB.end().catch(() => {});
      }
      if (reportIds.length > 0) {
        await client.query(
          "DELETE FROM public.audit_logs WHERE entity_type = 'reports' AND entity_id = ANY($1::uuid[]);",
          [reportIds],
        );
        await client.query('DELETE FROM public.reports WHERE id = ANY($1::uuid[]);', [reportIds]);
      }
      await client.query(`
        DELETE FROM public.notifications
        WHERE type = 'report_resolved'
          AND user_id = ANY($1::uuid[])
          AND NOT (id = ANY($2::uuid[]));
      `, [reporterIds, previousNotificationIds]);
      await client.query('DELETE FROM public.project_packages WHERE id = ANY($1::uuid[]);', [packageIds]);
      await client.query('DELETE FROM public.projects WHERE id = ANY($1::uuid[]);', [projectIds]);
    }
  });

  await test('Report Resolution RPC: authorization, state machine, audit, and notifications', async () => {
    let rpcReportId;
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
      VALUES ('b2000000-0000-0000-0000-000000000001', '${LANDOWNER_ID}', 'RPC report project',
        'RPC report project description', 'Cairo', 120, 'concrete_skeleton', 'open_for_proposals')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status
      ) VALUES (
        'b3000000-0000-0000-0000-000000000001',
        'b2000000-0000-0000-0000-000000000001',
        'RPC report package', 'masonry', 'Description', 'Scope', 10000, 7, 'open'
      )
      ON CONFLICT (id) DO NOTHING;
    `);
    try {
      const inserted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${CONTRACTOR1_APPROVED}', 'project',
          'b2000000-0000-0000-0000-000000000001', 'RPC resolution test')
        RETURNING id;
      `));
      rpcReportId = inserted.rows[0].id;
    } catch (err) {
      throw new Error(`RPC report fixture insert failed: ${err.message} code=${err.code}`);
    }

    let anonDenied = false;
    try {
      await asUser(null, 'anon', () => client.query(`
        SELECT public.resolve_admin_report('${rpcReportId}', 'resolved', 'Anon attempt');
      `));
    } catch (err) { anonDenied = err.code === '42501'; }
    if (!anonDenied) throw new Error('Anon resolved a report');

    let nonAdminDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${rpcReportId}', 'resolved', 'Landowner attempt');
      `));
    } catch (err) { nonAdminDenied = err.code === '42501'; }
    if (!nonAdminDenied) throw new Error('Non-admin resolved a report');

    let investigation;
    try {
      investigation = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${rpcReportId}', 'investigating', 'Under review') AS result;
      `));
    } catch (err) {
      throw new Error(`RPC investigation failed: ${err.message} code=${err.code}`);
    }
    if (investigation.rows[0].result?.status !== 'investigating') {
      throw new Error('Pending report did not transition to investigating');
    }

    let invalidFromInvestigating = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${rpcReportId}', 'investigating', 'Repeated state') AS result;
      `));
    } catch (err) { invalidFromInvestigating = err.code === 'BM005'; }
    if (!invalidFromInvestigating) throw new Error('Repeated investigating transition was accepted');

    const beforeAudit = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE entity_type = 'reports' AND entity_id = '${rpcReportId}';
    `);
    const beforeNotification = await client.query(`
      SELECT count(*)::int AS count
      FROM public.notifications
      WHERE user_id = '${CONTRACTOR1_APPROVED}' AND type = 'report_resolved';
    `);

    const resolution = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.resolve_admin_report(
        '${rpcReportId}',
        'resolved',
        'Reviewed and resolved'
      ) AS result;
    `));
    if (resolution.rows[0].result?.status !== 'resolved') {
      throw new Error('Admin could not resolve an investigating report');
    }

    const dashboardActivity = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_get_dashboard_metrics() AS result;
    `));
    const reportActivity = dashboardActivity.rows[0].result?.recentActivity?.find(
      (activity) => activity.action === 'ADMIN_RESOLVE_REPORT',
    );
    if (!reportActivity
        || JSON.stringify(Object.keys(reportActivity).sort())
          !== JSON.stringify(['action', 'actorName', 'createdAt'].sort())) {
      throw new Error('Dashboard did not expose a safe activity entry for the persisted report audit event');
    }

    const afterAudit = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE entity_type = 'reports' AND entity_id = '${rpcReportId}';
    `);
    const afterNotification = await client.query(`
      SELECT count(*)::int AS count
      FROM public.notifications
      WHERE user_id = '${CONTRACTOR1_APPROVED}' AND type = 'report_resolved';
    `);
    if (afterAudit.rows[0].count !== beforeAudit.rows[0].count + 1) {
      throw new Error('Successful report resolution did not create exactly one incremental audit event');
    }
    if (afterNotification.rows[0].count !== beforeNotification.rows[0].count + 1) {
      throw new Error('Successful report resolution did not create exactly one reporter notification');
    }

    let repeatedTerminal = false;
    let auditBeforeRepeat = null;
    let notificationBeforeRepeat = null;
    try {
      auditBeforeRepeat = (await client.query(`
        SELECT count(*)::int AS count FROM public.audit_logs
        WHERE entity_type = 'reports' AND entity_id = '${rpcReportId}';
      `)).rows[0].count;
      notificationBeforeRepeat = (await client.query(`
        SELECT count(*)::int AS count FROM public.notifications
        WHERE user_id = '${CONTRACTOR1_APPROVED}' AND type = 'report_resolved';
      `)).rows[0].count;
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.resolve_admin_report('${rpcReportId}', 'dismissed', 'Repeated attempt');
      `));
    } catch (err) { repeatedTerminal = err.code === 'BM005'; }
    if (!repeatedTerminal) throw new Error('Repeated terminal report transition was accepted');

    const auditAfterRepeat = (await client.query(`
      SELECT count(*)::int AS count FROM public.audit_logs
      WHERE entity_type = 'reports' AND entity_id = '${rpcReportId}';
    `)).rows[0].count;
    const notificationAfterRepeat = (await client.query(`
      SELECT count(*)::int AS count FROM public.notifications
      WHERE user_id = '${CONTRACTOR1_APPROVED}' AND type = 'report_resolved';
    `)).rows[0].count;
    if (auditAfterRepeat !== auditBeforeRepeat || notificationAfterRepeat !== notificationBeforeRepeat) {
      throw new Error('Rejected repeated resolution created partial audit or notification records');
    }

    await client.query(`
      DELETE FROM public.reports WHERE id = '${rpcReportId}';
      DELETE FROM public.project_packages WHERE id = 'b3000000-0000-0000-0000-000000000001';
      DELETE FROM public.projects WHERE id = 'b2000000-0000-0000-0000-000000000001';
    `);
  });

  await test('Report Resolution RPC: concurrent Admin decisions serialize and duplicate terminal outcomes are rejected', async () => {
    let concurrentReportId;
    const concurrentProjectId = 'b5000000-0000-0000-0000-000000000001';
    const concurrentPackageId = 'b6000000-0000-0000-0000-000000000001';
    await client.query(`
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, construction_type, status)
      VALUES ('${concurrentProjectId}', '${LANDOWNER_ID}', 'Concurrent report project',
        'Concurrent report project description', 'Cairo', 120, 'concrete_skeleton', 'open_for_proposals')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status
      ) VALUES (
        '${concurrentPackageId}', '${concurrentProjectId}', 'Concurrent report package', 'masonry',
        'Description', 'Scope', 10000, 7, 'open'
      )
      ON CONFLICT (id) DO NOTHING;
    `);
    try {
      const inserted = await asUser(CONTRACTOR3_APPROVED, 'authenticated', () => client.query(`
        INSERT INTO public.reports (reporter_id, reported_type, reported_id, reason)
        VALUES ('${CONTRACTOR3_APPROVED}', 'project',
          '${concurrentProjectId}', 'Concurrent resolution test')
        RETURNING id;
      `));
      concurrentReportId = inserted.rows[0].id;
    } catch (err) {
      throw new Error(`Concurrent report fixture insert failed: ${err.message} code=${err.code}`);
    }

    const clientA = new Client({
      host: '127.0.0.1',
      port: TEST_PORT,
      user: 'postgres',
      database: DB_NAME,
    });
    const clientB = new Client({
      host: '127.0.0.1',
      port: TEST_PORT,
      user: 'postgres',
      database: DB_NAME,
    });
    await clientA.connect();
    await clientB.connect();
    let bSettled = false;
    try {
      await beginAsUserTransaction(clientA, ADMIN_ID);
      await beginAsUserTransaction(clientB, ADMIN_ID);
      const pidA = (await clientA.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pidB = (await clientB.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;

      const taskA = clientA.query(`
        SELECT public.resolve_admin_report(
          '${concurrentReportId}', 'resolved', 'First concurrent decision'
        ) AS result;
      `);
      try {
        await taskA;
      } catch (err) {
        throw new Error(`Concurrent RPC first decision failed: ${err.message} code=${err.code}`);
      }

      const taskB = clientB.query(`
        SELECT public.resolve_admin_report(
          '${concurrentReportId}', 'dismissed', 'Second concurrent decision'
        ) AS result;
      `).then((result) => {
        bSettled = true;
        return { status: 'fulfilled', result };
      }).catch((error) => {
        bSettled = true;
        return { status: 'rejected', error };
      });

      await waitForLockBlocker(client, pidB, pidA, () => bSettled,
        'Concurrent report resolution');
      await clientA.query('COMMIT');
      const bResult = await taskB;
      if (bResult.status !== 'rejected' || bResult.error?.code !== 'BM005') {
        throw new Error('Second concurrent report decision was not rejected after the first committed');
      }
      await clientB.query('ROLLBACK');

      const finalReport = await client.query(`
        SELECT status, resolved_by, resolved_at
        FROM public.reports
        WHERE id = '${concurrentReportId}';
      `);
      if (finalReport.rows[0]?.status !== 'resolved'
          || finalReport.rows[0]?.resolved_by !== ADMIN_ID
          || finalReport.rows[0]?.resolved_at === null) {
        throw new Error('Concurrent report decisions did not preserve the first committed outcome');
      }

      const auditCount = (await client.query(`
        SELECT count(*)::int AS count
        FROM public.audit_logs
        WHERE entity_type = 'reports' AND entity_id = '${concurrentReportId}';
      `)).rows[0].count;
      const notificationCount = (await client.query(`
        SELECT count(*)::int AS count
        FROM public.notifications
        WHERE user_id = '${CONTRACTOR3_APPROVED}' AND type = 'report_resolved';
      `)).rows[0].count;
      if (auditCount !== 1 || notificationCount !== 1) {
        throw new Error('Concurrent report decisions created conflicting audit or notification records');
      }
    } finally {
      await clientA.query('ROLLBACK').catch(() => {});
      await clientB.query('ROLLBACK').catch(() => {});
      await clientA.end();
      await clientB.end();
      await client.query(`
        DELETE FROM public.reports WHERE id = '${concurrentReportId}';
        DELETE FROM public.project_packages WHERE id = '${concurrentPackageId}';
        DELETE FROM public.projects WHERE id = '${concurrentProjectId}';
      `);
    }
  });

  await test('Role Integrity: Check constraint rejects unauthorized role modification', async () => {
    let threw = false;
    try {
      await client.query(`
        INSERT INTO public.profiles (id, role, full_name, city)
        VALUES ('ffffffff-0000-0000-0000-000000000001', 'super_admin_hacker', 'Hacker', 'Cairo');
      `);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('Expected check constraint failure for role "super_admin_hacker"');
  });

  await test('Milestone Privileges: Exact table, column, SELECT/INSERT, and RPC grants', async () => {
    const privileges = await client.query(`
      WITH columns AS (
        SELECT attname
        FROM pg_attribute
        WHERE attrelid = 'public.milestones'::regclass
          AND attnum > 0 AND NOT attisdropped
      ), relation_acl AS (
        SELECT COALESCE(bool_or(acl.grantee = 0 AND acl.privilege_type = 'UPDATE'), false) AS public_table_update
        FROM pg_class c
        CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
        WHERE c.oid = 'public.milestones'::regclass
      ), column_acl AS (
        SELECT
          count(*) FILTER (WHERE acl.grantee = 0 AND acl.privilege_type = 'UPDATE') AS public_column_acl_updates,
          count(*) FILTER (WHERE acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon') AND acl.privilege_type = 'UPDATE') AS anon_column_acl_updates,
          count(*) FILTER (WHERE acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AND acl.privilege_type = 'UPDATE') AS auth_column_acl_updates,
          count(*) FILTER (WHERE acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'service_role') AND acl.privilege_type = 'UPDATE') AS service_column_acl_updates
        FROM pg_attribute a
        CROSS JOIN LATERAL aclexplode(a.attacl) acl
        WHERE a.attrelid = 'public.milestones'::regclass
          AND a.attnum > 0 AND NOT a.attisdropped
      )
      SELECT relation_acl.public_table_update,
             has_table_privilege('anon', 'public.milestones', 'UPDATE') AS anon_table_update,
             has_table_privilege('authenticated', 'public.milestones', 'UPDATE') AS auth_table_update,
             has_table_privilege('service_role', 'public.milestones', 'UPDATE') AS service_table_update,
             column_acl.*,
             (SELECT count(*) FROM columns WHERE has_column_privilege('anon', 'public.milestones', attname, 'UPDATE')) AS anon_effective_column_updates,
             (SELECT count(*) FROM columns WHERE has_column_privilege('authenticated', 'public.milestones', attname, 'UPDATE')) AS auth_effective_column_updates,
             (SELECT count(*) FROM columns WHERE has_column_privilege('service_role', 'public.milestones', attname, 'UPDATE')) AS service_effective_column_updates,
             has_table_privilege('anon', 'public.milestones', 'SELECT') AS anon_select,
             has_table_privilege('anon', 'public.milestones', 'INSERT') AS anon_insert,
             has_table_privilege('authenticated', 'public.milestones', 'SELECT') AS auth_select,
             has_column_privilege('authenticated', 'public.milestones', 'package_id', 'INSERT') AS auth_insert,
             has_table_privilege('service_role', 'public.milestones', 'SELECT') AS service_select,
             has_table_privilege('service_role', 'public.milestones', 'INSERT') AS service_insert,
             has_function_privilege('anon', 'public.update_milestone_status(uuid,text,text)', 'EXECUTE') AS anon_rpc,
             has_function_privilege('authenticated', 'public.update_milestone_status(uuid,text,text)', 'EXECUTE') AS auth_rpc,
             has_function_privilege('service_role', 'public.update_milestone_status(uuid,text,text)', 'EXECUTE') AS service_rpc,
             proc.prosecdef AS security_definer,
             proc.proconfig @> ARRAY['search_path=pg_catalog'] AS fixed_search_path,
             NOT EXISTS (
               SELECT 1 FROM aclexplode(COALESCE(proc.proacl, acldefault('f', proc.proowner))) acl
               WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
             ) AS public_rpc_revoked
      FROM pg_proc proc
      CROSS JOIN relation_acl
      CROSS JOIN column_acl
      WHERE proc.oid = 'public.update_milestone_status(uuid,text,text)'::regprocedure;
    `);
    const p = privileges.rows[0];
    const columnsCount = 14;
    if (!p || p.public_table_update || p.anon_table_update || p.auth_table_update || !p.service_table_update
      || Number(p.public_column_acl_updates) !== 0 || Number(p.anon_column_acl_updates) !== 0 || Number(p.auth_column_acl_updates) !== 0 || Number(p.service_column_acl_updates) !== 0
      || Number(p.anon_effective_column_updates) !== 0 || Number(p.auth_effective_column_updates) !== 0
      || Number(p.service_effective_column_updates) !== columnsCount
      || p.anon_select || p.anon_insert || !p.auth_select || !p.auth_insert || !p.service_select || !p.service_insert
      || p.anon_rpc || !p.auth_rpc || p.service_rpc || !p.security_definer || !p.fixed_search_path || !p.public_rpc_revoked) {
      throw new Error(`Unexpected milestone privileges: ${JSON.stringify(p)}`);
    }
    const publicFunctionExecute = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM aclexplode(COALESCE(proc.proacl, acldefault('f', proc.proowner))) acl
        WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
      ) AS allowed
      FROM pg_proc proc
      WHERE proc.oid = 'public.update_milestone_status(uuid,text,text)'::regprocedure;
    `);
    if (publicFunctionExecute.rows[0].allowed) throw new Error('PUBLIC retains milestone RPC EXECUTE');
  });

  await test('Milestone Authentication: Anonymous and missing-uid callers cannot transition', async () => {
    await seedMilestone(MILESTONE_PENDING_ID, 1, 'pending');
    for (const [uid, role] of [[null, 'anon'], [null, 'authenticated']]) {
      let rejected = false;
      try {
        await asUser(uid, role, () => client.query(
          `SELECT public.update_milestone_status('${MILESTONE_PENDING_ID}', 'in_progress', NULL);`
        ));
      } catch (err) { rejected = err.code === '42501'; }
      if (!rejected) throw new Error(`Expected SQLSTATE 42501 for ${role} with no user id`);
    }
  });

  await test('Milestone Direct Writes: Authenticated clients cannot update status or protected fields', async () => {
    const original = await client.query(`SELECT * FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    for (const mutation of [
      `status = 'approved'`,
      `title = 'Tampered title'`,
      `description = 'Tampered description'`,
      `sequence_order = 9`,
      `due_date = CURRENT_DATE`,
      `payment_percentage = 99`,
      `package_id = '${PKG1_ID}'`,
    ]) {
      let rejected = false;
      try {
        await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
          `UPDATE public.milestones SET ${mutation} WHERE id = '${MILESTONE_PENDING_ID}';`
        ));
      } catch (err) { rejected = err.code === '42501'; }
      if (!rejected) throw new Error(`Direct milestone mutation was not denied: ${mutation}`);
    }
    let anonRejected = false;
    try {
      await asUser(null, 'anon', () => client.query(
        `UPDATE public.milestones SET status = 'approved' WHERE id = '${MILESTONE_PENDING_ID}';`
      ));
    } catch (err) { anonRejected = err.code === '42501'; }
    if (!anonRejected) throw new Error('Anonymous direct milestone UPDATE was not denied');
    const after = await client.query(`SELECT * FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    if (JSON.stringify(original.rows[0]) !== JSON.stringify(after.rows[0])) throw new Error('A denied direct write changed the milestone');
  });

  await test('Milestone Contractor Flow: Start and submit valid transitions with DB timestamps', async () => {
    const before = await client.query(`SELECT title, description, package_id, sequence_order, due_date, payment_percentage, payment_amount FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    const started = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_PENDING_ID}', 'in_progress', NULL)).status AS status;`
    ));
    if (started.rows[0]?.status !== 'in_progress') throw new Error('Contractor start transition did not return the updated status');

    const validProgress = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      INSERT INTO public.progress_updates (milestone_id, contractor_id, notes, percentage_completed, photos)
      VALUES ('${MILESTONE_PENDING_ID}', '${CONTRACTOR1_APPROVED}', 'Work is underway', 35,
        '["${MILESTONE_POLICY_PACKAGE_ID}/${MILESTONE_PENDING_ID}/progress.jpg"]'::jsonb)
      RETURNING id;
    `));
    if (validProgress.rows.length !== 1) throw new Error('Assigned contractor could not submit valid in-progress update');
    let invalidPhotoPathDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        INSERT INTO public.progress_updates (milestone_id, contractor_id, notes, percentage_completed, photos)
        VALUES ('${MILESTONE_PENDING_ID}', '${CONTRACTOR1_APPROVED}', 'Wrong object path', 40, '["other-package/file.jpg"]'::jsonb);
      `));
    } catch (err) { invalidPhotoPathDenied = err.code === '42501'; }
    if (!invalidPhotoPathDenied) throw new Error('Progress update accepted a photo outside its package/milestone path');

    const submitted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_PENDING_ID}', 'submitted_for_review', NULL)).status AS status;`
    ));
    const submissionRow = await client.query(`SELECT status, submitted_at, approved_at FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    if (submitted.rows[0]?.status !== 'submitted_for_review' || submissionRow.rows[0]?.submitted_at == null || submissionRow.rows[0]?.approved_at != null) {
      throw new Error('Submission timestamps/status are incorrect');
    }
    const after = await client.query(`SELECT title, description, package_id, sequence_order, due_date, payment_percentage, payment_amount FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    if (JSON.stringify(before.rows[0]) !== JSON.stringify(after.rows[0])) throw new Error('Status RPC changed protected milestone fields');
  });

  await test('Milestone Progress: Assigned contractor submits atomically and evidence paths are validated', async () => {
    const packageId = '22222222-2222-2222-2222-222222222291';
    const milestoneRow = await client.query(`
      SELECT id FROM public.milestones
      WHERE package_id = '${packageId}' ORDER BY sequence_order LIMIT 1;
    `);
    if (milestoneRow.rows.length !== 1) throw new Error('Milestone fixture was not created');
    const milestoneId = milestoneRow.rows[0].id;

    await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      SELECT public.update_milestone_status('${milestoneId}', 'in_progress', NULL);
    `));

    let invalidPathRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        SELECT public.submit_milestone_progress(
          '${milestoneId}',
          'Evidence for the progress review',
          40,
          '["another-package/other-milestone/photo.jpg"]'::jsonb
        );
      `));
    } catch (err) { invalidPathRejected = err.code === '42501'; }
    if (!invalidPathRejected) throw new Error('Progress submission accepted evidence from another package/milestone');

    let missingObjectRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        SELECT public.submit_milestone_progress(
          '${milestoneId}',
          'Evidence for missing object',
          40,
          '["${packageId}/${milestoneId}/missing.jpg"]'::jsonb
        );
      `));
    } catch (err) { missingObjectRejected = err.code === 'P0002'; }
    if (!missingObjectRejected) throw new Error('Progress submission accepted a nonexistent evidence object');

    await client.query(`
      INSERT INTO storage.objects (id, bucket_id, name, owner)
      VALUES ('a0000000-0000-0000-0000-000000000020', 'progress-photos', '${packageId}/${milestoneId}/photo.jpg', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, owner = EXCLUDED.owner;
    `);

    const submitted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      SELECT (public.submit_milestone_progress(
        '${milestoneId}',
        'Foundation progress and photographs',
        45,
        '["${packageId}/${milestoneId}/photo.jpg"]'::jsonb
      )).status AS status;
    `));
    if (submitted.rows[0]?.status !== 'submitted_for_review') {
      throw new Error('Valid milestone progress did not submit atomically');
    }
  });

  await test('Milestone Review/Rework: Owner decisions, required notes, and contractor resume flow', async () => {
    await seedMilestone(MILESTONE_REVIEW_ID, 2, 'submitted_for_review');
    let blankNotesRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_REVIEW_ID}', 'rework_required', '   ');`
      ));
    } catch (err) { blankNotesRejected = err.code === '22023'; }
    if (!blankNotesRejected) throw new Error('Rework with blank notes was not rejected with 22023');
    const afterFailure = await client.query(`SELECT status, submitted_at, approved_at, rework_notes FROM public.milestones WHERE id = '${MILESTONE_REVIEW_ID}';`);
    if (afterFailure.rows[0].status !== 'submitted_for_review' || afterFailure.rows[0].rework_notes !== null) throw new Error('Invalid rework partially changed milestone');

    await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_REVIEW_ID}', 'rework_required', 'Please correct the finish.')).status;`
    ));
    const rework = await client.query(`SELECT status, rework_notes, approved_at FROM public.milestones WHERE id = '${MILESTONE_REVIEW_ID}';`);
    if (rework.rows[0]?.status !== 'rework_required' || rework.rows[0]?.rework_notes !== 'Please correct the finish.' || rework.rows[0]?.approved_at != null) throw new Error('Owner rework decision was not recorded correctly');

    await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_REVIEW_ID}', 'in_progress', NULL)).status;`
    ));
    const resumed = await client.query(`SELECT status, rework_notes FROM public.milestones WHERE id = '${MILESTONE_REVIEW_ID}';`);
    if (resumed.rows[0]?.status !== 'in_progress' || resumed.rows[0]?.rework_notes !== 'Please correct the finish.') throw new Error('Resume did not preserve the rework note');
    const resubmitted = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_REVIEW_ID}', 'submitted_for_review', NULL)).status;`
    ));
    if (resubmitted.rows[0]?.status !== 'submitted_for_review') throw new Error('Contractor could not resubmit after rework');
    await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${MILESTONE_REVIEW_ID}', 'approved', NULL)).status;`
    ));
    const approved = await client.query(`SELECT status, approved_at, submitted_at FROM public.milestones WHERE id = '${MILESTONE_REVIEW_ID}';`);
    if (approved.rows[0]?.status !== 'approved' || approved.rows[0]?.approved_at == null || approved.rows[0]?.submitted_at == null) throw new Error('Approval timestamps/status are incorrect');
  });

  await test('Milestone Authorization: Owner, unrelated user, and transition graph enforced', async () => {
    await seedMilestone(MILESTONE_PENDING_ID, 1, 'pending');
    for (const [uid, status] of [[LANDOWNER_ID, 'in_progress'], [STRANGER_ID, 'in_progress'], [CONTRACTOR1_APPROVED, 'approved']]) {
      let rejected = false;
      try {
        await asUser(uid, 'authenticated', () => client.query(
          `SELECT public.update_milestone_status('${MILESTONE_PENDING_ID}', '${status}', NULL);`
        ));
      } catch (err) { rejected = err.code === '42501'; }
      if (!rejected) throw new Error(`${uid} unexpectedly performed ${status} from pending`);
    }
    let unknownRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_PENDING_ID}', 'queued', NULL);`
      ));
    } catch (err) { unknownRejected = err.code === '22023'; }
    if (!unknownRejected) throw new Error('Unknown status did not fail with SQLSTATE 22023');
    let missingRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('44444444-4444-4444-4444-444444444499', 'in_progress', NULL);`
      ));
    } catch (err) { missingRejected = err.code === 'P0002'; }
    if (!missingRejected) throw new Error('Missing milestone did not fail with SQLSTATE P0002');

    await seedMilestone(MILESTONE_PENDING_ID, 1, 'pending', null);
    let unassignedPackageOwnerRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_PENDING_ID}', 'in_progress', NULL);`
      ));
    } catch (err) { unassignedPackageOwnerRejected = err.code === '42501'; }
    if (!unassignedPackageOwnerRejected) throw new Error('Owner transitioned an unassigned package milestone through NULL role logic');
    const unchanged = await client.query(`SELECT status FROM public.milestones WHERE id = '${MILESTONE_PENDING_ID}';`);
    if (unchanged.rows[0]?.status !== 'pending') throw new Error('Denied unassigned milestone transition changed its status');
  });

  await test('Milestone Project Ownership: Only the actual project owner may review', async () => {
    await client.query(`
      INSERT INTO auth.users (id, email) VALUES ('${STRANGER_ID}', 'other-owner@buildmatch.local') ON CONFLICT DO NOTHING;
      INSERT INTO public.profiles (id, role, full_name, city) VALUES ('${STRANGER_ID}', 'landowner', 'Other Owner', 'Cairo') ON CONFLICT (id) DO UPDATE SET role = 'landowner';
      INSERT INTO public.projects (id, owner_id, title, description, city, land_area_sqm, floors_count, construction_type, status)
      VALUES ('${OTHER_PROJECT_ID}', '${STRANGER_ID}', 'Other owner project', 'Test project', 'Cairo', 100, 1, 'renovation', 'draft')
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id;
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, status, assigned_contractor_id)
      VALUES ('${OTHER_PACKAGE_ID}', '${OTHER_PROJECT_ID}', 'Other owner package', 'masonry', 'Test', 'Test', 'in_progress', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET project_id = EXCLUDED.project_id, assigned_contractor_id = EXCLUDED.assigned_contractor_id;
      INSERT INTO public.milestones (id, package_id, title, description, sequence_order, status)
      VALUES ('${OTHER_MILESTONE_ID}', '${OTHER_PACKAGE_ID}', 'Other owner review', 'Test', 1, 'submitted_for_review')
      ON CONFLICT (id) DO UPDATE SET package_id = EXCLUDED.package_id, status = 'submitted_for_review';
    `);
    let unrelatedOwnerRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${OTHER_MILESTONE_ID}', 'approved', NULL);`
      ));
    } catch (err) { unrelatedOwnerRejected = err.code === '42501'; }
    if (!unrelatedOwnerRejected) throw new Error('A different landowner approved this project milestone');
    const actualOwner = await asUser(STRANGER_ID, 'authenticated', () => client.query(
      `SELECT (public.update_milestone_status('${OTHER_MILESTONE_ID}', 'approved', NULL)).status AS status;`
    ));
    if (actualOwner.rows[0]?.status !== 'approved') throw new Error('The actual project owner could not approve their milestone');
  });

  await test('Milestone Contractor Review Denial: Contractor cannot approve or request rework', async () => {
    await seedMilestone(MILESTONE_REVIEW_ID, 2, 'submitted_for_review');
    for (const status of ['approved', 'rework_required']) {
      let rejected = false;
      try {
        await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
          `SELECT public.update_milestone_status('${MILESTONE_REVIEW_ID}', '${status}', 'Contractor attempted review');`
        ));
      } catch (err) { rejected = err.code === '42501'; }
      if (!rejected) throw new Error(`Assigned contractor performed forbidden review action: ${status}`);
    }
    const unchanged = await client.query(`SELECT status, rework_notes FROM public.milestones WHERE id = '${MILESTONE_REVIEW_ID}';`);
    if (unchanged.rows[0]?.status !== 'submitted_for_review' || unchanged.rows[0]?.rework_notes !== null) throw new Error('Denied contractor review request changed the milestone');
  });

  await test('Milestone Admin: Admin cannot start or review execution milestones', async () => {
    await seedMilestone(MILESTONE_ADMIN_ID, 4, 'pending');
    let startRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_ADMIN_ID}', 'in_progress', NULL);`
      ));
    } catch (err) { startRejected = err.code === '42501'; }
    if (!startRejected) throw new Error('Admin unexpectedly started contractor execution');
    await client.query(`UPDATE public.milestones SET status = 'submitted_for_review' WHERE id = '${MILESTONE_ADMIN_ID}';`);
    let reviewRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_ADMIN_ID}', 'approved', NULL);`
      ));
    } catch (err) { reviewRejected = err.code === '42501'; }
    if (!reviewRejected) throw new Error('Admin reviewed a contractor milestone');
  });

  await test('Milestone Multi-Role: Admin assigned as contractor cannot use execution shortcuts', async () => {
    await client.query(`
      INSERT INTO public.contractor_profiles (id, business_name, verification_status)
      VALUES ('${ADMIN_ID}', 'Admin test contractor profile', 'approved')
      ON CONFLICT (id) DO NOTHING;
    `);
    await seedMilestone(MILESTONE_ADMIN_ID, 4, 'pending', ADMIN_ID);
    let adminActionRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.update_milestone_status('${MILESTONE_ADMIN_ID}', 'in_progress', NULL);`
      ));
    } catch (err) { adminActionRejected = err.code === '42501'; }
    if (!adminActionRejected) throw new Error('Admin/contractor combination used an execution shortcut');
  });

  await test('Milestone Multi-Role: Project owner assigned as contractor cannot mix execution and review roles', async () => {
    await client.query(`
      INSERT INTO public.contractor_profiles (id, business_name, verification_status)
      VALUES ('${LANDOWNER_ID}', 'Owner test contractor profile', 'approved')
      ON CONFLICT (id) DO NOTHING;
    `);
    await seedMilestone(MILESTONE_ADMIN_ID, 4, 'pending', LANDOWNER_ID);
    await client.query(`
      UPDATE public.milestones
      SET status = 'submitted_for_review'
      WHERE id = '${MILESTONE_ADMIN_ID}';
    `);
    let selfApprovalDenied = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT (public.update_milestone_status('${MILESTONE_ADMIN_ID}', 'approved', NULL)).status AS status;`
      ));
    } catch (err) { selfApprovalDenied = err.code === '42501'; }
    if (!selfApprovalDenied) throw new Error('Dual-role owner/contractor self-approved its own work');
  });

  await test('Milestone Concurrency: Conflicting submissions serialize under row lock', async () => {
    await seedMilestone(MILESTONE_CONCURRENCY_ID, 3, 'in_progress');
    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    await clientA.connect();
    await clientB.connect();
    try {
      const call = (targetClient) => asUser(CONTRACTOR1_APPROVED, 'authenticated', () => targetClient.query(
        `SELECT public.update_milestone_status('${MILESTONE_CONCURRENCY_ID}', 'submitted_for_review', NULL);`
      ), targetClient);
      const outcomes = await Promise.allSettled([call(clientA), call(clientB)]);
      const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
      const denied = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason.code === '42501').length;
      if (successes !== 1 || denied !== 1) throw new Error(`Expected one success and one transition denial, got ${successes} success / ${denied} denied`);
    } finally { await clientA.end(); await clientB.end(); }
    const finalRow = await client.query(`SELECT status, submitted_at FROM public.milestones WHERE id = '${MILESTONE_CONCURRENCY_ID}';`);
    if (finalRow.rows[0]?.status !== 'submitted_for_review' || finalRow.rows[0]?.submitted_at == null) throw new Error('Concurrent transition left invalid milestone state');
  });

  // ----------------------------------------------------------------------------
  // GROUP 3: STORAGE MULTI-TENANT ACCESS
  // ----------------------------------------------------------------------------
  await test('Storage RLS: Stranger cannot read private project files; owner & public can access', async () => {
    const buckets = await client.query(`SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets ORDER BY id;`);
    const limits = new Map(buckets.rows.map((row) => [row.id, Number(row.file_size_limit)]));
    if (buckets.rows.length !== 3 || buckets.rows.some((row) => row.public)
      || limits.get('project-files') !== 26214400 || limits.get('verification-docs') !== 10485760
      || limits.get('progress-photos') !== 15728640) {
      throw new Error('Storage bucket privacy or agreed byte limits changed');
    }
    const mimeTypes = new Map(buckets.rows.map((row) => [row.id, row.allowed_mime_types]));
    const expectedMimeTypes = {
      'project-files': ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/acad', 'application/x-dwg', 'image/vnd.dwg'],
      'verification-docs': ['application/pdf', 'image/jpeg', 'image/png'],
      'progress-photos': ['image/jpeg', 'image/png', 'image/webp'],
    };
    for (const [bucket, expected] of Object.entries(expectedMimeTypes)) {
      if (JSON.stringify([...(mimeTypes.get(bucket) || [])].sort()) !== JSON.stringify([...expected].sort())) {
        throw new Error(`Unexpected MIME allowlist for ${bucket}`);
      }
    }
    await client.query(`
      INSERT INTO storage.objects (id, bucket_id, name, owner)
      VALUES
        ('a0000000-0000-0000-0000-000000000001', 'project-files', '${PROJECT_ID}/private_drawing.dwg', '${LANDOWNER_ID}'),
        ('a0000000-0000-0000-0000-000000000002', 'project-files', '${PROJECT_ID}/public_facade.jpg', '${LANDOWNER_ID}')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.project_files (id, project_id, file_category, file_path, file_name, is_public)
      VALUES
        ('f0000000-0000-0000-0000-000000000001', '${PROJECT_ID}', 'structural_drawing', '${PROJECT_ID}/private_drawing.dwg', 'private_drawing.dwg', false),
        ('f0000000-0000-0000-0000-000000000002', '${PROJECT_ID}', 'site_photo', '${PROJECT_ID}/public_facade.jpg', 'public_facade.jpg', true)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Stranger querying private file
    const resPrivate = await asUser(STRANGER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM storage.objects WHERE name = '${PROJECT_ID}/private_drawing.dwg';`);
    });
    if (resPrivate.rows.length !== 0) throw new Error('Stranger accessed private project file!');

    // Stranger querying public file
    const resPublic = await asUser(STRANGER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM storage.objects WHERE name = '${PROJECT_ID}/public_facade.jpg';`);
    });
    if (resPublic.rows.length !== 1) throw new Error('Stranger could not access file with is_public = true');

    // Owner querying private file
    const resOwner = await asUser(LANDOWNER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM storage.objects WHERE name = '${PROJECT_ID}/private_drawing.dwg';`);
    });
    if (resOwner.rows.length !== 1) throw new Error('Owner could not access own private file');

    const progressPath = `${MILESTONE_POLICY_PACKAGE_ID}/${MILESTONE_PENDING_ID}/progress.jpg`;
    await client.query(`
      UPDATE public.milestones
      SET status = 'in_progress'
      WHERE id = '${MILESTONE_PENDING_ID}';
    `);
    await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      INSERT INTO storage.objects (id, bucket_id, name, owner)
      VALUES ('a0000000-0000-0000-0000-000000000003', 'progress-photos', '${progressPath}', '${CONTRACTOR1_APPROVED}');
    `));
    const progressOwner = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT id FROM storage.objects WHERE name = '${progressPath}';`
    ));
    if (progressOwner.rows.length !== 1) throw new Error('Project owner could not read assigned package progress photo');
    let unauthorizedProgressWriteDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(`
        INSERT INTO storage.objects (id, bucket_id, name, owner)
        VALUES ('a0000000-0000-0000-0000-000000000004', 'progress-photos', '${progressPath}', '${STRANGER_ID}');
      `));
    } catch (err) { unauthorizedProgressWriteDenied = err.code === '42501'; }
    if (!unauthorizedProgressWriteDenied) throw new Error('Unassigned user uploaded a progress photo');
  });

  await test('Progress Evidence: uploader may clean up unpersisted files, but persisted evidence and cross-project delete are denied', async () => {
    const packageId = MILESTONE_POLICY_PACKAGE_ID;
    const milestoneId = MILESTONE_PENDING_ID;
    await client.query(`
      UPDATE public.milestones SET status = 'in_progress' WHERE id = '${milestoneId}';
      INSERT INTO storage.objects (id, bucket_id, name, owner)
      VALUES
        ('a0000000-0000-0000-0000-000000000021', 'progress-photos', '${packageId}/${milestoneId}/cleanup.jpg', '${CONTRACTOR1_APPROVED}'),
        ('a0000000-0000-0000-0000-000000000022', 'progress-photos', '${packageId}/${milestoneId}/persisted.jpg', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, owner = EXCLUDED.owner;
    `);

    let cleanupDeleted = false;
    try {
      const cleanupResult = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        DELETE FROM storage.objects
        WHERE bucket_id = 'progress-photos'
          AND name = '${packageId}/${milestoneId}/cleanup.jpg'
        RETURNING id;
      `));
      cleanupDeleted = cleanupResult.rows.length === 1;
    } catch (err) { cleanupDeleted = false; }
    if (!cleanupDeleted) throw new Error('Uploader could not delete an unpersisted progress evidence object');

    await client.query(`
      INSERT INTO public.progress_updates (
        milestone_id, contractor_id, notes, percentage_completed, photos
      )
      VALUES (
        '${milestoneId}', '${CONTRACTOR1_APPROVED}', 'Persisted evidence',
        50, '["${packageId}/${milestoneId}/persisted.jpg"]'::jsonb
      );
    `);

    let persistedDeleteDenied = false;
    try {
      const persistedDelete = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        DELETE FROM storage.objects
        WHERE bucket_id = 'progress-photos'
          AND name = '${packageId}/${milestoneId}/persisted.jpg'
        RETURNING id;
      `));
      persistedDeleteDenied = persistedDelete.rows.length === 0;
    } catch (err) { persistedDeleteDenied = true; }
    if (!persistedDeleteDenied) throw new Error('Persisted progress evidence could be deleted');

    await client.query(`
      INSERT INTO storage.objects (id, bucket_id, name, owner)
      VALUES ('a0000000-0000-0000-0000-000000000023', 'progress-photos', '${OTHER_PACKAGE_ID}/${OTHER_MILESTONE_ID}/other.jpg', '${CONTRACTOR1_APPROVED}')
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, owner = EXCLUDED.owner;
    `);
    let crossProjectDeleteDenied = false;
    try {
      const crossProjectDelete = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        DELETE FROM storage.objects
        WHERE bucket_id = 'progress-photos'
          AND name = '${OTHER_PACKAGE_ID}/${OTHER_MILESTONE_ID}/other.jpg'
        RETURNING id;
      `));
      crossProjectDeleteDenied = crossProjectDelete.rows.length === 0;
    } catch (err) { crossProjectDeleteDenied = true; }
    if (!crossProjectDeleteDenied) throw new Error('Cross-project or unrelated evidence deletion was not denied');
  });

  await test('Verification Documents RLS: Stranger cannot read KYC documents; owner can access', async () => {
    await client.query(`
      INSERT INTO public.verification_documents (id, contractor_id, document_type, file_path, file_name)
      VALUES ('d0000000-0000-0000-0000-000000000001', '${CONTRACTOR1_APPROVED}', 'commercial_register', '${CONTRACTOR1_APPROVED}/cr.pdf', 'cr.pdf')
      ON CONFLICT (id) DO NOTHING;
    `);

    const resStranger = await asUser(STRANGER_ID, 'authenticated', async () => {
      return client.query(`SELECT * FROM public.verification_documents;`);
    });
    if (resStranger.rows.length !== 0) throw new Error('Stranger accessed contractor verification documents!');

    const resOwner = await asUser(CONTRACTOR1_APPROVED, 'authenticated', async () => {
      return client.query(`SELECT * FROM public.verification_documents;`);
    });
    if (resOwner.rows.length !== 1) throw new Error('Contractor could not access own verification documents');

    let anotherFolderDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(`
        INSERT INTO public.verification_documents (contractor_id, document_type, file_path, file_name)
        VALUES ('${CONTRACTOR2_PENDING}', 'commercial_register', '${CONTRACTOR1_APPROVED}/cr.pdf', 'cr.pdf');
      `));
    } catch (err) { anotherFolderDenied = err.code === '42501'; }
    if (!anotherFolderDenied) throw new Error('Contractor associated another user\'s private Storage file with their verification record');

    let nestedObjectDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        INSERT INTO storage.objects (id, bucket_id, name, owner)
        VALUES ('a0000000-0000-0000-0000-000000000009', 'verification-docs', '${CONTRACTOR1_APPROVED}/nested/cr.pdf', '${CONTRACTOR1_APPROVED}');
      `));
    } catch (err) { nestedObjectDenied = err.code === '42501'; }
    if (!nestedObjectDenied) throw new Error('Contractor uploaded a verification object with an unapproved nested path');

    let ownerUploadAccepted = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        INSERT INTO storage.objects (id, bucket_id, name, owner)
        VALUES ('a0000000-0000-0000-0000-000000000010', 'verification-docs', '${CONTRACTOR1_APPROVED}/valid-cr.pdf', '${CONTRACTOR1_APPROVED}')
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;
      `));
      ownerUploadAccepted = true;
    } catch (err) { ownerUploadAccepted = false; }
    if (!ownerUploadAccepted) throw new Error('Legitimate contractor verification upload path was rejected');

    const ownObject = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
      SELECT id FROM storage.objects
      WHERE bucket_id = 'verification-docs'
        AND name = '${CONTRACTOR1_APPROVED}/valid-cr.pdf';
    `));
    if (ownObject.rows.length !== 1) throw new Error('Contractor could not read its own valid verification object');

    let anotherDirectoryDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(`
        INSERT INTO storage.objects (id, bucket_id, name, owner)
        VALUES ('a0000000-0000-0000-0000-000000000011', 'verification-docs', '${CONTRACTOR1_APPROVED}/forged.pdf', '${CONTRACTOR2_PENDING}');
      `));
    } catch (err) { anotherDirectoryDenied = err.code === '42501'; }
    if (!anotherDirectoryDenied) throw new Error('Contractor uploaded an object into another contractor directory');

    const adminObject = await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT id FROM storage.objects
      WHERE bucket_id = 'verification-docs'
        AND name = '${CONTRACTOR1_APPROVED}/valid-cr.pdf';
    `));
    if (adminObject.rows.length !== 1) throw new Error('Authorized Admin could not access verification object');
  });

  // ----------------------------------------------------------------------------
  // GROUP 4: RPC AUTHORIZATION RULES
  // ----------------------------------------------------------------------------
  await test('RPC Authorization: Non-admin cannot call admin_verify_contractor', async () => {
    let threw = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', async () => {
        return client.query(`SELECT public.admin_verify_contractor('${CONTRACTOR2_PENDING}', 'approved', 'Hacked');`);
      });
    } catch (e) {
      if (e.message.includes('Only platform administrators can verify contractors') || e.message.includes('Unauthorized')) {
        threw = true;
      }
    }
    if (!threw) throw new Error('Expected admin_verify_contractor to reject non-admin call');
  });

  await test('Admin Verification: rejection requires notes and duplicate decisions are rejected', async () => {
    let missingReasonRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.admin_verify_contractor('${CONTRACTOR2_PENDING}', 'rejected', '  ');
      `));
    } catch (err) {
      missingReasonRejected = err.code === '22023'
        && err.message.includes('rejection reason');
    }
    if (!missingReasonRejected) throw new Error('Admin verification rejected a missing meaningful rejection reason');

    await asUser(ADMIN_ID, 'authenticated', () => client.query(`
      SELECT public.admin_verify_contractor(
        '${CONTRACTOR2_PENDING}',
        'rejected',
        'المستندات المرفقة غير مكتملة'
      );
    `));

    const profile = await client.query(`
      SELECT verification_status, verification_notes, verified_by
      FROM public.contractor_profiles
      WHERE id = '${CONTRACTOR2_PENDING}';
    `);
    if (profile.rows[0]?.verification_status !== 'rejected'
      || profile.rows[0]?.verification_notes !== 'المستندات المرفقة غير مكتملة'
      || profile.rows[0]?.verified_by !== ADMIN_ID) {
      throw new Error('Admin rejection was not persisted with reviewer identity');
    }

    const rejectedSelfProfile = await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
      `SELECT public.get_my_contractor_profile() AS profile;`
    ));
    if (rejectedSelfProfile.rows[0]?.profile?.verification_status !== 'rejected'
      || rejectedSelfProfile.rows[0]?.profile?.verification_notes !== 'المستندات المرفقة غير مكتملة'
      || Object.prototype.hasOwnProperty.call(rejectedSelfProfile.rows[0]?.profile || {}, 'verified_by')
      || Object.prototype.hasOwnProperty.call(rejectedSelfProfile.rows[0]?.profile || {}, 'verified_at')) {
      throw new Error('Contractor self-profile did not return only its intended rejection details');
    }

    let duplicateRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.admin_verify_contractor(
          '${CONTRACTOR2_PENDING}',
          'approved',
          'Duplicate attempt'
        );
      `));
    } catch (err) {
      duplicateRejected = err.code === 'P0002';
    }
    if (!duplicateRejected) throw new Error('Duplicate verification decision was accepted');
  });

  await test('RPC Authorization: Non-owner cannot approve change requests', async () => {
    const crId = 'c0000000-0000-0000-0000-000000000001';
    await client.query(`
      INSERT INTO public.change_requests (id, package_id, requested_by, title, reason, scope_change_description, cost_impact, time_impact_days, status)
      VALUES ('${crId}', '${PKG1_ID}', '${CONTRACTOR1_APPROVED}', 'Extra Excavation', 'Rock encounter', 'Scope details', 50000, 7, 'submitted')
      ON CONFLICT (id) DO NOTHING;
    `);

    let directDecisionDenied = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(`
        UPDATE public.change_requests SET status = 'approved'
        WHERE id = '${crId}';
      `));
    } catch (err) { directDecisionDenied = err.code === '42501'; }
    if (!directDecisionDenied) throw new Error('Change request decision was writable outside its RPC');

    let threw = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', async () => {
        return client.query(`SELECT public.decide_change_request('${crId}', 'approved', 'Approved by contractor self');`);
      });
    } catch (e) {
      threw = e.code === '42501';
    }
    if (!threw) throw new Error('Contractor was able to approve change request (must be owner only)');
  });

  await test('RPC Authorization: Contractor cannot self-approve package completion', async () => {
    let threw = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', async () => {
        return client.query(`SELECT public.approve_package_completion('${PKG1_ID}');`);
      });
    } catch (e) {
      if (e.message.includes('Only the landowner can approve completion') || e.message.includes('Unauthorized')) {
        threw = true;
      }
    }
    if (!threw) throw new Error('Contractor was able to self-approve package completion');
  });

  await test('Handover Authorization: only assigned contractors can submit, Admin is always denied', async () => {
    const unauthorizedPackageId = '22222222-2222-2222-2222-222222222294';
    const unauthorizedMilestoneId = '44444444-4444-4444-4444-444444444491';
    const adminPackageId = '22222222-2222-2222-2222-222222222295';
    const adminMilestoneId = '44444444-4444-4444-4444-444444444492';

    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES
        ('${unauthorizedPackageId}', '${PROJECT_ID}', 'Unauthorized handover test',
         'masonry', 'Authorization fixture', 'Authorization fixture',
         'in_progress', '${CONTRACTOR1_APPROVED}'),
        ('${adminPackageId}', '${PROJECT_ID}', 'Admin handover test',
         'masonry', 'Authorization fixture', 'Authorization fixture',
         'in_progress', '${ADMIN_ID}')
      ON CONFLICT (id) DO UPDATE SET
        status = 'in_progress',
        assigned_contractor_id = EXCLUDED.assigned_contractor_id;

      INSERT INTO public.contractor_profiles (
        id, business_name, verification_status
      )
      VALUES ('${ADMIN_ID}', 'Admin dual-role fixture', 'approved')
      ON CONFLICT (id) DO UPDATE SET verification_status = 'approved';

      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status, approved_at
      )
      VALUES
        ('${unauthorizedMilestoneId}', '${unauthorizedPackageId}', 'Approved unauthorized fixture',
         'Authorization fixture', 1, 'approved', NOW()),
        ('${adminMilestoneId}', '${adminPackageId}', 'Approved admin fixture',
         'Authorization fixture', 1, 'approved', NOW())
      ON CONFLICT (id) DO UPDATE SET
        status = 'approved',
        approved_at = NOW();
    `);

    let nonAssignedDenied = false;
    try {
      await asUser(CONTRACTOR2_PENDING, 'authenticated', () => client.query(
        `SELECT public.request_package_handover('${unauthorizedPackageId}');`
      ));
    } catch (err) { nonAssignedDenied = err.code === '42501'; }
    if (!nonAssignedDenied) throw new Error('Non-assigned contractor submitted a handover');

    let strangerDenied = false;
    try {
      await asUser(STRANGER_ID, 'authenticated', () => client.query(
        `SELECT public.request_package_handover('${unauthorizedPackageId}');`
      ));
    } catch (err) { strangerDenied = err.code === '42501'; }
    if (!strangerDenied) throw new Error('Unrelated authenticated user submitted a handover');

    let adminDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.request_package_handover('${adminPackageId}');`
      ));
    } catch (err) { adminDenied = err.code === '42501'; }
    if (!adminDenied) throw new Error('Admin submitted a handover');

    for (const packageId of [unauthorizedPackageId, adminPackageId]) {
      const failedEvents = await client.query(`
        SELECT count(*)::int AS count
        FROM public.audit_logs
        WHERE action = 'SUBMIT_HANDOVER'
          AND entity_id = '${packageId}';
      `);
      if (failedEvents.rows[0].count !== 0) {
        throw new Error(`Failed handover attempt created a success audit event for ${packageId}`);
      }
    }
  });

  await test('Handover Lifecycle: empty or non-approved milestones cannot be handed over', async () => {
    const emptyMilestonePackageId = '22222222-2222-2222-2222-222222222299';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${emptyMilestonePackageId}', '${PROJECT_ID}', 'Empty milestone handover test',
        'masonry', 'Lifecycle fixture', 'Lifecycle fixture',
        'in_progress', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'in_progress',
        assigned_contractor_id = '${CONTRACTOR1_APPROVED}';
      DELETE FROM public.milestones WHERE package_id = '${emptyMilestonePackageId}';
    `);

    let emptyRejected = false;
    try {
      await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
        `SELECT public.request_package_handover('${emptyMilestonePackageId}');`
      ));
    } catch (err) { emptyRejected = err.code === '23514'; }
    if (!emptyRejected) throw new Error('Contractor handed over a package with no milestones');

    const failedEvents = await client.query(`
      SELECT count(*)::int AS count
      FROM public.audit_logs
      WHERE action = 'SUBMIT_HANDOVER'
        AND entity_id = '${emptyMilestonePackageId}';
    `);
    if (failedEvents.rows[0].count !== 0) throw new Error('Failed handover created a success audit event');
  });

  await test('Handover Lifecycle: authorized contractor succeeds only with approved milestones', async () => {
    const validHandoverPackageId = '22222222-2222-2222-2222-222222222296';
    const validHandoverMilestoneId = '44444444-4444-4444-4444-444444444493';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${validHandoverPackageId}', '${PROJECT_ID}', 'Valid handover test',
        'masonry', 'Lifecycle fixture', 'Lifecycle fixture',
        'in_progress', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'in_progress',
        assigned_contractor_id = '${CONTRACTOR1_APPROVED}';
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status, approved_at
      )
      VALUES (
        '${validHandoverMilestoneId}', '${validHandoverPackageId}', 'Approved milestone',
        'Lifecycle fixture', 1, 'approved', NOW()
      )
      ON CONFLICT (id) DO UPDATE SET status = 'approved', approved_at = NOW();
    `);

    const handover = await asUser(CONTRACTOR1_APPROVED, 'authenticated', () => client.query(
      `SELECT public.request_package_handover('${validHandoverPackageId}') AS result;`
    ));
    if (handover.rows[0]?.result?.status !== 'pending_handover') {
      throw new Error('Authorized contractor could not hand over a package with approved milestones');
    }
    const handoverEvents = await client.query(`
      SELECT actor_id
      FROM public.audit_logs
      WHERE action = 'SUBMIT_HANDOVER'
        AND entity_id = '${validHandoverPackageId}'
        AND entity_type = 'project_packages';
    `);
    if (handoverEvents.rows.length !== 1
      || handoverEvents.rows[0].actor_id !== CONTRACTOR1_APPROVED) {
      throw new Error('Handover did not create exactly one actor-bound audit event');
    }

    const packageRow = await client.query(`
      SELECT status FROM public.project_packages
      WHERE id = '${validHandoverPackageId}';
    `);
    if (packageRow.rows[0]?.status !== 'pending_handover') {
      throw new Error('Valid handover did not persist pending_handover');
    }

    const completion = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
      `SELECT public.approve_package_completion('${validHandoverPackageId}') AS result;`
    ));
    if (completion.rows[0]?.result?.success !== true) {
      throw new Error('Authorized Landowner could not approve valid completion');
    }

    const completedRow = await client.query(`
      SELECT status FROM public.project_packages
      WHERE id = '${validHandoverPackageId}';
    `);
    if (completedRow.rows[0]?.status !== 'completed') {
      throw new Error('Authorized completion did not persist completed status');
    }
    const completionEffects = await client.query(`
      SELECT
        (SELECT count(*)::int FROM public.audit_logs
          WHERE action = 'APPROVE_PACKAGE_COMPLETION'
            AND entity_type = 'project_packages'
            AND entity_id = $1) AS audit_count,
        (SELECT count(*)::int FROM public.notifications
          WHERE user_id = $2
            AND link = '/contractor/packages/' || $1::text
            AND type = 'package_completed') AS notification_count;
    `, [validHandoverPackageId, CONTRACTOR1_APPROVED]);
    if (completionEffects.rows[0]?.audit_count !== 1
      || completionEffects.rows[0]?.notification_count !== 1) {
      throw new Error('Completion did not persist exactly one audit event and contractor notification');
    }
  });

  await test('Admin-owned Execution: Admin cannot create, decide, or complete execution work', async () => {
    const adminProjectId = '11111111-1111-1111-1111-111111111188';
    const adminPackageId = '22222222-2222-2222-2222-222222222288';
    const adminRequestId = 'c0000000-0000-0000-0000-000000000088';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm,
        floors_count, construction_type, status
      )
      VALUES (
        '${adminProjectId}', '${ADMIN_ID}', 'Admin-owned project',
        'Security fixture', 'Cairo', 100, 1, 'renovation', 'in_progress'
      )
      ON CONFLICT (id) DO UPDATE SET owner_id = '${ADMIN_ID}', status = 'in_progress';
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${adminPackageId}', '${adminProjectId}', 'Admin-owned package',
        'masonry', 'Security fixture', 'Security fixture',
        'pending_handover', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'pending_handover',
        assigned_contractor_id = '${CONTRACTOR1_APPROVED}';
      INSERT INTO public.change_requests (
        id, package_id, requested_by, title, reason,
        scope_change_description, cost_impact, time_impact_days, status
      )
      VALUES (
        '${adminRequestId}', '${adminPackageId}', '${CONTRACTOR1_APPROVED}',
        'Admin-owned change', 'Fixture', 'Fixture', 100, 1, 'submitted'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'submitted';
    `);

    let createDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.create_milestone(
          '${adminPackageId}', 'Admin milestone', 'Fixture', 1, NULL, 0, NULL
        );
      `));
    } catch (err) { createDenied = err.code === '42501'; }
    if (!createDenied) throw new Error('Admin created a milestone on an Admin-owned project');

    let completionDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.approve_package_completion('${adminPackageId}');
      `));
    } catch (err) { completionDenied = err.code === '42501'; }
    if (!completionDenied) throw new Error('Admin approved completion on an Admin-owned project');

    let changeDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(`
        SELECT public.decide_change_request('${adminRequestId}', 'approved', 'Admin fixture');
      `));
    } catch (err) { changeDenied = err.code === '42501'; }
    if (!changeDenied) throw new Error('Admin decided a Change Request on an Admin-owned project');

    const landownerProjectId = '11111111-1111-1111-1111-111111111187';
    const landownerPackageId = '22222222-2222-2222-2222-222222222287';
    await client.query(`
      INSERT INTO public.projects (
        id, owner_id, title, description, city, land_area_sqm,
        floors_count, construction_type, status
      )
      VALUES (
        '${landownerProjectId}', '${LANDOWNER_ID}', 'Legitimate landowner project',
        'Security fixture', 'Cairo', 100, 1, 'renovation', 'assigned'
      )
      ON CONFLICT (id) DO UPDATE SET owner_id = '${LANDOWNER_ID}', status = 'assigned';
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${landownerPackageId}', '${landownerProjectId}', 'Legitimate landowner package',
        'masonry', 'Security fixture', 'Security fixture',
        'assigned', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'assigned';
    `);
    const legitimate = await asUser(LANDOWNER_ID, 'authenticated', () => client.query(`
      SELECT (public.create_milestone(
        '${landownerPackageId}', 'Legitimate milestone', 'Fixture', 1, NULL, 0, NULL
      )).status AS status;
    `));
    if (legitimate.rows[0]?.status !== 'pending') throw new Error('Legitimate Landowner milestone creation failed');
  });

  await test('Completion Lifecycle: Admin cannot bypass pending_handover state', async () => {
    const incompletePackageId = '22222222-2222-2222-2222-222222222289';
    const incompleteMilestoneId = '44444444-4444-4444-4444-444444444489';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${incompletePackageId}', '${PROJECT_ID}', 'Incomplete completion test',
        'masonry', 'Lifecycle fixture', 'Lifecycle fixture',
        'pending_handover', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'pending_handover';
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status
      )
      VALUES (
        '${incompleteMilestoneId}', '${incompletePackageId}',
        'Incomplete milestone', 'Lifecycle fixture', 1, 'rework_required'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'rework_required';
    `);
    let incompleteRejected = false;
    try {
      await asUser(LANDOWNER_ID, 'authenticated', () => client.query(
        `SELECT public.approve_package_completion('${incompletePackageId}');`
      ));
    } catch (err) { incompleteRejected = err.code === '23514'; }
    if (!incompleteRejected) throw new Error('Completion accepted a package with a rework milestone');

    const wrongStatePackageId = '22222222-2222-2222-2222-222222222298';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${wrongStatePackageId}', '${PROJECT_ID}', 'Completion state test',
        'masonry', 'Lifecycle fixture', 'Lifecycle fixture',
        'in_progress', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET
        status = 'in_progress',
        assigned_contractor_id = '${CONTRACTOR1_APPROVED}';
    `);

    let wrongStateRejected = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.approve_package_completion('${wrongStatePackageId}');`
      ));
    } catch (err) {
      wrongStateRejected = err.code === '42501';
    }
    if (!wrongStateRejected) throw new Error('Admin completed a package outside pending_handover');

    await client.query(`
      UPDATE public.project_packages
      SET status = 'pending_handover'
      WHERE id = '${wrongStatePackageId}';
    `);
    let adminValidStateDenied = false;
    try {
      await asUser(ADMIN_ID, 'authenticated', () => client.query(
        `SELECT public.approve_package_completion('${wrongStatePackageId}');`
      ));
    } catch (err) { adminValidStateDenied = err.code === '42501'; }
    if (!adminValidStateDenied) throw new Error('Admin completed a package through the owner-only approval RPC');

    const concurrentPackageId = '22222222-2222-2222-2222-222222222288';
    const concurrentMilestoneId = '44444444-4444-4444-4444-444444444488';
    await client.query(`
      INSERT INTO public.project_packages (
        id, project_id, title, category, description, scope_of_work,
        status, assigned_contractor_id
      )
      VALUES (
        '${concurrentPackageId}', '${PROJECT_ID}', 'Concurrent completion test',
        'masonry', 'Lifecycle fixture', 'Lifecycle fixture',
        'pending_handover', '${CONTRACTOR1_APPROVED}'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'pending_handover';
      INSERT INTO public.milestones (
        id, package_id, title, description, sequence_order, status
      )
      VALUES (
        '${concurrentMilestoneId}', '${concurrentPackageId}',
        'Concurrent milestone', 'Lifecycle fixture', 1, 'submitted_for_review'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'submitted_for_review';
    `);

    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    await clientA.connect();
    await clientB.connect();
    try {
      const completionTask = asUser(LANDOWNER_ID, 'authenticated', () => clientA.query(
        `SELECT public.approve_package_completion('${concurrentPackageId}');`
      ), clientA);
      const reworkTask = asUser(LANDOWNER_ID, 'authenticated', () => clientB.query(
        `SELECT public.update_milestone_status('${concurrentMilestoneId}', 'rework_required', 'Concurrent rework');`
      ), clientB);
      await Promise.allSettled([completionTask, reworkTask]);
      const finalPackage = await client.query(
        `SELECT status FROM public.project_packages WHERE id = '${concurrentPackageId}';`
      );
      const finalMilestone = await client.query(
        `SELECT status FROM public.milestones WHERE id = '${concurrentMilestoneId}';`
      );
      if (finalPackage.rows[0]?.status === 'completed'
        && finalMilestone.rows[0]?.status !== 'approved') {
        throw new Error('Completion bypassed a concurrent milestone rework');
      }
    } finally {
      await clientA.end();
      await clientB.end();
    }
  });

  // ----------------------------------------------------------------------------
  // GROUP 4B: RPC NULL-SAFE & UNAUTHENTICATED REGRESSION TESTS
  // ----------------------------------------------------------------------------
  await test('RPC Null-Safety: Anonymous callers cannot execute sensitive RPCs (NULL auth.uid)', async () => {
    const crId = 'c0000000-0000-0000-0000-000000000001';

    // 1. select_contractor_for_package
    let threwSelect = false;
    try {
      await asUser(null, 'anon', async () => {
        return client.query(`SELECT public.select_contractor_for_package('${PKG1_ID}', '${PROP1_APPROVED}');`);
      });
    } catch (e) {
      if (e.message.includes('permission denied') || e.message.includes('Unauthorized')) {
        threwSelect = true;
      }
    }
    if (!threwSelect) throw new Error('Expected select_contractor_for_package to reject anonymous call');

    // 2. request_package_handover
    let threwHandover = false;
    try {
      await asUser(null, 'anon', async () => {
        return client.query(`SELECT public.request_package_handover('${PKG1_ID}');`);
      });
    } catch (e) {
      if (e.message.includes('permission denied') || e.message.includes('Unauthorized')) {
        threwHandover = true;
      }
    }
    if (!threwHandover) throw new Error('Expected request_package_handover to reject anonymous call');

    // 3. approve_package_completion
    let threwApprove = false;
    try {
      await asUser(null, 'anon', async () => {
        return client.query(`SELECT public.approve_package_completion('${PKG1_ID}');`);
      });
    } catch (e) {
      if (e.message.includes('permission denied') || e.message.includes('Unauthorized')) {
        threwApprove = true;
      }
    }
    if (!threwApprove) throw new Error('Expected approve_package_completion to reject anonymous call');

    // 4. decide_change_request
    let threwChange = false;
    try {
      await asUser(null, 'anon', async () => {
        return client.query(`SELECT public.decide_change_request('${crId}', 'approved', 'Hacked');`);
      });
    } catch (e) {
      if (e.message.includes('permission denied') || e.message.includes('Unauthorized')) {
        threwChange = true;
      }
    }
    if (!threwChange) throw new Error('Expected decide_change_request to reject anonymous call');

    // 5. admin_verify_contractor
    let threwVerify = false;
    try {
      await asUser(null, 'anon', async () => {
        return client.query(`SELECT public.admin_verify_contractor('${CONTRACTOR2_PENDING}', 'approved', 'Hacked');`);
      });
    } catch (e) {
      if (e.message.includes('permission denied') || e.message.includes('Unauthorized')) {
        threwVerify = true;
      }
    }
    if (!threwVerify) throw new Error('Expected admin_verify_contractor to reject anonymous call');
  });

  // ----------------------------------------------------------------------------
  // GROUP 5: REAL CONCURRENCY & TRANSACTION ISOLATION (Separate Connections)
  // ----------------------------------------------------------------------------
  await test('Concurrency & Atomicity: Real concurrent proposal selection with 2 separate database clients', async () => {
    const CONC_PKG_ID = '22222222-2222-2222-2222-222222222299';
    const CONC_PROP_A = '33333333-3333-3333-3333-333333333391';
    const CONC_PROP_B = '33333333-3333-3333-3333-333333333392';

    // 1. Prepare open package and two submitted proposals from different approved contractors
    await client.query(`
      INSERT INTO public.project_packages (id, project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days, status)
      VALUES ('${CONC_PKG_ID}', '${PROJECT_ID}', 'Concurrent Test Package', 'turnkey', 'Desc', 'Scope', 2000000, 100, 'open')
      ON CONFLICT (id) DO UPDATE SET status = 'open', assigned_contractor_id = NULL, assigned_proposal_id = NULL;

      INSERT INTO public.proposals (id, package_id, contractor_id, total_price, proposed_duration_days, scope_summary, payment_schedule_terms, status, submitted_at)
      VALUES
        ('${CONC_PROP_A}', '${CONC_PKG_ID}', '${CONTRACTOR1_APPROVED}', 1900000, 95, 'Proposal A', 'Terms A', 'submitted', NOW()),
        ('${CONC_PROP_B}', '${CONC_PKG_ID}', '${CONTRACTOR3_APPROVED}', 1950000, 90, 'Proposal B', 'Terms B', 'submitted', NOW())
      ON CONFLICT (id) DO UPDATE SET status = 'submitted';
    `);

    // 2. Open two completely separate database client connections
    const clientA = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    const clientB = new Client({ host: '127.0.0.1', port: TEST_PORT, user: 'postgres', database: DB_NAME });
    await clientA.connect();
    await clientB.connect();

    try {
      // 3. Initiate competing selection requests concurrently
      const taskA = asUser(LANDOWNER_ID, 'authenticated', async () => {
        return clientA.query(`SELECT public.select_contractor_for_package('${CONC_PKG_ID}', '${CONC_PROP_A}');`);
      }, clientA);

      const taskB = asUser(LANDOWNER_ID, 'authenticated', async () => {
        return clientB.query(`SELECT public.select_contractor_for_package('${CONC_PKG_ID}', '${CONC_PROP_B}');`);
      }, clientB);

      const [resA, resB] = await Promise.allSettled([taskA, taskB]);

      // 4. Assert: Exactly ONE transaction succeeded and ONE failed
      const aSucceeded = resA.status === 'fulfilled';
      const bSucceeded = resB.status === 'fulfilled';

      if ((aSucceeded && bSucceeded) || (!aSucceeded && !bSucceeded)) {
        throw new Error(`Concurrency violation! A status: ${resA.status}, B status: ${resB.status}`);
      }

      // Check winning proposal vs losing proposal in DB
      const propA = await client.query(`SELECT status FROM public.proposals WHERE id = '${CONC_PROP_A}';`);
      const propB = await client.query(`SELECT status FROM public.proposals WHERE id = '${CONC_PROP_B}';`);
      const pkg = await client.query(`SELECT status, assigned_contractor_id, assigned_proposal_id FROM public.project_packages WHERE id = '${CONC_PKG_ID}';`);

      const winningProp = aSucceeded ? propA.rows[0] : propB.rows[0];
      const losingProp = aSucceeded ? propB.rows[0] : propA.rows[0];

      if (winningProp.status !== 'accepted') {
        throw new Error(`Winning proposal should have status 'accepted', got ${winningProp.status}`);
      }
      if (losingProp.status !== 'rejected') {
        const outcome = (result) => result.status === 'fulfilled'
          ? 'fulfilled'
          : `${result.reason?.code || 'error'}: ${result.reason?.message || 'unknown error'}`;
        throw new Error(`Losing proposal should have status 'rejected', got ${losingProp.status}; `
          + `A=${propA.rows[0]?.status}, B=${propB.rows[0]?.status}, package=${pkg.rows[0]?.status}; `
          + `request A=${outcome(resA)}, request B=${outcome(resB)}`);
      }
      if (pkg.rows[0].status !== 'assigned') {
        throw new Error(`Package status should be 'assigned', got ${pkg.rows[0].status}`);
      }

      // Check audit logs consistency
      const auditRes = await client.query(`
        SELECT count(*) as count FROM public.audit_logs
        WHERE entity_id = '${CONC_PKG_ID}' AND action = 'SELECT_CONTRACTOR_PROPOSAL';
      `);
      if (parseInt(auditRes.rows[0].count, 10) !== 1) {
        throw new Error(`Expected exactly 1 audit log record for package assignment, found ${auditRes.rows[0].count}`);
      }
    } finally {
      await clientA.end();
      await clientB.end();
    }
  });

  // ----------------------------------------------------------------------------
  // GROUP 6: ASSIGNED PARTNER ACCESS TO STORAGE & PROFILES
  // ----------------------------------------------------------------------------
  await test('Partner Visibility: Assigned contractor can access project files and landowner profile', async () => {
    // Award PKG1 to CONTRACTOR1_APPROVED
    await asUser(LANDOWNER_ID, 'authenticated', async () => {
      return client.query(`SELECT public.select_contractor_for_package('${PKG1_ID}', '${PROP1_APPROVED}');`);
    });

    // Assigned contractor can now view landowner profile
    const resProfile = await asUser(CONTRACTOR1_APPROVED, 'authenticated', async () => {
      return client.query(`SELECT id, full_name, phone FROM public.profiles WHERE id = '${LANDOWNER_ID}';`);
    });
    if (resProfile.rows.length !== 1) {
      throw new Error(`Assigned contractor could not see landowner profile: ${resProfile.rows.length}`);
    }

    // Assigned contractor CAN access project files
    const resFile = await asUser(CONTRACTOR1_APPROVED, 'authenticated', async () => {
      return client.query(`SELECT * FROM storage.objects WHERE name = '${PROJECT_ID}/private_drawing.dwg';`);
    });
    if (resFile.rows.length !== 1) {
      throw new Error(`Assigned contractor could not access project files: ${resFile.rows.length}`);
    }

    // Unassigned pending contractor CANNOT access private project files
    const resUnassigned = await asUser(CONTRACTOR2_PENDING, 'authenticated', async () => {
      return client.query(`SELECT * FROM storage.objects WHERE name = '${PROJECT_ID}/private_drawing.dwg';`);
    });
    if (resUnassigned.rows.length !== 0) {
      throw new Error(`Unassigned contractor was able to access private project files: ${resUnassigned.rows.length}`);
    }
  });

  await client.end();

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    throw new Error(`${failed} database security test(s) failed`);
  }
  return { passed, failed };
}

// 9. Main Orchestrator
async function main() {
  console.log('======================================================================');
  console.log('BuildMatch Real PostgreSQL Migration & Security Integration Suite');
  console.log('======================================================================');

  assertNoExternalDataDirectory();
  const pgBin = detectPostgresBin();
  console.log('[PostgreSQL Runner] Detected PostgreSQL Binary Dir:', pgBin);

  const postgresName = process.platform === 'win32' ? 'postgres.exe' : 'postgres';
  const binaryVersion = execFileSync(path.join(pgBin, postgresName), ['--version'], {
    encoding: 'utf8',
  }).trim();
  if (!/\(PostgreSQL\)\s+17\.12(?:\s|$)/.test(binaryVersion)) {
    throw new Error(`Unsupported PostgreSQL binary: ${binaryVersion}. PostgreSQL 17.12 is required.`);
  }

  await assertPortAvailable(TEST_PORT);
  TEST_CLUSTER = createOwnedTestCluster({ forbiddenPaths: [projectRoot] });
  TEST_DATA_DIR = TEST_CLUSTER.dataDirectory;
  const databaseNames = [
    createUniqueDatabaseName(TEST_CLUSTER.runId, 1),
    createUniqueDatabaseName(TEST_CLUSTER.runId, 2),
  ];
  console.log('[PostgreSQL Runner] Owned temporary cluster:', TEST_CLUSTER.rootDirectory);
  console.log('[PostgreSQL Runner] Test data directory:', TEST_DATA_DIR);
  console.log('[PostgreSQL Runner] Test port:', TEST_PORT);

  const startTime = Date.now();
  await runWithCleanup(async () => {
    ensureTestClusterInitialized(pgBin, TEST_CLUSTER);
    TEST_SERVER_PROCESS = await ensureServerRunning(
      pgBin,
      TEST_CLUSTER,
      (server) => { TEST_SERVER_PROCESS = server; }
    );

    const verificationClient = new Client({
      host: '127.0.0.1',
      port: TEST_PORT,
      user: 'postgres',
      database: 'postgres',
    });
    await verificationClient.connect();
    const versionResult = await verificationClient.query(
      "SELECT version() AS version, current_setting('server_version_num') AS server_version_num",
    );
    await verificationClient.end();
    const serverVersionNum = Number(versionResult.rows[0].server_version_num);
    if (!Number.isInteger(serverVersionNum) || serverVersionNum < 170000 || serverVersionNum >= 180000) {
      throw new Error(
        `Unsupported PostgreSQL version: ${versionResult.rows[0].version}. PostgreSQL 17.12 is required.`,
      );
    }
    console.log(`[PostgreSQL Runner] Verified PostgreSQL version: ${versionResult.rows[0].version}`);

    DB_NAME = databaseNames[0];
    await executeMigrationCycle(1);
    const firstSecurityResults = await runRealSecurityTests();

    DB_NAME = databaseNames[1];
    await executeMigrationCycle(2);
    const secondSecurityResults = await runRealSecurityTests();

    const totalSeconds = ((Date.now() - startTime) / 1000).toFixed(2);
    const totalTests = firstSecurityResults.passed + secondSecurityResults.passed;
    console.log(`\n======================================================================`);
    console.log(`ALL 2 MIGRATION RUNS AND 2 FULL SECURITY SUITES (${totalTests} TESTS) PASSED (${totalSeconds}s)`);
    console.log(`======================================================================\n`);
  }, async () => {
    await cleanupOwnedTestCluster(TEST_CLUSTER, { server: TEST_SERVER_PROCESS });
    TEST_SERVER_PROCESS = null;
    TEST_CLUSTER = null;
    TEST_DATA_DIR = null;
    DB_NAME = null;
  }, {
    preserveOnError: true,
    onPreserve: () => {
      console.error(
        `[PostgreSQL Runner] Preserving the owned cluster and server for failure diagnosis: ${TEST_CLUSTER.rootDirectory}`
      );
    },
  });
}

main().catch((err) => {
  console.error('\n[FATAL] Test runner failed:', err.message);
  process.exit(1);
});
