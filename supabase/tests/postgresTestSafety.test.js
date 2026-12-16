import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import {
  assertNoExternalDataDirectory,
  assertPortAvailable,
  assertTempRootOutside,
  canonicalizeDataDirectory,
  cleanupOwnedTestCluster,
  createIsolatedDatabase,
  createOwnedServerProcess,
  createOwnedTestCluster,
  createUniqueDatabaseName,
  runAfterTestServerIdentity,
  runWithCleanup,
  stopOwnedPostgresServer,
  TestServerSafetyError,
  verifyOwnedServerProcess,
  verifyOwnedTestCluster,
  verifyTestServerIdentity,
} from './postgresTestSafety';

const fixtureRoots = [];
const clusters = [];

function createFixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'buildmatch-safety-fixture-'));
  fixtureRoots.push(root);
  return root;
}

function createCluster(tempRoot = createFixtureRoot()) {
  const cluster = createOwnedTestCluster({ tempRoot });
  clusters.push(cluster);
  return cluster;
}

function createFakeServer(cluster, pid = 12345) {
  const postgresPath = path.join('C:\\Program Files\\PostgreSQL\\17\\bin', 'postgres.exe');
  const child = {
    pid,
    spawnfile: postgresPath,
    spawnargs: [postgresPath, '-D', cluster.dataDirectory, '-p', '55433'],
    exitCode: null,
    signalCode: null,
    killed: false,
    kill: vi.fn(() => {
      child.killed = true;
      child.signalCode = 'SIGTERM';
      return true;
    }),
    once: vi.fn(),
    removeListener: vi.fn(),
  };
  const server = createOwnedServerProcess(child, cluster, {
    postgresPath,
    pgCtlPath: path.join(path.dirname(postgresPath), 'pg_ctl.exe'),
    port: 55433,
  });
  return { server, child };
}

function writePostmasterPid(cluster, pid) {
  fs.writeFileSync(path.join(cluster.dataDirectory, 'postmaster.pid'), `${pid}\n`);
}

