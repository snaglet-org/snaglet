/**
 * Migration 0003_strip_alias_override_keys against the real database.
 *
 * New agents used to get their "ask first" flags stored under five old ids
 * (exec_command, shell_exec, file_write, file_edit, apply_patch) as well as
 * under `shell` and `file`. The migration deletes the old-id keys wherever
 * that changes nothing, and leaves every other row alone.
 *
 * Checks the stored JSON after it runs: named rows with the exact result
 * expected, plus every combination of unset / true / false across a tool's own
 * key and its old keys, at agent and thread level.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getDb, transaction } from '@snaglet/db';
import { Agents } from '@snaglet/db/tables/agents';
import { Threads } from '@snaglet/db/tables/threads';
import { ThreadParticipants } from '@snaglet/db/tables/thread_participants';
import { resolveMigrationsDir } from '@snaglet/db/migration-files';

const MIGRATION = '0003_strip_alias_override_keys.sql';
const PREFIX = 'strip-alias-keys-it';
const THREAD_ID = `${PREFIX}-thread`;

type Overrides = Record<string, unknown>;
const ASK = { requiresConfirmation: true };
const DONT_ASK = { requiresConfirmation: false };

async function runMigration(): Promise<void> {
  const sql = readFileSync(join(resolveMigrationsDir(), MIGRATION), 'utf-8');
  await transaction(async (tx) => {
    await tx.exec(sql);
  });
}

/** A named row: what is stored, and what the migration must leave behind. */
interface Case {
  name: string;
  before: Overrides | null;
  /** Expected for `agents`; `same` means untouched. */
  agent: Overrides | null | 'same';
  /** Expected for `thread_participants`, when it differs from `agent`. */
  thread?: Overrides | null | 'same';
}

const CASES: Case[] = [
  {
    name: 'both keys present (a new agent as it was seeded)',
    before: {
      shell: ASK,
      exec_command: ASK,
      shell_exec: ASK,
      file: ASK,
      file_write: ASK,
      file_edit: ASK,
      apply_patch: ASK,
      git: ASK,
      database_execute: ASK,
    },
    agent: { shell: ASK, file: ASK, git: ASK, database_execute: ASK },
  },
  {
    name: 'only the old keys present, all ask-first',
    before: {
      exec_command: ASK,
      shell_exec: ASK,
      file_write: ASK,
      file_edit: ASK,
      apply_patch: ASK,
    },
    agent: { shell: ASK, file: ASK },
    // A thread-level flag on `file` would also cover reads: left as stored.
    thread: { shell: ASK, file_write: ASK, file_edit: ASK, apply_patch: ASK },
  },
  {
    name: 'only the tool keys present',
    before: { shell: ASK, file: DONT_ASK },
    agent: 'same',
  },
  { name: 'neither present', before: { git: ASK, write_stdin: DONT_ASK }, agent: 'same' },
  { name: 'no overrides at all', before: null, agent: 'same' },
  { name: 'an empty map', before: {}, agent: 'same' },
  {
    name: 'the tool key says do not ask, the old keys say ask: the tool key already wins',
    before: { shell: DONT_ASK, exec_command: ASK, file: DONT_ASK, apply_patch: ASK },
    agent: { shell: DONT_ASK, file: DONT_ASK },
  },
  {
    name: 'old keys that say do not ask fold into the tool key',
    before: { shell_exec: DONT_ASK, file_edit: DONT_ASK },
    agent: { shell: DONT_ASK, file: DONT_ASK },
    thread: { shell: DONT_ASK, file_edit: DONT_ASK },
  },
  {
    name: 'a tool key with settings but no flag takes the folded flag and keeps its settings',
    before: { shell: { settings: { timeout_ms: 5000 } }, exec_command: ASK },
    agent: { shell: { settings: { timeout_ms: 5000 }, requiresConfirmation: true } },
  },
  {
    name: 'a tool key with a flag: old keys go even when they hold settings',
    before: {
      file: ASK,
      file_write: { settings: { root_dir: '/tmp' }, requiresConfirmation: false },
    },
    agent: { file: ASK },
  },
  {
    name: 'old keys that disagree are left as stored',
    before: { exec_command: DONT_ASK, shell_exec: ASK },
    agent: 'same',
  },
  {
    name: 'ask-first on create only is left as stored (folding would add update)',
    before: { file_write: ASK },
    agent: 'same',
  },
  {
    name: 'ask-first on update only is left as stored (folding would add create)',
    before: { file_edit: ASK, apply_patch: ASK },
    agent: 'same',
  },
  {
    name: 'an old key holding settings and no tool flag is left as stored',
    before: { exec_command: { settings: { timeout_ms: 1 }, requiresConfirmation: true } },
    agent: 'same',
  },
  {
    name: 'an old key with no flag is left as stored',
    before: { shell_exec: {}, file_write: { settings: {} } },
    agent: 'same',
  },
  {
    name: 'one tool cleaned, the other left',
    before: { shell: ASK, shell_exec: ASK, file_write: ASK },
    agent: { shell: ASK, file_write: ASK },
  },
];

const caseAgentId = (index: number) => `${PREFIX}-case-${index}`;
const expected = (row: Case, table: 'agent' | 'thread'): Overrides | null => {
  const want = table === 'thread' && row.thread !== undefined ? row.thread : row.agent;
  return want === 'same' ? row.before : want;
};

