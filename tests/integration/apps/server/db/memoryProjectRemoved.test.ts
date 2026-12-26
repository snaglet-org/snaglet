/**
 * A removed project's memories are kept, flagged and never recalled, against
 * the real database. Archiving a project flags its memories and restoring it
 * clears the flag; deleting it keeps the flag with no project, and such a
 * memory is never treated as workspace-wide. Recall leaves flagged memories
 * out in a workspace-wide thread and in another project; the `memory` tool's
 * search still finds them, labeled; moving one clears the flag.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb, transaction, Agents, Containers, Memories, Threads } from '@snaglet/db';
import memoryTool from '@server/services/ToolService/tools/memory/memory/tool';
import { memoryService } from '@server/services/MemoryService';
import { overlapProjectWrites } from './memoryProjectBarrier';

const PREFIX = 'mem-project-removed';
const AGENT_ID = `agent-${PREFIX}`;
const DOOMED = 'container-6666666666666-memremovA';
const OTHER = 'container-6666666666666-memremovB';
const T_OTHER = 'thread-6666666666666-memremovB';
const T_FLAT = 'thread-6666666666666-memremovC';
const WORD = 'zebrafinch';

const M_DOOMED = `memory-${PREFIX}-doomed`;
const M_OTHER = `memory-${PREFIX}-other`;
const M_GLOBAL = `memory-${PREFIX}-global`;

const pool = () => getDb();

async function archive(id: string): Promise<void> {
  await pool().query(`UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1`, [
    id,
  ]);
}

async function restore(id: string): Promise<void> {
  await pool().query(`UPDATE public.nodes SET archived = false, archived_at = NULL WHERE id = $1`, [
    id,
  ]);
}

async function row(id: string) {
  const memory = await Memories.findById(id);
  return { projectId: memory?.projectId, removed: memory?.projectRemovedAt != null };
}

/** What recall returns: unscoped (a workspace-wide thread) or scoped to projects. */
async function recalled(allowedProjectIds?: string[]): Promise<string[]> {
  const results = await memoryService.recall({
    agentId: AGENT_ID,
    query: WORD,
    limit: 20,
    ...(allowedProjectIds ? { projectScope: { allowedProjectIds } } : {}),
  });
  return results.map((memory) => memory.id).sort();
}

async function run(input: Record<string, unknown>, threadId: string): Promise<string> {
  return String(await memoryTool(input, {}, { agentId: AGENT_ID, threadId }));
}

