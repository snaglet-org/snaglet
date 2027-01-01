import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PostgresAdapter } from '@snaglet/db/adapters/postgres';
import { migrationFiles, resolveMigrationsDir } from '@snaglet/db/migration-files';
import { applyPendingMigrations } from '@snaglet/db/migrations';
import { createEmptyTestDatabase, type EmptyTestDatabase } from '../../../support/pgTestCluster';

const migration = '0012_memory_project_id.sql';

/**
 * Upgrade a database built by the migrations before 0012, where a memory's
 * project came from its source thread, and check that each memory keeps the
 * project it was recalled with.
 */
describe('upgrade a database whose memories had no project of their own', () => {
  let target: EmptyTestDatabase;
  let db: PostgresAdapter;

  const rows = async <T>(sql: string, params: unknown[] = []) =>
    (await db.query(sql, params)).rows as T[];

  beforeEach(async () => {
    target = createEmptyTestDatabase('memory_project_id');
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
        ('project-a', 'container'), ('project-b', 'container');
      INSERT INTO public.containers(id, name, category) VALUES
        ('project-a', 'A', 'project'), ('project-b', 'B', 'project');
      INSERT INTO public.nodes(id, type, project_id) VALUES
        ('thread-a', 'thread', 'project-a'),
        ('thread-archived', 'thread', 'project-b'),
        ('thread-gone', 'thread', 'project-a');
      INSERT INTO public.nodes(id, type) VALUES ('thread-flat', 'thread');
      INSERT INTO public.threads(id, title) VALUES
        ('thread-a', 'A'), ('thread-archived', 'B'), ('thread-gone', 'G'), ('thread-flat', 'F');
      INSERT INTO public.nodes(id, type) VALUES
        ('memory-project', 'memory'), ('memory-archived-thread', 'memory'),
        ('memory-flat', 'memory'), ('memory-no-thread', 'memory'), ('memory-gone', 'memory');
      INSERT INTO public.memories(id, agent_id, content, source_thread_id) VALUES
        ('memory-project', 'agent-1', 'in project A', 'thread-a'),
        ('memory-archived-thread', 'agent-1', 'in an archived thread of B', 'thread-archived'),
        ('memory-flat', 'agent-1', 'in a workspace-wide thread', 'thread-flat'),
        ('memory-no-thread', 'agent-1', 'no thread', NULL),
        ('memory-gone', 'agent-1', 'its thread was deleted', 'thread-gone');
      UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = 'thread-archived';
      -- Deleted before the upgrade: 0011 cleared the memory's source thread.
      DELETE FROM public.nodes WHERE id = 'thread-gone';
    `);
  });

  afterEach(async () => {
    try {
      await db?.end();
    } finally {
      target?.drop();
    }
  });

  it("gives each memory its source thread's project, archived threads included", async () => {
    await applyPendingMigrations(db);

    expect(await rows(`SELECT id, project_id FROM public.memories ORDER BY id`)).toEqual([
      { id: 'memory-archived-thread', project_id: 'project-b' },
      { id: 'memory-flat', project_id: null },
      // Its thread was deleted before the upgrade, so its project is unknown.
      { id: 'memory-gone', project_id: null },
      { id: 'memory-no-thread', project_id: null },
      { id: 'memory-project', project_id: 'project-a' },
    ]);
  });

  it('refuses a project id that is not a project, and clears a deleted project', async () => {
    await applyPendingMigrations(db);

    await expect(
      db.query(`UPDATE public.memories SET project_id = 'thread-a' WHERE id = 'memory-flat'`)
    ).rejects.toThrow(/not a project container/);

    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-a'`);
    expect(
      await rows(`SELECT project_id FROM public.memories WHERE id = 'memory-project'`)
    ).toEqual([{ project_id: null }]);
  });

  it('moving a thread after the upgrade leaves its memories where they are', async () => {
    await applyPendingMigrations(db);

    await db.exec(`UPDATE public.nodes SET project_id = 'project-b' WHERE id = 'thread-a'`);
    expect(
      await rows(`SELECT project_id FROM public.memories WHERE id = 'memory-project'`)
    ).toEqual([{ project_id: 'project-a' }]);
  });
});