// Every combination of unset / true / false.
const FLAGS = [undefined, true, false] as const;
const SHELL_KEYS = ['shell', 'exec_command', 'shell_exec'];
const FILE_KEYS = ['file', 'file_write', 'file_edit', 'apply_patch'];

function combinations(keys: string[]): Overrides[] {
  let out: Overrides[] = [{}];
  for (const key of keys) {
    out = out.flatMap((base) =>
      FLAGS.map((flag) =>
        flag === undefined ? base : { ...base, [key]: { requiresConfirmation: flag } }
      )
    );
  }
  return out;
}
const MATRIX: Overrides[] = [...combinations(SHELL_KEYS), ...combinations(FILE_KEYS)];
const matrixAgentId = (index: number) => `${PREFIX}-matrix-${index}`;

/** Rows with no key the migration acts on. */
const BASES: Array<{ id: string; overrides: Overrides | null }> = [
  { id: `${PREFIX}-base-none`, overrides: null },
  { id: `${PREFIX}-base-guarded`, overrides: { shell: ASK, file: ASK } },
  { id: `${PREFIX}-base-pinned`, overrides: { file_read: ASK, write_stdin: DONT_ASK } },
];

async function storedAgentOverrides(id: string): Promise<Overrides | null> {
  const { rows } = await getDb().query<{ tool_overrides: Overrides | null }>(
    `SELECT tool_overrides FROM public.agents WHERE id = $1`,
    [id]
  );
  return rows[0]!.tool_overrides;
}

async function storedThreadOverrides(agentId: string): Promise<Overrides | null> {
  const rows = await ThreadParticipants.listByThread(THREAD_ID);
  const row = rows.find((participant) => participant.agentId === agentId);
  if (!row) throw new Error(`no participant row for ${agentId}`);
  return row.toolOverrides;
}

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.query(`DELETE FROM public.thread_participants WHERE thread_id = $1`, [THREAD_ID]);
  await db.query(`DELETE FROM public.threads WHERE id = $1`, [THREAD_ID]);
  await db.query(`DELETE FROM public.agents WHERE id LIKE $1`, [`${PREFIX}-%`]);
  await db.query(`DELETE FROM public.nodes WHERE id LIKE $1`, [`${PREFIX}-%`]);
}

describe('0003_strip_alias_override_keys (real DB)', () => {
  beforeAll(async () => {
    await cleanup();
    await Threads.create({ id: THREAD_ID, title: `${PREFIX} thread` });
    for (const base of BASES) {
      await Agents.create({ id: base.id, name: base.id, toolOverrides: base.overrides });
    }
    // Each row is stored twice: on an agent, and on that agent's participant
    // row in the thread.
    const rows = [
      ...CASES.map((row, index) => ({ id: caseAgentId(index), overrides: row.before })),
      ...MATRIX.map((overrides, index) => ({ id: matrixAgentId(index), overrides })),
    ];
    for (const row of rows) {
      await Agents.create({ id: row.id, name: row.id, toolOverrides: row.overrides });
      await ThreadParticipants.addParticipant({
        threadId: THREAD_ID,
        agentId: row.id,
        toolOverrides: row.overrides,
      });
    }
    await runMigration();
  }, 300_000);

  afterAll(cleanup);

  it.each(CASES.map((row, index) => [row.name, index] as const))(
    'agents: %s',
    async (_name, index) => {
      expect(await storedAgentOverrides(caseAgentId(index))).toEqual(
        expected(CASES[index]!, 'agent')
      );
    }
  );

  it.each(CASES.map((row, index) => [row.name, index] as const))(
    'thread_participants: %s',
    async (_name, index) => {
      expect(await storedThreadOverrides(caseAgentId(index))).toEqual(
        expected(CASES[index]!, 'thread')
      );
    }
  );

  it('leaves rows with no key it acts on untouched', async () => {
    for (const base of BASES) {
      expect(await storedAgentOverrides(base.id)).toEqual(base.overrides);
    }
  });

  it('removes every old key that sits next to a flag on the tool itself', async () => {
    const { rows } = await getDb().query<{ leftover: string }>(
      `SELECT count(*)::text AS leftover FROM (
         SELECT tool_overrides FROM public.agents WHERE id LIKE $1
         UNION ALL
         SELECT tool_overrides FROM public.thread_participants WHERE thread_id = $2
       ) AS stored
       WHERE (tool_overrides -> 'shell' ? 'requiresConfirmation'
              AND tool_overrides ?| ARRAY['exec_command', 'shell_exec'])
          OR (tool_overrides -> 'file' ? 'requiresConfirmation'
              AND tool_overrides ?| ARRAY['file_write', 'file_edit', 'apply_patch'])`,
      [`${PREFIX}-%`, THREAD_ID]
    );
    expect(rows[0]!.leftover).toBe('0');
  });

  it('changes nothing when it runs again', async () => {
    const snapshot = async () =>
      (
        await getDb().query(
          `SELECT 'agent' AS source, id, tool_overrides, xmin::text AS stamp
             FROM public.agents WHERE id LIKE $1
           UNION ALL
           SELECT 'participant', member_id, tool_overrides, xmin::text
             FROM public.thread_participants WHERE thread_id = $2
           ORDER BY 1, 2`,
          [`${PREFIX}-%`, THREAD_ID]
        )
      ).rows;
    const first = await snapshot();
    await runMigration();
    expect(await snapshot()).toEqual(first);
  });
});
