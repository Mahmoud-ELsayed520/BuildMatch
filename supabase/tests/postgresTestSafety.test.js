import { describe, expect, it, vi } from 'vitest';
import {
  canonicalizeDataDirectory,
  runAfterTestServerIdentity,
  TestServerSafetyError,
  verifyTestServerIdentity,
} from './postgresTestSafety';

describe('PostgreSQL test runner identity guard', () => {
  it('normalizes Windows separators and case for canonical path comparison', () => {
    expect(canonicalizeDataDirectory('d:/isolated/PG17/../data'))
      .toBe(canonicalizeDataDirectory('D:\\isolated\\data'));
  });

  it('does not invoke database operations when the PostgreSQL version differs', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{
        server_version: '18.0',
        data_directory: 'D:/isolated/data',
      }] }),
    };
    const destructiveDatabaseOperation = vi.fn();

    await expect(runAfterTestServerIdentity(
      client,
      'D:\\isolated\\data',
      destructiveDatabaseOperation
    )).rejects.toBeInstanceOf(TestServerSafetyError);

    expect(destructiveDatabaseOperation).not.toHaveBeenCalled();
  });

  it('rejects a newly started PostgreSQL server on a different data directory', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{
        server_version: '17.12',
        data_directory: 'D:/other-cluster/data',
      }] }),
    };

    await expect(verifyTestServerIdentity(client, 'D:\\isolated\\data'))
      .rejects.toBeInstanceOf(TestServerSafetyError);
  });

  it('does not invoke database drop/recreate work when server identity mismatches', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{
        server_version: '17.12',
        data_directory: 'D:/other-cluster/data',
      }] }),
    };
    const destructiveDatabaseOperation = vi.fn();

    await expect(runAfterTestServerIdentity(
      client,
      'D:\\isolated\\data',
      destructiveDatabaseOperation
    )).rejects.toBeInstanceOf(TestServerSafetyError);

    expect(client.query).toHaveBeenCalledTimes(1);
    expect(destructiveDatabaseOperation).not.toHaveBeenCalled();
  });

  it('allows operations only after PostgreSQL version and data directory match', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{
        server_version: '17.12',
        data_directory: 'D:/isolated/data',
      }] }),
    };
    const guardedOperation = vi.fn().mockResolvedValue('created');

    await expect(runAfterTestServerIdentity(client, 'D:\\isolated\\data', guardedOperation))
      .resolves.toBe('created');
    expect(guardedOperation).toHaveBeenCalledOnce();
  });
});
