import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PostgresAdapter } from '@snaglet/db/adapters/postgres';
import { migrationFiles, resolveMigrationsDir } from '@snaglet/db/migration-files';
import { applyPendingMigrations } from '@snaglet/db/migrations';
import { createEmptyTestDatabase, type EmptyTestDatabase } from '../../../support/pgTestCluster';

const migration = '0010_memories_outlive_threads.sql';

/**
 * Upgrade a database built by the migrations before 0010, where archiving a
 * thread archived its memories, and check what 0010 restores and what it
 * leaves alone.
 */
describe('upgrade a database whose archived threads archived their memories', () => {
  let target: EmptyTestDatabase;
  let db: PostgresAdapter;

  const rows = async <T>(sql: string, params: unknown[] = []) =>
    (await db.query(sql, params)).rows as T[];
  const archivedState = async () =>
    rows<{ id: string; archived: boolean; archived_at: string | null }>(
      `SELECT id, archived, archived_at::text AS archived_at FROM public.nodes
        WHERE type = 'memory' ORDER BY id`
    );

  beforeEach(async () => {
    target = createEmptyTestDatabase('memories_outlive_threads');
    db = new PostgresAdapter({ connectionString: target.url });
    await db.exec(
      `CREATE TABLE public._migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`
    );
    for (const name of migrationFiles().filter((file) => file < migration)) {
      await db.exec(readFileSync(join(resolveMigrationsDir(), name), 'utf8'));
      await db.query('INSERT INTO public._migrations(name) VALUES ($1)', [name]);
    }

    await db.exec(`
      INSERT INTO public.agents(id, name) VALUES ('agent-1', 'Ada');
      INSERT INTO public.nodes(id, type) VALUES
        ('thread-archived', 'thread'), ('thread-live', 'thread'), ('thread-restored', 'thread'),
        ('memory-cascaded', 'memory'), ('memory-own', 'memory'),
        ('memory-live', 'memory'), ('memory-orphan', 'memory'), ('memory-restored', 'memory');
      INSERT INTO public.threads(id, title) VALUES
        ('thread-archived', 'A'), ('thread-live', 'L'), ('thread-restored', 'R');
      INSERT INTO public.memories(id, agent_id, content, source_thread_id) VALUES
        ('memory-cascaded', 'agent-1', 'from the archived thread', 'thread-archived'),
        ('memory-own', 'agent-1', 'archived on its own first', 'thread-archived'),
        ('memory-live', 'agent-1', 'from a live thread', 'thread-live'),
        ('memory-orphan', 'agent-1', 'archived, no thread', NULL),
        ('memory-restored', 'agent-1', 'thread archived then restored', 'thread-restored');

      -- Archived on its own, before its thread: the cascade skips it (it is
      -- already archived), so its archived_at differs from the thread's.
      UPDATE public.nodes SET archived = true, archived_at = now() - interval '2 days'
       WHERE id = 'memory-own';
      UPDATE public.nodes SET archived = true, archived_at = now() - interval '3 days'
       WHERE id = 'memory-orphan';
      -- The old trigger archives memory-cascaded with the thread's stamp.
      UPDATE public.nodes SET archived = true, archived_at = now() - interval '1 day'
       WHERE id = 'thread-archived';
      -- Archived and restored: the trigger restored its memory too.
      UPDATE public.nodes SET archived = true, archived_at = now() - interval '4 days'
       WHERE id = 'thread-restored';
      UPDATE public.nodes SET archived = false, archived_at = NULL WHERE id = 'thread-restored';
    `);
  });

  afterEach(async () => {
    try {
      await db?.end();
    } finally {
      target?.drop();
    }
  });

  it('the old trigger archived the memory with its thread (the fixture holds)', async () => {
    const [thread] = await rows<{ archived_at: string }>(
      `SELECT archived_at::text AS archived_at FROM public.nodes WHERE id = 'thread-archived'`
    );
    expect(await archivedState()).toEqual([
      { id: 'memory-cascaded', archived: true, archived_at: thread!.archived_at },
      { id: 'memory-live', archived: false, archived_at: null },
      { id: 'memory-orphan', archived: true, archived_at: expect.any(String) },
      { id: 'memory-own', archived: true, archived_at: expect.any(String) },
      { id: 'memory-restored', archived: false, archived_at: null },
    ]);
  });

  it('restores only the memories archived with their thread, and stops the cascade', async () => {
    const before = await archivedState();
    await applyPendingMigrations(db);

    const after = await archivedState();
    expect(after).toEqual([
      { id: 'memory-cascaded', archived: false, archived_at: null },
      { id: 'memory-live', archived: false, archived_at: null },
      before.find((m) => m.id === 'memory-orphan'),
      before.find((m) => m.id === 'memory-own'),
      { id: 'memory-restored', archived: false, archived_at: null },
    ]);

    // Archiving a thread now leaves its memory active.
    await db.exec(
      `UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = 'thread-live'`
    );
    expect(await rows(`SELECT archived FROM public.nodes WHERE id = 'memory-live'`)).toEqual([
      { archived: false },
    ]);
    expect(
      await rows(
        `SELECT 1 FROM pg_proc WHERE proname = 'cascade_archive_thread_memories'
         UNION ALL
         SELECT 1 FROM pg_trigger WHERE tgname = 'trg_b3_cascade_thread_memories'`
      )
    ).toEqual([]);
  });

  it('deleting a thread keeps its memories and clears their source thread', async () => {
    await applyPendingMigrations(db);

    await db.exec(`DELETE FROM public.nodes WHERE id IN ('thread-archived', 'thread-live')`);

    expect(
      await rows(
        `SELECT m.id, m.source_thread_id, n.archived FROM public.memories m
           JOIN public.nodes n ON n.id = m.id
          WHERE m.id IN ('memory-cascaded', 'memory-own', 'memory-live') ORDER BY m.id`
      )
    ).toEqual([
      { id: 'memory-cascaded', source_thread_id: null, archived: false },
      { id: 'memory-live', source_thread_id: null, archived: false },
      { id: 'memory-own', source_thread_id: null, archived: true },
    ]);
  });
});
