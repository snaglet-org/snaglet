/** An automatic save (compaction) is blocked only by a key in its own project or workspace-wide. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb, Agents, Containers, Memories, Threads } from '@snaglet/db';
import { memoryService } from '@server/services/MemoryService';
import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';
import { overlapProjectWrites } from './memoryProjectBarrier';

const AGENT_ID = 'agent-mem-auto';
const A = 'container-8888888888888-memautoAA';
const B = 'container-8888888888888-memautoBB';
const THREAD_B = 'thread-8888888888888-memautoBB';
const KEY = 'deploy.day';
const EXISTING = 'memory-mem-auto-existing';

const autoSave = (content: string, projectId?: null) =>
  memoryService.store({
    agentId: AGENT_ID,
    threadId: THREAD_B,
    key: KEY,
    content,
    verified: false,
    keyScope: 'place',
    ...(projectId === null ? { projectId } : {}),
  });

const addExisting = (projectId: string | null) =>
  Memories.create({
    id: EXISTING,
    agentId: AGENT_ID,
    key: KEY,
    content: 'Fridays.',
    projectId,
    verified: true,
  });

const clearMemories = () =>
  getDb().query(
    'DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)',
    [AGENT_ID]
  );
const remove = (ids: string[]) =>
  getDb().query('DELETE FROM public.nodes WHERE id = ANY($1::text[])', [ids]);

describe('automatic memory saves', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: 'Auto save agent' });
    await Containers.create({ id: B, name: 'Auto B', category: 'project' });
    await Threads.create({ id: THREAD_B, title: 'in B', projectId: B });
  });

  beforeEach(async () => {
    await clearMemories();
    await remove([A]);
    await Containers.create({ id: A, name: 'Auto A', category: 'project' });
  });

  afterAll(async () => {
    await clearMemories();
    await remove([THREAD_B, A, B]);
    await getDb().query('DELETE FROM public.agents WHERE id = $1', [AGENT_ID]);
  });

  it.each(['live', 'archived', 'deleted'])(
    'saves its own memory when a %s project has the key',
    async (state) => {
      await addExisting(A);
      if (state === 'archived') {
        await getDb().query(
          'UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1',
          [A]
        );
      }
      if (state === 'deleted') await remove([A]);
      const before = await Memories.findById(EXISTING);

      const saved = await autoSave('Mondays.');
      expect(saved).toMatchObject({ status: 'saved', projectId: B });
      expect(await Memories.findById(EXISTING)).toEqual(before);

      expect((await autoSave('Tuesdays.')).status).toBe('key_conflict');
      expect(await Memories.listKeyed({ agentId: AGENT_ID })).toHaveLength(2);
    }
  );

  it.each([
    ['its own project', B],
    ['a workspace-wide memory', null],
  ])('is skipped when %s has the key', async (_place, projectId) => {
    await addExisting(projectId);
    expect(await autoSave('Mondays.')).toMatchObject({
      status: 'key_conflict',
      existing: { id: EXISTING },
    });
  });

  it('checks a workspace-wide save against workspace-wide memories only', async () => {
    await addExisting(A);
    expect((await autoSave('Mondays.', null)).status).toBe('saved');
    expect((await autoSave('Tuesdays.', null)).status).toBe('key_conflict');
  });

  it('stores one of two saves racing for the same key and project', async () => {
    await overlapProjectWrites(
      async () => expect((await autoSave('Mondays.')).status).toBe('saved'),
      async () => expect((await autoSave('Tuesdays.')).status).toBe('key_conflict')
    );
  });

  it('still shows a deliberate save the key in another project', async () => {
    await addExisting(A);
    const result = await memoryService.store({
      agentId: AGENT_ID,
      threadId: THREAD_B,
      key: KEY,
      content: 'Mondays.',
    });
    expect(result).toMatchObject({ status: 'key_conflict', existing: { id: EXISTING } });
  });

  it('shows a deliberate save the match in its own project before a newer one elsewhere', async () => {
    await addExisting(B);
    await Memories.create({
      id: 'memory-mem-auto-newer',
      agentId: AGENT_ID,
      key: KEY,
      content: 'Mondays.',
      projectId: A,
      verified: true,
    });
    const deliberate = { agentId: AGENT_ID, threadId: THREAD_B, key: KEY, content: 'Thursdays.' };
    expect(await memoryService.store(deliberate)).toMatchObject({
      status: 'key_conflict',
      existing: { id: EXISTING },
    });
  });

  it('lists the memories that share a key when an update names only the key', async () => {
    await addExisting(A);
    const saved = await autoSave('Mondays.');
    if (saved.status !== 'saved') throw new Error('expected a save');
    const update = memoryTool(
      { op: 'update', key: KEY, mode: 'append', content: 'Not holidays.' },
      {},
      { agentId: AGENT_ID, threadId: THREAD_B }
    );
    await expect(update).rejects.toThrow(`${EXISTING} in project "Auto A"`);
    await expect(update).rejects.toThrow(`${saved.id} in project "Auto B"`);
  });
});
