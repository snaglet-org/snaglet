/** Renaming a memory, and moving or renaming one onto a key that is already taken. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb, Agents, Containers, Memories, Threads } from '@snaglet/db';
import memoryTool from '@server/services/ToolService/tools/memory/memory/tool';
import { memoryService } from '@server/services/MemoryService';
import { overlapProjectWrites } from './memoryProjectBarrier';

const AGENT_ID = 'agent-mem-rename';
const A = 'container-7777777777777-memrenamA';
const B = 'container-7777777777777-memrenamB';
const THREAD = 'thread-7777777777777-memrenamT';
const KEY = 'deploy.day';
const MOVED = 'memory-mem-rename-moved';
const TAKEN = 'memory-mem-rename-taken';

const run = async (input: Record<string, unknown>) =>
  String(await memoryTool({ op: 'update', ...input }, {}, { agentId: AGENT_ID, threadId: THREAD }));

const add = (id: string, projectId: string | null, content: string, key = KEY) =>
  Memories.create({ id, agentId: AGENT_ID, key, content, projectId, verified: true });

const clearMemories = () =>
  getDb().query(
    'DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)',
    [AGENT_ID]
  );
const removeProjects = () =>
  getDb().query('DELETE FROM public.nodes WHERE id = ANY($1::text[])', [[A, B]]);

describe('renaming and moving memories', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: 'Rename agent' });
    await Threads.create({ id: THREAD, title: 'flat', projectId: null });
  });

  beforeEach(async () => {
    await clearMemories();
    await removeProjects();
    await Containers.create({ id: A, name: 'Rename A', category: 'project' });
    await Containers.create({ id: B, name: 'Rename B', category: 'project' });
  });

  afterAll(async () => {
    await clearMemories();
    await removeProjects();
    await getDb().query('DELETE FROM public.nodes WHERE id = $1', [THREAD]);
    await getDb().query('DELETE FROM public.agents WHERE id = $1', [AGENT_ID]);
  });

  it('renames a memory and keeps everything else', async () => {
    await add(MOVED, A, 'Fridays.');
    const before = await Memories.findById(MOVED);

    expect(await run({ key: KEY, new_key: 'Deploy.Release Day' })).toContain(
      `'deploy.release-day', project ${A} (id: ${MOVED})`
    );
    expect(await Memories.findById(MOVED)).toEqual({ ...before, key: 'deploy.release-day' });
  });

  it.each([
    ['a project that has the key', B, B, 'in project "Rename B"'],
    ['a project when a workspace-wide memory has it', B, null, 'global (whole workspace)'],
    ['workspace-wide when a workspace-wide memory has it', null, null, 'global (whole workspace)'],
  ])('refuses a move to %s', async (_case, destination, takenIn, place) => {
    await add(MOVED, A, 'Fridays.');
    await add(TAKEN, takenIn, 'Mondays.');
    const before = await Memories.findById(MOVED);
    const move = {
      memory_id: MOVED,
      project_id: destination,
      mode: 'append',
      content: 'Unless it is a holiday.',
    };

    const reply = await run(move);
    expect(reply).toContain(`already exists ${place} (id ${TAKEN}):\n\nMondays.`);
    expect(reply).toContain(`delete the one you were changing (memory_id ${MOVED})`);
    expect(await Memories.findById(MOVED)).toEqual(before);

    await run({ ...move, new_key: 'deploy.other-day' });
    expect(await Memories.findById(MOVED)).toMatchObject({
      key: 'deploy.other-day',
      projectId: destination,
      content: 'Fridays.\nUnless it is a holiday.',
    });
  });

  it('keeps both under the key with force', async () => {
    await add(MOVED, A, 'Fridays.');
    await add(TAKEN, null, 'Mondays.');
    await run({ memory_id: MOVED, project_id: null, force: true });
    expect(await Memories.findById(MOVED)).toMatchObject({ key: KEY, projectId: null });
    expect(await Memories.findById(TAKEN)).toMatchObject({ content: 'Mondays.' });
  });

  it('moves freely when only another project has the key', async () => {
    await add(MOVED, A, 'Fridays.');
    await add(TAKEN, B, 'Mondays.');
    await run({ memory_id: MOVED, project_id: null });
    expect(await Memories.findById(MOVED)).toMatchObject({ projectId: null });
  });

  it('stops the second of two deleted projects\u2019 copies from becoming workspace-wide', async () => {
    await add(MOVED, A, 'Fridays.');
    await add(TAKEN, B, 'Mondays.');
    await removeProjects();

    await run({ memory_id: TAKEN, project_id: null });
    expect(await run({ memory_id: MOVED, project_id: null })).toContain('Nothing was changed:');
    expect((await Memories.findById(MOVED))?.projectRemovedAt).not.toBeNull();
  });

  it('refuses a rename onto a taken key, from the tool and the API', async () => {
    await add(MOVED, A, 'Fridays.', 'deploy.old');
    await add(TAKEN, A, 'Mondays.');
    expect(await run({ memory_id: MOVED, new_key: KEY })).toContain('Nothing was changed:');
    await expect(memoryService.update(MOVED, { key: 'Deploy.Day' })).rejects.toThrow(
      `already used by ${TAKEN}`
    );
    expect(await Memories.findById(MOVED)).toMatchObject({ key: 'deploy.old' });
  });

  it('serializes a move racing a save of the same key', async () => {
    await add(MOVED, A, 'Fridays.');
    await overlapProjectWrites(
      () => run({ memory_id: MOVED, project_id: null, new_key: 'race.day' }),
      async () => {
        const saved = await memoryService.store({
          agentId: AGENT_ID,
          key: 'race.day',
          content: 'Mondays.',
          projectId: null,
        });
        expect(saved.status).toBe('key_conflict');
      }
    );
  });

  it('rejects an unusable new_key and a force that is not a boolean', async () => {
    await expect(run({ key: KEY, new_key: '...' })).rejects.toThrow('new_key is not usable');
    await expect(run({ key: KEY, new_key: 'a', force: 'true' })).rejects.toThrow(
      'force must be true or false'
    );
  });
});
