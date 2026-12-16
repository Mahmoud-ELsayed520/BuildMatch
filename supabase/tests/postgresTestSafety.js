import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';

const OWNER_MARKER = '.buildmatch-test-owner.json';
const ownedClusters = new WeakSet();
const ownedServerProcesses = new WeakSet();

export class TestServerSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TestServerSafetyError';
  }
}

function samePath(left, right) {
  const normalize = (value) => path.resolve(value);
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function isChildPath(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative !== ''
    && relative !== '.'
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

export function canonicalizeDataDirectory(directory) {
  return path.win32.normalize(path.win32.resolve(directory)).toLowerCase();
}

export function assertNoExternalDataDirectory(env = process.env) {
  if (Object.prototype.hasOwnProperty.call(env, 'PG_DATA_DIR')) {
    throw new TestServerSafetyError(
      'PG_DATA_DIR is not supported. The database test runner only uses its own newly created temporary cluster.'
    );
  }
}

export function getTestPort(env = process.env) {
  const rawPort = env.PG_PORT === undefined ? '55433' : String(env.PG_PORT);
  if (!/^\d+$/.test(rawPort)) {
    throw new TestServerSafetyError('PG_PORT must be an integer between 1 and 65535.');
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TestServerSafetyError('PG_PORT must be an integer between 1 and 65535.');
  }
  return port;
}

export function assertTempRootOutside(tempRoot, forbiddenPaths = []) {
  const canonicalTempRoot = fs.realpathSync(tempRoot);
  for (const forbiddenPath of forbiddenPaths) {
    const resolvedForbiddenPath = fs.existsSync(forbiddenPath)
      ? fs.realpathSync(forbiddenPath)
      : path.resolve(forbiddenPath);
    if (samePath(canonicalTempRoot, resolvedForbiddenPath)
      || isChildPath(resolvedForbiddenPath, canonicalTempRoot)) {
      throw new TestServerSafetyError(
        `Refusing to create a test cluster inside a protected directory: ${resolvedForbiddenPath}`
      );
    }
  }
  return canonicalTempRoot;
}

export function createOwnedTestCluster({
  tempRoot = os.tmpdir(),
  runId = crypto.randomUUID(),
  forbiddenPaths = [],
} = {}) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)) {
    throw new TestServerSafetyError('A valid unique run identifier is required for a temporary cluster.');
  }

  const canonicalTempRoot = assertTempRootOutside(tempRoot, forbiddenPaths);
  const clusterRoot = fs.mkdtempSync(path.join(canonicalTempRoot, `buildmatch-pg17-${runId}-`));
  const canonicalRoot = fs.realpathSync(clusterRoot);
  const dataDirectory = path.join(canonicalRoot, 'data');
  const markerPath = path.join(canonicalRoot, OWNER_MARKER);
  const ownershipToken = crypto.randomBytes(32).toString('hex');
  let cluster = null;

  try {
    fs.mkdirSync(dataDirectory);
    const canonicalDataDirectory = fs.realpathSync(dataDirectory);
    const marker = {
      formatVersion: 1,
      runId,
      canonicalRoot,
      canonicalDataDirectory,
      ownershipToken,
    };
    fs.writeFileSync(markerPath, JSON.stringify(marker), { flag: 'wx' });

    cluster = Object.freeze({
      runId,
      ownershipToken,
      tempRoot: canonicalTempRoot,
      rootDirectory: canonicalRoot,
      dataDirectory: canonicalDataDirectory,
      markerPath,
    });
    ownedClusters.add(cluster);
    verifyOwnedTestCluster(cluster);
    return cluster;
  } catch (error) {
    try {
      if (cluster) {
        verifyOwnedTestCluster(cluster);
        fs.rmSync(canonicalRoot, { recursive: true, force: false });
        ownedClusters.delete(cluster);
      } else {
        fs.rmdirSync(dataDirectory);
        fs.rmdirSync(canonicalRoot);
      }
    } catch (cleanupError) {
      throw new Error(
        `Could not establish temporary cluster ownership: ${error.message}. ` +
        `The partially created directory was left untouched: ${canonicalRoot}. ` +
        `Cleanup error: ${cleanupError.message}`
      );
    }
    throw error;
  }
}