describe('memories of a removed project', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: `${PREFIX} agent` });
    await Containers.create({ id: OTHER, name: `${PREFIX} B`, category: 'project' });
    await Threads.create({ id: T_OTHER, title: 'in B', projectId: OTHER });
    await Threads.create({ id: T_FLAT, title: 'flat', projectId: null });
  });

  beforeEach(async () => {
    await pool().query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [DOOMED]);
    await Containers.create({ id: DOOMED, name: `${PREFIX} A`, category: 'project' });
    const mk = (id: string, projectId: string | null) =>
      Memories.create({
        id,
        agentId: AGENT_ID,
        key: id,
        content: `${WORD} note ${id}`,
        projectId,
        verified: true,
      });
    await mk(M_DOOMED, DOOMED);
    await mk(M_OTHER, OTHER);
    await mk(M_GLOBAL, null);
  });

  afterAll(async () => {
    await pool().query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool().query(`DELETE FROM public.agents WHERE id = $1`, [AGENT_ID]);
    await pool().query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [[T_OTHER, T_FLAT]]);
    await pool().query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [[DOOMED, OTHER]]);
  });

  const save = () =>
    Memories.create({
      id: `memory-${PREFIX}-concurrent`,
      agentId: AGENT_ID,
      content: WORD,
      projectId: DOOMED,
    });
  const archiveProject = () =>
    transaction((tx) =>
      tx.query('UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1', [
        DOOMED,
      ])
    );

  it.each(['save first', 'archive first'])('serializes save and archive (%s)', async (order) => {
    if (order === 'save first') await overlapProjectWrites(save, () => archive(DOOMED));
    else await overlapProjectWrites(archiveProject, save);
    const id = `memory-${PREFIX}-concurrent`;
    expect(await row(id)).toEqual({ projectId: DOOMED, removed: true });
    expect((await Memories.findById(id))?.projectName).toBe(`${PREFIX} A`);
    expect(await row(M_DOOMED)).toEqual({ projectId: DOOMED, removed: true });
    expect(await recalled()).toEqual([M_GLOBAL, M_OTHER].sort());
  });

  it('moves into an archiving project with the removal flag', async () => {
    await overlapProjectWrites(archiveProject, () =>
      Memories.update(M_GLOBAL, { projectId: DOOMED })
    );
    expect(await row(M_GLOBAL)).toEqual({ projectId: DOOMED, removed: true });
    expect((await Memories.findById(M_GLOBAL))?.projectName).toBe(`${PREFIX} A`);
    expect(await recalled()).toEqual([M_OTHER]);
  });

  it('waits for a restore before reading the project state', async () => {
    await archive(DOOMED);
    await overlapProjectWrites(
      () =>
        transaction((tx) =>
          tx.query('UPDATE public.nodes SET archived = false, archived_at = NULL WHERE id = $1', [
            DOOMED,
          ])
        ),
      save
    );
    expect(await row(`memory-${PREFIX}-concurrent`)).toEqual({ projectId: DOOMED, removed: false });
  });

  it.each(['live', 'archived', 'deleted'])(
    'protects the same key in a %s project',
    async (state) => {
      if (state === 'archived') await archive(DOOMED);
      if (state === 'deleted')
        await pool().query('DELETE FROM public.nodes WHERE id = $1', [DOOMED]);
      const before = await Memories.findById(M_DOOMED);
      const create = { op: 'create', key: M_DOOMED, content: 'A different fact.' };
      const place =
        state === 'live'
          ? `in project "${PREFIX} A"`
          : `in a removed project "${PREFIX} A" (${state})`;
      for (const input of [
        create,
        { ...create, project_id: null },
        { ...create, project_id: OTHER },
      ]) {
        const reply = await run(input, T_OTHER);
        expect(reply).toContain(`already exists ${place} (id ${M_DOOMED}):`);
        expect(reply).toContain(before?.content);
        expect(await Memories.findById(M_DOOMED)).toEqual(before);
      }

      const extraction = await memoryService.store({
        agentId: AGENT_ID,
        threadId: T_OTHER,
        key: M_DOOMED,
        content: 'Extracted fact.',
        verified: false,
        status: 'active',
        projectId: null,
      });
      expect(extraction.status).toBe('key_conflict');
      expect(await Memories.findById(M_DOOMED)).toEqual(before);
      expect(await Memories.listKeyed({ agentId: AGENT_ID })).toHaveLength(3);

      expect(await run({ ...create, force: true }, T_OTHER)).toContain('Memory stored:');
      const copies = (await Memories.listKeyed({ agentId: AGENT_ID })).filter(
        (m) => m.key === M_DOOMED
      );
      expect(copies).toHaveLength(2);
      const copy = copies.find((m) => m.id !== M_DOOMED);
      if (!copy) throw new Error('Expected a separate memory');
      await expect(
        run({ op: 'update', key: M_DOOMED, mode: 'overwrite', content: 'Ambiguous.' }, T_OTHER)
      ).rejects.toThrow(/Pass memory_id/);
      const saved = await Memories.findById(copy.id);
      expect(saved).toMatchObject({
        content: create.content,
        projectId: OTHER,
        verified: true,
        projectRemovedAt: null,
        projectName: null,
      });
      expect(await Memories.findById(M_DOOMED)).toEqual(before);

      await run(
        { op: 'update', memory_id: M_DOOMED, mode: 'overwrite', content: 'Edited deliberately.' },
        T_OTHER
      );
      expect(await Memories.findById(M_DOOMED)).toMatchObject({
        content: 'Edited deliberately.',
        projectId: before?.projectId,
        projectRemovedAt: before?.projectRemovedAt,
        projectName: before?.projectName,
      });
      const move = { op: 'update', memory_id: M_DOOMED, project_id: OTHER };
      expect(await run(move, T_OTHER)).toContain('Nothing was changed:');
      await run({ ...move, force: true }, T_OTHER);
      expect(await Memories.findById(M_DOOMED)).toMatchObject({
        content: 'Edited deliberately.',
        projectId: OTHER,
        projectRemovedAt: null,
        projectName: null,
      });
      expect(await Memories.findById(copy.id)).toEqual(saved);
    }
  );

  it('also refuses the same project and honors an explicit global destination on force', async () => {
    const before = await Memories.findById(M_DOOMED);
    const create = { op: 'create', key: M_DOOMED, content: 'New global fact.' };
    expect(await run({ ...create, project_id: DOOMED }, T_OTHER)).toContain('Not saved:');
    expect(await run({ ...create, project_id: null, force: true }, T_OTHER)).toContain(
      'workspace-wide'
    );
    const copies = (await Memories.listKeyed({ agentId: AGENT_ID })).filter(
      (m) => m.key === M_DOOMED
    );
    expect(copies).toHaveLength(2);
    const copy = copies.find((m) => m.id !== M_DOOMED);
    if (!copy) throw new Error('Expected a separate global memory');
    expect(await Memories.findById(copy.id)).toMatchObject({
      content: create.content,
      projectId: null,
      projectRemovedAt: null,
      projectName: null,
      verified: true,
    });
    expect(await Memories.findById(M_DOOMED)).toEqual(before);
  });

  it('serializes two creates racing for the same unused key', async () => {
    const create = (key: string) =>
      memoryService.store({
        agentId: AGENT_ID,
        key,
        content: 'Concurrent fact.',
        projectId: OTHER,
      });
    await overlapProjectWrites(
      async () => {
        expect((await create('race.key')).status).toBe('saved');
      },
      async () => {
        expect((await create('RACE.KEY')).status).toBe('key_conflict');
      }
    );
    const rows = await Memories.listKeyed({ agentId: AGENT_ID });
    expect(rows.filter((m) => m.key.toLowerCase() === 'race.key')).toHaveLength(1);
  });

  it('allows a different owner to use the same key', async () => {
    const agentId = `agent-${PREFIX}-other`;
    await Agents.create({ id: agentId, name: 'Other agent' });
    try {
      const result = await memoryService.store({
        agentId,
        key: M_DOOMED,
        content: 'Independent fact.',
        projectId: DOOMED,
      });
      expect(result.status).toBe('saved');
      expect(await Memories.findByKey({ agentId }, M_DOOMED)).toMatchObject({
        agentId,
        content: 'Independent fact.',
      });
    } finally {
      await pool().query(
        'DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)',
        [agentId]
      );
      await pool().query('DELETE FROM public.agents WHERE id = $1', [agentId]);
    }
  });

  it.each([
    ['the thread’s project', undefined, 'That project no longer exists'],
    ['workspace-wide', null, 'This thread no longer exists'],
  ])(
    'refuses a save (%s) from a thread whose project is being deleted',
    async (_place, projectId, reason) => {
      const threadId = 'thread-6666666666666-memremovD';
      await Threads.create({ id: threadId, title: 'in A', projectId: DOOMED });
      const deleteProject = () =>
        transaction((tx) => tx.query('DELETE FROM public.nodes WHERE id = $1', [DOOMED]));

      await expect(
        overlapProjectWrites(deleteProject, () =>
          memoryService.store({
            agentId: AGENT_ID,
            threadId,
            key: 'late-save',
            content: 'Saved during the delete.',
            projectId,
          })
        )
      ).rejects.toThrow(reason);
      expect(await Memories.findByKey({ agentId: AGENT_ID }, 'late-save')).toBeNull();
    }
  );

  it('archiving a project flags its memories; restoring clears the flag', async () => {
    expect(await row(M_DOOMED)).toEqual({ projectId: DOOMED, removed: false });

    await archive(DOOMED);
    expect(await row(M_DOOMED)).toEqual({ projectId: DOOMED, removed: true });
    expect(await row(M_OTHER)).toEqual({ projectId: OTHER, removed: false });
    expect(await row(M_GLOBAL)).toEqual({ projectId: null, removed: false });

    await restore(DOOMED);
    expect(await row(M_DOOMED)).toEqual({ projectId: DOOMED, removed: false });
  });

  it('deleting a project keeps its memories, flagged, with no project', async () => {
    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [DOOMED]);
    expect(await row(M_DOOMED)).toEqual({ projectId: null, removed: true });
  });

  it.each([
    ['archived', () => archive(DOOMED)],
    ['deleted', () => pool().query(`DELETE FROM public.nodes WHERE id = $1`, [DOOMED])],
  ])(
    'recall leaves an %s project’s memories out, in a workspace-wide thread and in another project',
    async (_state, remove) => {
      // Before: a workspace-wide thread's recall is unscoped and sees it.
      expect(await recalled()).toEqual([M_DOOMED, M_GLOBAL, M_OTHER].sort());

      await remove();

      // A workspace-wide thread (unscoped).
      expect(await recalled()).toEqual([M_GLOBAL, M_OTHER].sort());
      // Another project: its own and workspace-wide only. A deleted project's
      // memory has no project id but is not workspace-wide.
      expect(await recalled([OTHER])).toEqual([M_GLOBAL, M_OTHER].sort());
      // Even recall scoped to the removed project itself (named in the query).
      expect(await recalled([DOOMED])).toEqual([M_GLOBAL]);
    }
  );

  it('the memory tool’s search still finds them, labeled', async () => {
    await archive(DOOMED);

    const out = await run({ op: 'search', query: WORD, limit: 10 }, T_FLAT);

    expect(out).toContain(`[${M_DOOMED}] (score: `);
    const labeled = out
      .split('\n')
      .filter((line) => line.includes(`from removed project ${PREFIX} A (archived)`));
    expect(labeled).toHaveLength(1);
    expect(labeled[0]).toContain(`[${M_DOOMED}]`);
    expect(out).toContain(`${WORD} note ${M_DOOMED}`);
  });

  it('browse labels them, and tells apart copies whose projects were both deleted', async () => {
    const second = 'container-6666666666666-memremovE';
    await Containers.create({ id: second, name: `${PREFIX} E`, category: 'project' });
    const copy = await memoryService.store({
      agentId: AGENT_ID,
      key: M_DOOMED,
      content: 'Second copy.',
      projectId: second,
      force: true,
    });
    if (copy.status !== 'saved') throw new Error('Expected a saved copy');

    const live = await run({ op: 'browse', path: M_DOOMED }, T_FLAT);
    expect(live).toContain(`(id: ${M_DOOMED}, in project "${PREFIX} A")`);

    await pool().query('DELETE FROM public.nodes WHERE id = ANY($1::text[])', [[DOOMED, second]]);

    const out = await run({ op: 'browse', path: M_DOOMED }, T_FLAT);
    expect(out).toContain(`(id: ${M_DOOMED}, from removed project ${PREFIX} A (deleted))`);
    expect(out).toContain(`(id: ${copy.id}, from removed project ${PREFIX} E (deleted))`);
  });

  it('browse labels a single memory from an archived project', async () => {
    await archive(DOOMED);
    const out = await run({ op: 'browse', path: M_DOOMED }, T_FLAT);
    expect(out).toContain(`${WORD} note ${M_DOOMED} (from removed project ${PREFIX} A (archived))`);
  });

  it('moving a memory to a live project or to workspace-wide clears the flag', async () => {
    await archive(DOOMED);

    const toProject = await run({ op: 'update', key: M_DOOMED, project_id: OTHER }, T_FLAT);
    expect(toProject).toContain(`project ${OTHER}`);
    expect(await row(M_DOOMED)).toEqual({ projectId: OTHER, removed: false });
    expect(await recalled([OTHER])).toContain(M_DOOMED);

    await Memories.update(M_DOOMED, { projectId: DOOMED });
    expect(await row(M_DOOMED)).toEqual({ projectId: DOOMED, removed: true });

    const toGlobal = await run({ op: 'update', key: M_DOOMED, project_id: null }, T_OTHER);
    expect(toGlobal).toContain('workspace-wide');
    expect(await row(M_DOOMED)).toEqual({ projectId: null, removed: false });
    expect(await recalled([OTHER])).toContain(M_DOOMED);
  });

  it('a deleted project’s memory is never called workspace-wide, and moving it clears the flag', async () => {
    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [DOOMED]);

    const appended = await run(
      { op: 'update', key: M_DOOMED, mode: 'append', content: 'More.' },
      T_FLAT
    );
    expect(appended).toContain(`from removed project ${PREFIX} A (deleted)`);
    expect(appended).not.toContain('workspace-wide');
    expect(await row(M_DOOMED)).toEqual({ projectId: null, removed: true });

    await run({ op: 'update', key: M_DOOMED, project_id: null }, T_FLAT);
    expect(await row(M_DOOMED)).toEqual({ projectId: null, removed: false });
  });

  it('a memory saved into an already archived project is flagged from the start', async () => {
    await archive(DOOMED);
    const late = `memory-${PREFIX}-late`;
    await Memories.create({
      id: late,
      agentId: AGENT_ID,
      key: late,
      content: `${WORD} late`,
      projectId: DOOMED,
    });
    expect(await row(late)).toEqual({ projectId: DOOMED, removed: true });
    expect(await recalled()).not.toContain(late);
  });
});
