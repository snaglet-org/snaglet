/** Deleting a memory by its exact key with the `memory` tool. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb, Agents, Memories } from '@snaglet/db';
import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';

const AGENT_ID = 'agent-mem-delete-key';
const OTHER_AGENT_ID = 'agent-mem-delete-other';
const AGENTS = [AGENT_ID, OTHER_AGENT_ID];
const KEY = 'sally.allergies';
const MINE = 'memory-mem-delete-mine';
const SECOND = 'memory-mem-delete-second';
const THEIRS = 'memory-mem-delete-theirs';

const run = async (input: Record<string, unknown>) =>
  String(await memoryTool({ op: 'delete', ...input }, {}, { agentId: AGENT_ID }));

const add = (id: string, key = KEY, agentId = AGENT_ID) =>
  Memories.create({ id, agentId, key, content: 'Allergic to peanuts.', verified: true });

const clearMemories = () =>
  getDb().query(
    'DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = ANY($1::text[]))',
    [AGENTS]
  );

describe('deleting a memory by key', () => {
  beforeAll(async () => {
    for (const id of AGENTS) await Agents.create({ id, name: id });
  });
  beforeEach(clearMemories);
  afterAll(async () => {
    await clearMemories();
    await getDb().query('DELETE FROM public.agents WHERE id = ANY($1::text[])', [AGENTS]);
  });

  it("deletes only the caller's memory with that key", async () => {
    await add(MINE);
    await add(SECOND, `${KEY}.severity`);
    await add(THEIRS, KEY, OTHER_AGENT_ID);

    expect(await run({ key: KEY })).toBe(`Deleted '${KEY}', workspace-wide (id: ${MINE}).`);
    expect(await Memories.findById(MINE)).toBeNull();
    expect(await Memories.findById(SECOND)).not.toBeNull();
    expect(await Memories.findById(THEIRS)).not.toBeNull();
  });

  it("does not delete another agent's memory when the caller has none with that key", async () => {
    await add(THEIRS, KEY, OTHER_AGENT_ID);
    await expect(run({ key: KEY })).rejects.toThrow(`No memory of yours has the key '${KEY}'`);
    expect(await Memories.findById(THEIRS)).not.toBeNull();
  });

  it('normalizes the key as create does, and still finds one saved before that', async () => {
    await add(MINE, 'deploy.release-day');
    await add(SECOND, 'Old Key');
    expect(await run({ key: 'Deploy.Release Day' })).toContain(MINE);
    expect(await run({ key: 'Old Key' })).toContain(SECOND);
  });

  it.each(['user.prefs.*', 'user..prefs', 'user.prefs+', '日本.user.prefs'])(
    'does not read %s as a different key',
    async (key) => {
      await add(MINE, 'user.prefs');
      await expect(run({ key })).rejects.toThrow('Nothing was deleted');
      expect(await Memories.findById(MINE)).not.toBeNull();
    }
  );

  it('deletes nothing when several memories share the key', async () => {
    await add(MINE);
    await add(SECOND);
    await expect(run({ key: KEY })).rejects.toThrow(
      new RegExp(`(?=[^]*${MINE} global)(?=[^]*${SECOND} global)`)
    );
    expect(await Memories.findById(MINE)).not.toBeNull();
    expect(await Memories.findById(SECOND)).not.toBeNull();
  });

  it.each([
    ['no selector', {}],
    ['an empty key', { key: ' ' }],
    ['a key and an id', { key: KEY, memory_id: MINE }],
    ['a key and a query', { key: KEY, query: 'peanuts' }],
    ['an id and a query', { memory_id: MINE, query: 'peanuts' }],
  ])('deletes nothing when given %s', async (_case, input) => {
    await add(MINE);
    await expect(run(input)).rejects.toThrow('exactly one of memory_id, key or query');
    expect(await Memories.findById(MINE)).not.toBeNull();
  });
});