export function verifyOwnedTestCluster(cluster) {
  if (!cluster || !ownedClusters.has(cluster)) {
    throw new TestServerSafetyError('Refusing to use or clean a cluster not created by this test execution.');
  }

  let rootStats;
  let dataStats;
  let markerStats;
  let marker;
  try {
    rootStats = fs.lstatSync(cluster.rootDirectory);
    dataStats = fs.lstatSync(cluster.dataDirectory);
    markerStats = fs.lstatSync(cluster.markerPath);
    marker = JSON.parse(fs.readFileSync(cluster.markerPath, 'utf8'));
  } catch (error) {
    throw new TestServerSafetyError(`Temporary cluster ownership could not be verified: ${error.message}`);
  }

  const canonicalRoot = fs.realpathSync(cluster.rootDirectory);
  const canonicalDataDirectory = fs.realpathSync(cluster.dataDirectory);
  const canonicalTempRoot = fs.realpathSync(cluster.tempRoot);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()
    || !dataStats.isDirectory() || dataStats.isSymbolicLink()
    || !markerStats.isFile() || markerStats.isSymbolicLink()
    || !samePath(canonicalRoot, cluster.rootDirectory)
    || !samePath(canonicalDataDirectory, cluster.dataDirectory)
    || !isChildPath(canonicalTempRoot, canonicalRoot)
    || !samePath(cluster.dataDirectory, path.join(cluster.rootDirectory, 'data'))
    || marker.formatVersion !== 1
    || marker.runId !== cluster.runId
    || marker.ownershipToken !== cluster.ownershipToken
    || !samePath(marker.canonicalRoot, canonicalRoot)
    || !samePath(marker.canonicalDataDirectory, canonicalDataDirectory)) {
    throw new TestServerSafetyError('Temporary cluster ownership marker or canonical path did not match.');
  }

  return canonicalDataDirectory;
}

export function readPostmasterPid(dataDirectory) {
  const pidFile = path.join(dataDirectory, 'postmaster.pid');
  let stats;
  try {
    stats = fs.lstatSync(pidFile);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new TestServerSafetyError(`Could not inspect PostgreSQL process identity: ${error.message}`);
  }

  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new TestServerSafetyError('Refusing to trust an invalid PostgreSQL postmaster.pid file.');
  }

  const firstLine = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/, 1)[0].trim();
  if (!/^\d+$/.test(firstLine)) {
    throw new TestServerSafetyError('PostgreSQL postmaster.pid did not contain a valid process ID.');
  }
  return Number(firstLine);
}

export function createOwnedServerProcess(child, cluster, { postgresPath, pgCtlPath, port }) {
  verifyOwnedTestCluster(cluster);
  if (!child || !Number.isInteger(child.pid) || child.pid < 1) {
    throw new TestServerSafetyError('The PostgreSQL child process did not expose a valid process ID.');
  }

  const executablePath = path.resolve(postgresPath);
  if (!child.spawnfile || !samePath(child.spawnfile, executablePath)) {
    throw new TestServerSafetyError('The spawned process executable did not match the selected PostgreSQL binary.');
  }

  const args = Array.isArray(child.spawnargs) ? child.spawnargs : [];
  const dataIndex = args.indexOf('-D');
  const portIndex = args.indexOf('-p');
  if (dataIndex < 0 || !samePath(args[dataIndex + 1], cluster.dataDirectory)
    || portIndex < 0 || args[portIndex + 1] !== String(port)) {
    throw new TestServerSafetyError('The spawned PostgreSQL process arguments did not match the owned test cluster.');
  }

  const server = Object.freeze({
    child,
    pid: child.pid,
    runId: cluster.runId,
    cluster,
    postgresPath: executablePath,
    pgCtlPath: path.resolve(pgCtlPath),
    port,
  });
  ownedServerProcesses.add(server);
  verifyOwnedServerProcess(server);
  return server;
}

