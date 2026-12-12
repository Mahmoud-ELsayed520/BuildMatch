/**
 * Delegates database migration/security validation to the genuine PostgreSQL
 * runner. pg-mem cannot execute real RLS, PL/pgSQL, triggers, or grants.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');
const runner = path.join(__dirname, 'run_real_postgres_tests.js');
const tempDataDir = path.join(os.tmpdir(), `buildmatch-pg-${crypto.randomUUID()}`);
const tempPort = 55433;

const child = spawn(process.execPath, [runner], {
  cwd: projectRoot,
  env: {
    ...process.env,
    PG_DATA_DIR: tempDataDir,
    PG_PORT: String(tempPort),
  },
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  try {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  } catch (error) {
    console.error(`[PostgreSQL Runner] Temporary cluster cleanup warning: ${error.message}`);
  }

  if (signal) {
    process.exitCode = 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
