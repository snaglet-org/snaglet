import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PostgresAdapter } from '@snaglet/db/adapters/postgres';
import { migrationFiles, resolveMigrationsDir } from '@snaglet/db/migration-files';
import { applyPendingMigrations } from '@snaglet/db/migrations';
import { createEmptyTestDatabase, type EmptyTestDatabase } from '../../../support/pgTestCluster';

const migration = '0013_memory_project_removed.sql';

/**
 * Upgrade a database built by the migrations before 0013, where a removed
 * project's memories stayed active, then archive, restore and delete projects
 * on the upgraded database.
 */
describe('upgrade a database whose removed projects left their memories active', () => {
  let target: EmptyTestDatabase;
  let db: PostgresAdapter;

  const flags = async () =>
    Object.fromEntries(
      (
        (
          await db.query(
            `SELECT id, project_id, project_removed_at IS NOT NULL AS removed FROM public.memories ORDER BY id`
          )
        ).rows as Array<{ id: string; project_id: string | null; removed: boolean }>
      ).map((row) => [row.id, [row.project_id, row.removed]])
    );

  beforeEach(async () => {
    target = createEmptyTestDatabase('memory_project_removed');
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
        ('project-live', 'container'), ('project-archived', 'container');
      INSERT INTO public.nodes(id, type, container_id) VALUES
        ('project-nested', 'container', 'project-live');
      INSERT INTO public.containers(id, name, category) VALUES
        ('project-live', 'Live', 'project'), ('project-archived', 'Archived', 'project'),
        ('project-nested', 'Nested', 'project');
      INSERT INTO public.nodes(id, type) VALUES
        ('memory-live', 'memory'), ('memory-archived', 'memory'),
        ('memory-nested', 'memory'), ('memory-global', 'memory');
      INSERT INTO public.memories(id, agent_id, content, project_id) VALUES
        ('memory-live', 'agent-1', 'in a live project', 'project-live'),
        ('memory-archived', 'agent-1', 'in an archived project', 'project-archived'),
        ('memory-nested', 'agent-1', 'in a nested project', 'project-nested'),
        ('memory-global', 'agent-1', 'global', NULL);
      UPDATE public.nodes SET archived = true, archived_at = '2026-01-02T03:04:05Z'
       WHERE id = 'project-archived';
    `);
  });

  afterEach(async () => {
    try {
      await db?.end();
    } finally {
      target?.drop();
    }
  });

  it('flags memories whose project is already archived, with the time it was archived', async () => {
    await applyPendingMigrations(db);

    expect(await flags()).toEqual({
      'memory-archived': ['project-archived', true],
      'memory-global': [null, false],
      'memory-live': ['project-live', false],
      'memory-nested': ['project-nested', false],
    });
    const { rows } = await db.query(
      `SELECT project_removed_at FROM public.memories WHERE id = 'memory-archived'`
    );
    expect(new Date(String(rows[0].project_removed_at)).toISOString()).toBe(
      '2026-01-02T03:04:05.000Z'
    );
  });

  it('archiving a project flags its memories and nested projects’ memories; restoring clears them', async () => {
    await applyPendingMigrations(db);

    await db.exec(
      `UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = 'project-live'`
    );
    expect(await flags()).toMatchObject({
      'memory-live': ['project-live', true],
      'memory-nested': ['project-nested', true],
      'memory-global': [null, false],
    });

    await db.exec(
      `UPDATE public.nodes SET archived = false, archived_at = NULL WHERE id = 'project-live'`
    );
    expect(await flags()).toMatchObject({
      'memory-live': ['project-live', false],
      'memory-nested': ['project-nested', false],
    });
  });

  it('deleting a project keeps its memories flagged with no project, never global', async () => {
    await applyPendingMigrations(db);

    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-nested'`);
    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-archived'`);

    expect(await flags()).toMatchObject({
      'memory-nested': [null, true],
      'memory-archived': [null, true],
      'memory-live': ['project-live', false],
      'memory-global': [null, false],
    });
    // Deleted after being archived: the time it was archived is kept.
    const { rows } = await db.query(
      `SELECT project_removed_at FROM public.memories WHERE id = 'memory-archived'`
    );
    expect(new Date(String(rows[0].project_removed_at)).toISOString()).toBe(
      '2026-01-02T03:04:05.000Z'
    );
  });

  it('archiving a plain folder or a thread flags nothing', async () => {
    await applyPendingMigrations(db);
    await db.exec(`
      INSERT INTO public.nodes(id, type) VALUES ('folder-1', 'container');
      INSERT INTO public.containers(id, name) VALUES ('folder-1', 'Folder');
      INSERT INTO public.nodes(id, type, project_id) VALUES ('thread-1', 'thread', 'project-live');
      INSERT INTO public.threads(id, title) VALUES ('thread-1', 'T');
      UPDATE public.memories SET source_thread_id = 'thread-1' WHERE id = 'memory-live';
      UPDATE public.nodes SET archived = true, archived_at = now() WHERE id IN ('folder-1', 'thread-1');
    `);
    expect(await flags()).toMatchObject({ 'memory-live': ['project-live', false] });
  });
});