export function verifyOwnedServerProcess(server, { requireRunning = false, requirePostmasterPid = false } = {}) {
  if (!server || !ownedServerProcesses.has(server)
    || !server.cluster || server.runId !== server.cluster.runId) {
    throw new TestServerSafetyError('Refusing to control a process not created by this test execution.');
  }
  verifyOwnedTestCluster(server.cluster);

  const child = server.child;
  if (child.pid !== server.pid
    || !child.spawnfile
    || !samePath(child.spawnfile, server.postgresPath)) {
    throw new TestServerSafetyError('PostgreSQL child process identity changed; refusing to control it.');
  }

  const args = Array.isArray(child.spawnargs) ? child.spawnargs : [];
  const dataIndex = args.indexOf('-D');
  const portIndex = args.indexOf('-p');
  if (dataIndex < 0 || !samePath(args[dataIndex + 1], server.cluster.dataDirectory)
    || portIndex < 0 || args[portIndex + 1] !== String(server.port)) {
    throw new TestServerSafetyError('PostgreSQL child process arguments changed; refusing to control it.');
  }

  const running = child.exitCode === null && child.signalCode === null && child.killed !== true;
  if (requireRunning && !running) {
    throw new TestServerSafetyError('The owned PostgreSQL child process is no longer running.');
  }

  const postmasterPid = readPostmasterPid(server.cluster.dataDirectory);
  if (requirePostmasterPid && postmasterPid !== server.pid) {
    throw new TestServerSafetyError('The PostgreSQL server PID did not match the owned child process.');
  }
  if (postmasterPid !== null && postmasterPid !== server.pid) {
    throw new TestServerSafetyError('The cluster PID file belongs to a different process.');
  }

  return { running, postmasterPid };
}

export async function assertPortAvailable(port, host = '127.0.0.1') {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TestServerSafetyError('Cannot check an invalid PostgreSQL test port.');
  }

  const server = net.createServer();
  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      if (error.code === 'EADDRINUSE') {
        reject(new TestServerSafetyError(`Port ${port} is already occupied; no existing service was contacted or stopped.`));
      } else {
        reject(error);
      }
    };
    const onListening = () => {
      server.removeListener('error', onError);
      server.close((error) => (error ? reject(error) : resolve()));
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen({ host, port, exclusive: true });
  });
}

export function createUniqueDatabaseName(runId, cycleNumber) {
  const compactRunId = String(runId).replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compactRunId)
    || !Number.isInteger(cycleNumber)
    || cycleNumber < 1
    || cycleNumber > 2) {
    throw new TestServerSafetyError('Cannot create a database name without a valid run ID and migration cycle.');
  }
  return `buildmatch_${compactRunId}_c${cycleNumber}`;
}

export async function createIsolatedDatabase(client, server, databaseName) {
  verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
  const expectedName = createUniqueDatabaseName(server.runId, Number(databaseName.slice(-1)));
  if (databaseName !== expectedName) {
    throw new TestServerSafetyError('Refusing to create a database without this run’s unique database name.');
  }

  await runAfterTestServerIdentity(client, server.cluster.dataDirectory, async () => {
    verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
    await client.query(`CREATE DATABASE "${databaseName}";`);
  });
}

export async function stopOwnedPostgresServer(server, {
  runCommand = (executable, args) => execFileSync(executable, args, { encoding: 'utf8' }),
  waitForExit = waitForChildProcessExit,
} = {}) {
  const identity = verifyOwnedServerProcess(server, { requireRunning: true });

  if (identity.postmasterPid === null) {
    if (!server.child.kill()) {
      throw new TestServerSafetyError('Could not signal the owned PostgreSQL process during failed startup.');
    }
    await waitForExit(server.child);
    return;
  }

  let statusOutput;
  try {
    statusOutput = String(runCommand(server.pgCtlPath, [
      'status', '-D', server.cluster.dataDirectory,
    ]));
  } catch (statusError) {
    verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
    if (!server.child.kill()) {
      throw new Error(
        `Could not verify graceful shutdown status (${statusError.message}) or signal the owned process.`
      );
    }
    await waitForExit(server.child);
    return;
  }
  const statusPid = Number(statusOutput.match(/\bPID:\s*(\d+)\b/i)?.[1]);
  if (statusPid !== server.pid) {
    throw new TestServerSafetyError('pg_ctl did not confirm the owned PostgreSQL process; refusing shutdown.');
  }

  verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
  try {
    runCommand(server.pgCtlPath, [
      '-D', server.cluster.dataDirectory, '-m', 'fast', '-w', 'stop',
    ]);
  } catch (gracefulError) {
    if (server.child.exitCode === null && server.child.signalCode === null) {
      verifyOwnedServerProcess(server, { requireRunning: true, requirePostmasterPid: true });
      if (!server.child.kill()) {
        throw new Error(
          `Graceful PostgreSQL shutdown failed: ${gracefulError.message}. ` +
          'The owned process could not be escalated safely.'
        );
      }
    }
  }
  await waitForExit(server.child);
}