afterEach(() => {
  for (const root of fixtureRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
  clusters.length = 0;
});

describe('PostgreSQL test runner safety', () => {
  it('rejects every externally supplied PG_DATA_DIR value', () => {
    expect(() => assertNoExternalDataDirectory({ PG_DATA_DIR: '' }))
      .toThrow(TestServerSafetyError);
    expect(() => assertNoExternalDataDirectory({}))
      .not.toThrow();
  });

  it('refuses to create temporary clusters inside protected roots', () => {
    const root = createFixtureRoot();
    const protectedRoot = path.join(root, 'dist');
    const nestedTempRoot = path.join(protectedRoot, 'test-output');
    fs.mkdirSync(nestedTempRoot, { recursive: true });

    expect(() => assertTempRootOutside(nestedTempRoot, [protectedRoot]))
      .toThrow(TestServerSafetyError);
  });

  it('creates a new cluster without changing an existing user-owned directory', async () => {
    const root = createFixtureRoot();
    const existingDirectory = path.join(root, 'user-owned-data');
    fs.mkdirSync(existingDirectory);
    const existingFile = path.join(existingDirectory, 'keep.txt');
    fs.writeFileSync(existingFile, 'preserve');

    const cluster = createCluster(root);
    expect(cluster.rootDirectory).not.toBe(existingDirectory);
    await cleanupOwnedTestCluster(cluster);
    expect(fs.readFileSync(existingFile, 'utf8')).toBe('preserve');
  });

  it('creates distinct temporary cluster roots for separate executions', async () => {
    const root = createFixtureRoot();
    const first = createCluster(root);
    const second = createCluster(root);

    expect(first.runId).not.toBe(second.runId);
    expect(first.rootDirectory).not.toBe(second.rootDirectory);
    await cleanupOwnedTestCluster(first);
    await cleanupOwnedTestCluster(second);
  });

  it('validates the run identifier and canonical path in the ownership marker', async () => {
    const cluster = createCluster();
    const originalMarker = fs.readFileSync(cluster.markerPath, 'utf8');
    const marker = JSON.parse(originalMarker);
    marker.runId = crypto.randomUUID();
    fs.writeFileSync(cluster.markerPath, JSON.stringify(marker));

    expect(() => verifyOwnedTestCluster(cluster)).toThrow(TestServerSafetyError);
    fs.writeFileSync(cluster.markerPath, originalMarker);
    await cleanupOwnedTestCluster(cluster);
  });

  it('refuses to recursively clean a directory without an in-memory owner and valid marker', async () => {
    const root = createFixtureRoot();
    const userDirectory = path.join(root, 'existing-data');
    fs.mkdirSync(userDirectory);
    const userFile = path.join(userDirectory, 'keep.txt');
    fs.writeFileSync(userFile, 'preserve');
    const removeDirectory = vi.fn();

    await expect(cleanupOwnedTestCluster({
      rootDirectory: userDirectory,
      dataDirectory: userDirectory,
      tempRoot: root,
      markerPath: path.join(userDirectory, '.buildmatch-test-owner.json'),
    }, { removeDirectory })).rejects.toBeInstanceOf(TestServerSafetyError);

    expect(removeDirectory).not.toHaveBeenCalled();
    expect(fs.readFileSync(userFile, 'utf8')).toBe('preserve');
  });

  it('refuses to stop a process whose postmaster PID is not the owned child PID', async () => {
    const cluster = createCluster();
    const { server, child } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid + 1);
    const runCommand = vi.fn();

    await expect(stopOwnedPostgresServer(server, { runCommand }))
      .rejects.toBeInstanceOf(TestServerSafetyError);

    expect(runCommand).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('escalates a failed graceful stop only after verifying the owned PID', async () => {
    const cluster = createCluster();
    const { server, child } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid);
    const runCommand = vi.fn((executable, args) => {
      if (args[0] === 'status') return `pg_ctl: server is running (PID: ${server.pid})`;
      throw new Error('graceful stop timed out');
    });

    await stopOwnedPostgresServer(server, {
      runCommand,
      waitForExit: async () => {
        child.exitCode = 1;
        fs.rmSync(path.join(cluster.dataDirectory, 'postmaster.pid'));
      },
    });

    expect(runCommand).toHaveBeenCalledTimes(2);
    expect(child.kill).toHaveBeenCalledOnce();
  });

  it('refuses an occupied port without connecting to or terminating its listener', async () => {
    const listener = net.createServer();
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const { port } = listener.address();

    await expect(assertPortAvailable(port)).rejects.toBeInstanceOf(TestServerSafetyError);
    expect(listener.listening).toBe(true);
    await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  });

  it('removes a partially initialized owned cluster after initialization fails', async () => {
    const cluster = createCluster();
    const initializationError = new Error('initdb failed');

    await expect(runWithCleanup(
      async () => { throw initializationError; },
      async () => cleanupOwnedTestCluster(cluster)
    )).rejects.toBe(initializationError);

    expect(fs.existsSync(cluster.rootDirectory)).toBe(false);
  });

  it('cleans up a successful owned server lifecycle after verified graceful stop', async () => {
    const cluster = createCluster();
    const { server, child } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid);
    const runCommand = vi.fn((executable, args) => {
      if (args[0] === 'status') return `pg_ctl: server is running (PID: ${server.pid})`;
      child.exitCode = 0;
      fs.rmSync(path.join(cluster.dataDirectory, 'postmaster.pid'));
      return 'server stopped';
    });

    await cleanupOwnedTestCluster(cluster, {
      server,
      stopServer: (ownedServer) => stopOwnedPostgresServer(ownedServer, {
        runCommand,
        waitForExit: async () => {},
      }),
    });

    expect(runCommand).toHaveBeenCalledTimes(2);
    expect(runCommand.mock.calls[0][1][0]).toBe('status');
    expect(runCommand.mock.calls[1][1]).toContain('stop');
    expect(fs.existsSync(cluster.rootDirectory)).toBe(false);
  });

  it('cleans up an owned process that failed before writing a postmaster PID', async () => {
    const cluster = createCluster();
    const { server, child } = createFakeServer(cluster);

    await cleanupOwnedTestCluster(cluster, {
      server,
      stopServer: (ownedServer) => stopOwnedPostgresServer(ownedServer, {
        waitForExit: async () => {
          child.exitCode = 1;
        },
      }),
    });

    expect(child.kill).toHaveBeenCalledOnce();
    expect(fs.existsSync(cluster.rootDirectory)).toBe(false);
  });

  it('cleans only its owned server when startup times out before readiness', async () => {
    const cluster = createCluster();
    const { server, child } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid);
    const startupError = new Error('server readiness timed out');
    const runCommand = vi.fn((executable, args) => {
      if (args[0] === 'status') return `pg_ctl: server is running (PID: ${server.pid})`;
      child.exitCode = 0;
      fs.rmSync(path.join(cluster.dataDirectory, 'postmaster.pid'));
      return 'server stopped';
    });

    await expect(runWithCleanup(
      async () => { throw startupError; },
      async () => cleanupOwnedTestCluster(cluster, {
        server,
        stopServer: (ownedServer) => stopOwnedPostgresServer(ownedServer, {
          runCommand,
          waitForExit: async () => {},
        }),
      })
    )).rejects.toBe(startupError);

    expect(runCommand).toHaveBeenCalledTimes(2);
    expect(fs.existsSync(cluster.rootDirectory)).toBe(false);
  });

  it('preserves both the original test error and a cleanup error', async () => {
    const originalError = new Error('migration failed');
    const cleanupError = new Error('shutdown failed');

    await expect(runWithCleanup(
      async () => { throw originalError; },
      async () => { throw cleanupError; }
    )).rejects.toMatchObject({
      message: expect.stringContaining('migration failed'),
      cause: originalError,
    });
  });

  it('can preserve a failed test cluster until its evidence is captured', async () => {
    const originalError = new Error('assertion failed');
    const cleanup = vi.fn();
    const onPreserve = vi.fn();

    await expect(runWithCleanup(
      async () => { throw originalError; },
      cleanup,
      { preserveOnError: true, onPreserve }
    )).rejects.toBe(originalError);

    expect(cleanup).not.toHaveBeenCalled();
    expect(onPreserve).toHaveBeenCalledWith(originalError);
  });

  it('generates different database identifiers for each run and cycle', () => {
    const runId = crypto.randomUUID();
    const first = createUniqueDatabaseName(runId, 1);
    const second = createUniqueDatabaseName(runId, 2);
    const otherRun = createUniqueDatabaseName(crypto.randomUUID(), 1);

    expect(first).not.toBe(second);
    expect(first).not.toBe(otherRun);
    expect(first).toMatch(/^buildmatch_[a-f0-9]{32}_c1$/);
  });

  it('does not create a database on a server with a different version or data directory', async () => {
    const cluster = createCluster();
    const { server } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid);
    const client = {
      query: vi.fn().mockResolvedValue({
        rows: [{ server_version: '17.12', data_directory: 'C:\\user\\postgres-data' }],
      }),
    };
    const databaseName = createUniqueDatabaseName(server.runId, 1);

    await expect(createIsolatedDatabase(client, server, databaseName))
      .rejects.toBeInstanceOf(TestServerSafetyError);

    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).not.toMatch(/CREATE DATABASE/i);
  });

  it('creates the unique database only after the owned server identity is verified', async () => {
    const cluster = createCluster();
    const { server } = createFakeServer(cluster);
    writePostmasterPid(cluster, server.pid);
    const client = {
      query: vi.fn(async (query) => {
        if (query.includes('current_setting')) {
          return {
            rows: [{
              server_version: '17.12',
              data_directory: cluster.dataDirectory,
            }],
          };
        }
        return { rows: [] };
      }),
    };
    const databaseName = createUniqueDatabaseName(server.runId, 1);

    await createIsolatedDatabase(client, server, databaseName);

    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls[1][0]).toBe(`CREATE DATABASE "${databaseName}";`);
  });

  it('retains the Windows path normalization guard', () => {
    expect(canonicalizeDataDirectory('d:/isolated/PG17/../data'))
      .toBe(canonicalizeDataDirectory('D:\\isolated\\data'));
  });

  it('does not invoke guarded operations when the PostgreSQL version differs', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{
        server_version: '18.0',
        data_directory: 'D:/isolated/data',
      }] }),
    };
    const operation = vi.fn();

    await expect(runAfterTestServerIdentity(client, 'D:\\isolated\\data', operation))
      .rejects.toBeInstanceOf(TestServerSafetyError);

    expect(operation).not.toHaveBeenCalled();
  });
});
