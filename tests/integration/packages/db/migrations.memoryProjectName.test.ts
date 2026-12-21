import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PostgresAdapter } from '@snaglet/db/adapters/postgres';
import { migrationFiles, resolveMigrationsDir } from '@snaglet/db/migration-files';
import { applyPendingMigrations } from '@snaglet/db/migrations';
import { createEmptyTestDatabase, type EmptyTestDatabase } from '../../../support/pgTestCluster';

const migration = '0014_memory_project_name.sql';

/**
 * Upgrade a database built by the migrations before 0014, where a removed
 * project's memories were flagged but kept no name, then archive, restore and
 * delete projects on the upgraded database.
 */
describe('upgrade a database whose removed projects’ memories kept no name', () => {
  let target: EmptyTestDatabase;
  let db: PostgresAdapter;

  const names = async () =>
    Object.fromEntries(
      (
        (
          await db.query(
            `SELECT id, project_id, project_removed_at IS NOT NULL AS removed, project_name
               FROM public.memories ORDER BY id`
          )
        ).rows as Array<{
          id: string;
          project_id: string | null;
          removed: boolean;
          project_name: string | null;
        }>
      ).map((row) => [row.id, [row.project_id, row.removed, row.project_name]])
    );

  beforeEach(async () => {
    target = createEmptyTestDatabase('memory_project_name');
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
        ('project-live', 'container'), ('project-archived', 'container'),
        ('project-gone', 'container');
      INSERT INTO public.nodes(id, type, container_id) VALUES
        ('project-nested', 'container', 'project-live');
      INSERT INTO public.containers(id, name, category) VALUES
        ('project-live', 'Live', 'project'), ('project-archived', 'Travel', 'project'),
        ('project-gone', 'Gone', 'project'), ('project-nested', 'Nested', 'project');
      INSERT INTO public.nodes(id, type) VALUES
        ('memory-live', 'memory'), ('memory-archived', 'memory'), ('memory-gone', 'memory'),
        ('memory-nested', 'memory'), ('memory-global', 'memory');
      INSERT INTO public.memories(id, agent_id, content, project_id) VALUES
        ('memory-live', 'agent-1', 'in a live project', 'project-live'),
        ('memory-archived', 'agent-1', 'in an archived project', 'project-archived'),
        ('memory-gone', 'agent-1', 'in a deleted project', 'project-gone'),
        ('memory-nested', 'agent-1', 'in a nested project', 'project-nested'),
        ('memory-global', 'agent-1', 'global', NULL);
      UPDATE public.nodes SET archived = true, archived_at = '2026-01-02T03:04:05Z'
       WHERE id = 'project-archived';
      DELETE FROM public.nodes WHERE id = 'project-gone';
    `);
  });

  afterEach(async () => {
    try {
      await db?.end();
    } finally {
      target?.drop();
    }
  });

  it('names the memories of an archived project; a project deleted before stays unnamed', async () => {
    await applyPendingMigrations(db);

    expect(await names()).toEqual({
      'memory-archived': ['project-archived', true, 'Travel'],
      'memory-gone': [null, true, null],
      'memory-global': [null, false, null],
      'memory-live': ['project-live', false, null],
      'memory-nested': ['project-nested', false, null],
    });
  });

  it('archiving names the memories of a project and its nested projects; restoring clears the names', async () => {
    await applyPendingMigrations(db);

    await db.exec(
      `UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = 'project-live'`
    );
    expect(await names()).toMatchObject({
      'memory-live': ['project-live', true, 'Live'],
      'memory-nested': ['project-nested', true, 'Nested'],
      'memory-global': [null, false, null],
    });

    await db.exec(
      `UPDATE public.nodes SET archived = false, archived_at = NULL WHERE id = 'project-live'`
    );
    expect(await names()).toMatchObject({
      'memory-live': ['project-live', false, null],
      'memory-nested': ['project-nested', false, null],
    });
  });

  it('deleting a project keeps its name on its memories with no project', async () => {
    await applyPendingMigrations(db);

    // A live project deleted outright, and one deleted after being archived.
    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-nested'`);
    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-archived'`);

    expect(await names()).toMatchObject({
      'memory-nested': [null, true, 'Nested'],
      'memory-archived': [null, true, 'Travel'],
      'memory-live': ['project-live', false, null],
    });
    // Deleted after being archived: the time it was archived is kept.
    const { rows } = await db.query(
      `SELECT project_removed_at FROM public.memories WHERE id = 'memory-archived'`
    );
    expect(new Date(String(rows[0].project_removed_at)).toISOString()).toBe(
      '2026-01-02T03:04:05.000Z'
    );
  });

  it('the containers row still exists while the delete trigger runs', async () => {
    await applyPendingMigrations(db);
    // Record what the BEFORE DELETE trigger sees: it runs ahead of the cascade
    // that removes the containers row, which is why it can read the name.
    await db.exec(`
      CREATE TABLE public._seen (id text, name text);
      CREATE FUNCTION public._record_seen() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO public._seen
          SELECT OLD.id, (SELECT c.name FROM public.containers c WHERE c.id = OLD.id);
        RETURN OLD;
      END;
      $$;
      CREATE TRIGGER trg_f_zz_record_seen BEFORE DELETE ON public.nodes
        FOR EACH ROW WHEN (OLD.type = 'container'::public.node_type)
        EXECUTE FUNCTION public._record_seen();
    `);

    await db.exec(`DELETE FROM public.nodes WHERE id = 'project-live'`);

    const { rows } = await db.query(`SELECT id, name FROM public._seen ORDER BY id`);
    expect(rows).toContainEqual({ id: 'project-live', name: 'Live' });
    const after = await db.query(`SELECT 1 FROM public.containers WHERE id = 'project-live'`);
    expect(after.rows).toHaveLength(0);
    expect(await names()).toMatchObject({ 'memory-live': [null, true, 'Live'] });
  });
});
