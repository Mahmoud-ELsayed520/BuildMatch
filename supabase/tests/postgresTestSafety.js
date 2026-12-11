import path from 'path';

export class TestServerSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TestServerSafetyError';
  }
}

export function canonicalizeDataDirectory(directory, platform = process.platform) {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const resolved = pathApi.normalize(pathApi.resolve(directory));
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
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
