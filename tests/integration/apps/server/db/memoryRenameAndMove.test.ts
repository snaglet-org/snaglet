/** Renaming a memory, and moving or renaming one onto a key that is already taken. */

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { getDb, Agents, Containers, Members, Memories, Threads } from '@snaglet/db';
import { Users } from '@snaglet/db/tables/users';
import { errorHandler } from '@server/middleware';
import memoriesRouter from '@server/domains/memories/memories.routes';
import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';
import { memoryService } from '@server/services/MemoryService';
import { overlapProjectWrites } from './memoryProjectBarrier';

const AGENT_ID = 'agent-mem-rename';
const A = 'container-7777777777777-memrenamA';
const B = 'container-7777777777777-memrenamB';
const THREAD = 'thread-7777777777777-memrenamT';
const KEY = 'deploy.day';
const MOVED = 'memory-mem-rename-moved';
const TAKEN = 'memory-mem-rename-taken';

const app = express();
app.use(express.json());
app.use('/api/memories', memoriesRouter);
app.use(errorHandler);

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

  it('refuses a rename that a move of the same memory overtook', async () => {
    await add(MOVED, A, 'Fridays.', 'deploy.old');
    await add(TAKEN, B, 'Mondays.');
    await expect(
      overlapProjectWrites(
        () => run({ memory_id: MOVED, project_id: B }),
        () => run({ memory_id: MOVED, new_key: KEY })
      )
    ).rejects.toThrow('changed at the same time');
    expect(await Memories.findById(MOVED)).toMatchObject({ key: 'deploy.old', projectId: B });
  });

  it('requires a mode when a move or rename carries new text', async () => {
    await add(MOVED, A, 'Fridays.');
    for (const change of [{ new_key: 'deploy.new' }, { project_id: null }]) {
      await expect(run({ memory_id: MOVED, content: 'Mondays.', ...change })).rejects.toThrow(
        'mode is required'
      );
    }
    expect(await Memories.findById(MOVED)).toMatchObject({ key: KEY, projectId: A });
  });

  it('ignores an empty new_key', async () => {
    await add(MOVED, A, 'Fridays.');
    await run({ memory_id: MOVED, new_key: '', mode: 'overwrite', content: 'Mondays.' });
    expect(await Memories.findById(MOVED)).toMatchObject({ key: KEY, content: 'Mondays.' });
  });

  it('answers 409 for a taken key and 400 for one that is not text', async () => {
    await add(MOVED, A, 'Fridays.', 'deploy.old');
    await add(TAKEN, A, 'Mondays.');
    const patch = (body: Record<string, unknown>) =>
      request(app).patch(`/api/memories/${MOVED}`).send(body);
    await patch({ key: KEY }).expect(409);
    await patch({ key: 5 }).expect(400);
    await patch({ key: 'Deploy.Old' }).expect(200);
    expect(await Memories.findById(MOVED)).toMatchObject({ key: 'Deploy.Old' });
  });

  it('renames a removed project’s memory without bringing it back', async () => {
    await add(MOVED, A, 'Fridays.');
    await removeProjects();
    await run({ memory_id: MOVED, new_key: 'deploy.new' });
    const renamed = await Memories.findById(MOVED);
    expect(renamed).toMatchObject({ key: 'deploy.new', projectId: null, projectName: 'Rename A' });
    expect(renamed?.projectRemovedAt).not.toBeNull();
  });

  it('checks a member’s keys against that member only', async () => {
    const user = await Users.upsertUser({
      email: 'rename@example.com',
      name: 'Rename User',
      authProvider: 'test',
      authProviderId: 'mem-rename-auth',
    });
    const memberId = (await Members.findByUser(user.id))?.id;
    if (!memberId) throw new Error('Expected a member');
    await add(TAKEN, null, 'Agent fact.');
    const own = { memberId, content: 'Member fact.', projectId: null };
    const ids = ['memory-mem-rename-member1', 'memory-mem-rename-member2'];
    try {
      await Memories.create({ ...own, id: ids[0], key: 'old.one' });
      await Memories.create({ ...own, id: ids[1], key: 'old.two' });
      const rename = (memoryId: string) => memoryService.edit({ memberId, memoryId, newKey: KEY });
      expect((await rename(ids[0])).status).toBe('updated');
      expect(await rename(ids[1])).toMatchObject({
        status: 'key_conflict',
        existing: { id: ids[0] },
      });
    } finally {
      await getDb().query('DELETE FROM public.nodes WHERE id = ANY($1::text[])', [ids]);
      await getDb().query('DELETE FROM public.users WHERE id = $1', [user.id]);
    }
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

  /** Runs `change` right after the next read of a memory, before the reader writes. */
  const afterNextRead = (change: () => Promise<unknown>) => {
    const read = Memories.findById.bind(Memories);
    const spy = jest.spyOn(Memories, 'findById').mockImplementationOnce(async (id) => {
      const row = await read(id);
      await change();
      return row;
    });
    return () => spy.mockRestore();
  };

  it('does not undo an overlapping move when the update names the project it was in', async () => {
    await add(MOVED, A, 'Fridays.');
    const restore = afterNextRead(() => Memories.update(MOVED, { projectId: B }));
    try {
      expect(
        await run({ memory_id: MOVED, project_id: A, mode: 'append', content: 'Not holidays.' })
      ).toContain(`project ${B}`);
    } finally {
      restore();
    }
    expect(await Memories.findById(MOVED)).toMatchObject({
      projectId: B,
      content: 'Fridays.\nNot holidays.',
    });
  });

  it('does not undo an overlapping rename when the API resends the old key', async () => {
    await add(MOVED, A, 'Fridays.');
    const restore = afterNextRead(() => Memories.update(MOVED, { key: 'release.day' }));
    try {
      await request(app)
        .patch(`/api/memories/${MOVED}`)
        .send({ key: KEY, content: 'Thursdays.' })
        .expect(200);
    } finally {
      restore();
    }
    expect(await Memories.findById(MOVED)).toMatchObject({
      key: 'release.day',
      content: 'Thursdays.',
    });
  });

  it('ignores spaces around a key the API is given when checking it', async () => {
    await add(MOVED, A, 'Fridays.', 'release.day');
    await add(TAKEN, A, 'Mondays.');
    await request(app)
      .patch(`/api/memories/${MOVED}`)
      .send({ key: ` ${KEY} ` })
      .expect(409);
  });
});