export async function cleanupOwnedTestCluster(cluster, {
  server = null,
  stopServer = stopOwnedPostgresServer,
  removeDirectory = fs.rmSync,
} = {}) {
  verifyOwnedTestCluster(cluster);
  const postmasterPid = readPostmasterPid(cluster.dataDirectory);

  if (server) {
    const identity = verifyOwnedServerProcess(server);
    if (server.cluster !== cluster) {
      throw new TestServerSafetyError('The server process does not belong to the owned temporary cluster.');
    }
    if (identity.running) {
      await stopServer(server);
    }
    if (server.child.exitCode === null && server.child.signalCode === null) {
      throw new TestServerSafetyError('The owned PostgreSQL process is still running; preserving its data directory.');
    }
    const remainingPid = readPostmasterPid(cluster.dataDirectory);
    if (remainingPid !== null) {
      throw new TestServerSafetyError(
        'The PostgreSQL PID file remains after shutdown; preserving the temporary data directory.'
      );
    }
  } else if (postmasterPid !== null) {
    throw new TestServerSafetyError('A PostgreSQL PID file exists without an owned process handle; preserving the directory.');
  }

  verifyOwnedTestCluster(cluster);
  removeDirectory(cluster.rootDirectory, { recursive: true, force: false });
  ownedClusters.delete(cluster);
}

export async function runWithCleanup(operation, cleanup, { preserveOnError = false, onPreserve } = {}) {
  let result;
  let runError;
  try {
    result = await operation();
  } catch (error) {
    runError = error;
  }

  if (runError && preserveOnError) {
    if (onPreserve) onPreserve(runError);
    throw runError;
  }

  let cleanupError;
  try {
    await cleanup();
  } catch (error) {
    cleanupError = error;
  }

  if (runError && cleanupError) {
    throw new Error(
      `Test execution failed: ${runError.message}. Cleanup also failed: ${cleanupError.message}`,
      { cause: runError }
    );
  }
  if (cleanupError) throw cleanupError;
  if (runError) throw runError;
  return result;
}

export async function waitForChildProcessExit(child, timeoutMs = 10000) {
  if (child.exitCode !== null || child.signalCode !== null) return;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      reject(new Error('Timed out waiting for the PostgreSQL test process to stop.'));
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };
    child.once('exit', onExit);
  });
}

export async function verifyTestServerIdentity(client, expectedDataDir) {
  const { rows } = await client.query(
    "SELECT current_setting('data_directory') AS data_directory, current_setting('server_version') AS server_version;"
  );
  const server = rows[0];

  if (server.server_version !== '17.12') {
    throw new TestServerSafetyError(
      `Refusing to run migration validation on PostgreSQL ${server.server_version}; PostgreSQL 17.12 is required.`
    );
  }

  const actualDataDir = canonicalizeDataDirectory(server.data_directory);
  const expectedDir = canonicalizeDataDirectory(expectedDataDir);
  if (actualDataDir !== expectedDir) {
    throw new TestServerSafetyError(
      `Refusing to use PostgreSQL outside the isolated test cluster. Expected ${expectedDir}, connected to ${actualDataDir}.`
    );
  }
}

export async function runAfterTestServerIdentity(client, expectedDataDir, operation) {
  await verifyTestServerIdentity(client, expectedDataDir);
  return operation();
}
