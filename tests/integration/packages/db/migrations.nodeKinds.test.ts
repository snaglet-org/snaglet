import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PostgresAdapter } from '@snaglet/db/adapters/postgres';
import { migrationFiles, resolveMigrationsDir } from '@snaglet/db/migration-files';
import { applyPendingMigrations } from '@snaglet/db/migrations';
import { createEmptyTestDatabase, type EmptyTestDatabase } from '../../../support/pgTestCluster';

const migration = '0005_narrow_node_kinds.sql';

describe('upgrade a populated 0004 database', () => {
  let target: EmptyTestDatabase;
  let db: PostgresAdapter;

  beforeEach(async () => {
    target = createEmptyTestDatabase('node_kinds');
    db = new PostgresAdapter({ connectionString: target.url });
    await db.exec(
      `CREATE TABLE public._migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`
    );
    for (const name of migrationFiles().filter((file) => file < migration)) {
      await db.exec(readFileSync(join(resolveMigrationsDir(), name), 'utf8'));
      await db.query('INSERT INTO public._migrations(name) VALUES ($1)', [name]);
    }
    await db.exec(`INSERT INTO public.nodes(id, type)
      SELECT 'kept-' || kind::text, kind FROM unnest(enum_range(NULL::public.node_type)) kind
      WHERE kind::text NOT IN ('discussion','post','sketch');
      INSERT INTO public.agent_activity_log(agent_id, action_type, trigger_type, content) VALUES ('ghost','thinking','manual','keep me')`);
  });

  afterEach(async () => {
    try {
      await db?.end();
    } finally {
      target?.drop();
    }
  });

  const rows = async (sql: string) => (await db.query(sql)).rows;
  const data = async () => ({
    nodes: await rows('SELECT * FROM public.nodes ORDER BY id'),
    activity: await rows('SELECT * FROM public.agent_activity_log ORDER BY id'),
  });
  const ledger = () => rows('SELECT * FROM public._migrations ORDER BY name');
  const schema = () =>
    rows(`SELECT enum_range(NULL::public.node_type)::text AS labels,
    (SELECT array_agg(pg_get_triggerdef(oid) ORDER BY tgname) FROM pg_trigger WHERE tgrelid='public.nodes'::regclass) AS triggers,
    (SELECT array_agg(pg_get_constraintdef(oid) ORDER BY conname) FROM pg_constraint WHERE conrelid IN ('public.nodes'::regclass,'public.agent_activity_log'::regclass)) AS constraints`);

  it('preserves supported rows and records the upgrade', async () => {
    const before = await data();
    await applyPendingMigrations(db);
    expect(await data()).toEqual(before);
    expect(await ledger()).toContainEqual(expect.objectContaining({ name: migration }));
  });

  it.each(['sketch', 'post', 'discussion', 'create_post'])(
    'rolls back an incompatible %s row',
    async (value) => {
      const activity = value === 'create_post';
      if (activity) {
        await db.query(
          `INSERT INTO public.agent_activity_log(agent_id, action_type, trigger_type) VALUES ('ghost',$1,'manual')`,
          [value]
        );
      } else {
        await db.query('INSERT INTO public.nodes(id, type) VALUES ($1, $2)', [
          'incompatible',
          value,
        ]);
      }
      const before = [await data(), await ledger(), await schema()];
      await expect(applyPendingMigrations(db)).rejects.toThrow(
        activity ? /agent_activity_log_action_type_check/ : /invalid input value for enum node_type/
      );
      expect([await data(), await ledger(), await schema()]).toEqual(before);
    }
  );
});
