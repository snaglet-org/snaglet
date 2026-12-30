/**
 * Two writers can ingest the same path at once (a full sweep's reconcile and
 * the project's live watcher, or a backfill). Both find no row, and the
 * second INSERT hits the (project_id, relative_path) unique key. That writer
 * must update the row the first one inserted instead of failing the run.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

type QueryResult = { rows: Array<Record<string, unknown>>; rowCount?: number };
const poolQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<QueryResult>>();
const txQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<QueryResult>>();
const touch = jest.fn<(id: string) => Promise<void>>();

jest.mock('@snaglet/db/db', () => ({
  getDb: () => ({ query: jest.fn() }),
  transaction: async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) =>
    fn({ query: txQuery }),
}));

jest.mock('@snaglet/db/tables/nodes', () => ({
  Nodes: {
    ensure: async (id: string) => id,
    touch: (id: string) => touch(id),
  },
}));

import { Files } from '@snaglet/db/tables/files';

const theirRow = {
  id: 'file-theirs',
  project_id: 'project-1',
  relative_path: 'PaintUpdate.test',
  content_hash: 'hash-theirs',
  size_bytes: '3',
  container_id: 'project-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function uniqueViolation(): Error {
  return Object.assign(
    new Error(
      'duplicate key value violates unique constraint "files_project_id_relative_path_key"'
    ),
    { code: '23505', constraint: 'files_project_id_relative_path_key' }
  );
}

beforeEach(() => {
  poolQuery.mockReset();
  txQuery.mockReset();
  touch.mockReset();
  // Instance property over the prototype getter: the model's queries go here.
  Reflect.defineProperty(Files, 'pool', { configurable: true, get: () => ({ query: poolQuery }) });
});

describe('Files.upsertByPath', () => {
  it('updates the row a concurrent writer inserted for the same path', async () => {
    let inserted = false;
    txQuery.mockImplementation(async (sql) => {
      if (sql.trim().startsWith('INSERT INTO')) {
        inserted = true;
        throw uniqueViolation();
      }
      return { rows: [], rowCount: 0 };
    });
    // The first lookup misses; once the INSERT has lost the race, the other
    // writer's row is visible.
    poolQuery.mockImplementation(async (sql) => {
      if (sql.trim().startsWith('UPDATE')) return { rows: [], rowCount: 1 };
      return { rows: inserted ? [theirRow] : [], rowCount: inserted ? 1 : 0 };
    });

    const row = await Files.upsertByPath({
      projectId: 'project-1',
      relativePath: 'PaintUpdate.test',
      contentHash: 'hash-mine',
      sizeBytes: 5,
      containerId: 'project-1',
    });

    const update = poolQuery.mock.calls.find(([sql]) => sql.trim().startsWith('UPDATE'));
    expect(update?.[1]).toEqual(['file-theirs', 'hash-mine', 5]);
    expect(touch).toHaveBeenCalledWith('file-theirs');
    expect(row.id).toBe('file-theirs');
  });

  it('rethrows other insert errors', async () => {
    txQuery.mockImplementation(async (sql) => {
      if (sql.trim().startsWith('INSERT INTO')) {
        throw Object.assign(new Error('violates foreign key constraint'), { code: '23503' });
      }
      return { rows: [], rowCount: 0 };
    });
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(
      Files.upsertByPath({ projectId: 'project-1', relativePath: 'a.txt', contentHash: 'h' })
    ).rejects.toThrow('violates foreign key constraint');
  });
});
