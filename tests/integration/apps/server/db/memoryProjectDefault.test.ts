/**
 * Where a saved memory belongs, through the `memory` tool against the
 * real database: a new memory takes the thread's project by default, the
 * agent can file it workspace-wide (`project_id: null`) or under another
 * project, an id that isn't a live project is refused, an update by key
 * keeps the project, and `update` with only `project_id` moves it.
 * Compaction extraction files facts about the person and lessons
 * workspace-wide and the rest under the thread's project.
 */

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getDb, Agents, Containers, Memories, Threads } from '@snaglet/db';
import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';
import { extractedMemoryProject } from '@server/services/summary/memoryExtraction';
import { memoryService } from '@server/services/MemoryService';

const PREFIX = 'mem-project-default';
const AGENT_ID = `agent-${PREFIX}`;
const PROJECT = 'container-4444444444444-memdefltA';
const OTHER = 'container-4444444444444-memdefltB';
const ARCHIVED = 'container-4444444444444-memdefltC';
const T_PROJECT = 'thread-4444444444444-memdefltA';
const T_FLAT = 'thread-4444444444444-memdefltB';

const ctx = (threadId: string) => ({ agentId: AGENT_ID, threadId });

async function run(input: Record<string, unknown>, threadId: string): Promise<string> {
  return String(await memoryTool(input, {}, ctx(threadId)));
}

async function projectOf(key: string): Promise<string | null | undefined> {
  return (await Memories.findByKey({ agentId: AGENT_ID }, key))?.projectId;
}

describe('which project a saved memory is associated with', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: `${PREFIX} agent` });
    await Containers.create({ id: PROJECT, name: `${PREFIX} A`, category: 'project' });
    await Containers.create({ id: OTHER, name: `${PREFIX} B`, category: 'project' });
    await Containers.create({ id: ARCHIVED, name: `${PREFIX} C`, category: 'project' });
    await getDb().query(
      `UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1`,
      [ARCHIVED]
    );
    await Threads.create({ id: T_PROJECT, title: 'in A', projectId: PROJECT });
    await Threads.create({ id: T_FLAT, title: 'flat', projectId: null });
  });

  afterAll(async () => {
    const pool = getDb();
    await pool.query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool.query(`DELETE FROM public.agents WHERE id = $1`, [AGENT_ID]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [[T_PROJECT, T_FLAT]]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [
      [PROJECT, OTHER, ARCHIVED],
    ]);
  });

  it("defaults to the thread's project, and says so", async () => {
    const out = await run(
      { op: 'create', key: 'a.deploy', content: 'A deploys on Fridays.' },
      T_PROJECT
    );
    expect(out).toContain(`project ${PROJECT}`);
    expect(await projectOf('a.deploy')).toBe(PROJECT);
  });

  it('defaults to workspace-wide in a workspace-wide thread', async () => {
    const out = await run({ op: 'create', key: 'flat.note', content: 'A flat note.' }, T_FLAT);
    expect(out).toContain('workspace-wide');
    expect(await projectOf('flat.note')).toBeNull();
  });

  it('files it workspace-wide with project_id null, from a project thread', async () => {
    await run(
      { op: 'create', key: 'user.tone', content: 'Prefers short replies.', project_id: null },
      T_PROJECT
    );
    expect(await projectOf('user.tone')).toBeNull();
  });

  it('files it under another project by id', async () => {
    await run(
      { op: 'create', key: 'b.owner', content: 'B is owned by Sam.', project_id: OTHER },
      T_PROJECT
    );
    expect(await projectOf('b.owner')).toBe(OTHER);
  });

  it('refuses an id that is not a live project, and saves nothing', async () => {
    await expect(
      run({ op: 'create', key: 'bad.one', content: 'x', project_id: T_FLAT }, T_PROJECT)
    ).rejects.toThrow(/not a project/);
    await expect(
      run({ op: 'create', key: 'bad.two', content: 'x', project_id: ARCHIVED }, T_PROJECT)
    ).rejects.toThrow(/archived/);
    await expect(
      run({ op: 'create', key: 'bad.three', content: 'x', project_id: 42 }, T_PROJECT)
    ).rejects.toThrow(/project_id must be/);
    for (const empty of ['', '   ']) {
      await expect(
        run({ op: 'create', key: 'bad.four', content: 'x', project_id: empty }, T_PROJECT)
      ).rejects.toThrow(/project_id is empty: leave it out .* or pass null for workspace-wide/);
      await expect(
        run({ op: 'update', key: 'a.deploy', project_id: empty }, T_PROJECT)
      ).rejects.toThrow(/project_id is empty/);
    }
    expect(await projectOf('bad.four')).toBeUndefined();
    expect(await projectOf('a.deploy')).toBe(PROJECT);
    expect(await projectOf('bad.one')).toBeUndefined();
    expect(await projectOf('bad.two')).toBeUndefined();
  });

  it('an update by key keeps the project, from any thread', async () => {
    await run({ op: 'create', key: 'b.owner', content: 'B is owned by Sam and Ana.' }, T_FLAT);
    expect(await projectOf('b.owner')).toBe(OTHER);
    await run({ op: 'update', key: 'b.owner', mode: 'append', content: 'Ana leads.' }, T_PROJECT);
    expect(await projectOf('b.owner')).toBe(OTHER);
  });

  it('update with only project_id moves the memory and keeps its text', async () => {
    const out = await run({ op: 'update', key: 'a.deploy', project_id: null }, T_PROJECT);
    expect(out).toContain('workspace-wide');
    const moved = await Memories.findByKey({ agentId: AGENT_ID }, 'a.deploy');
    expect(moved).toMatchObject({ projectId: null, content: 'A deploys on Fridays.' });
    await run({ op: 'update', key: 'a.deploy', project_id: PROJECT }, T_FLAT);
    expect(await projectOf('a.deploy')).toBe(PROJECT);
  });

  it('update with neither mode nor project_id is refused', async () => {
    await expect(run({ op: 'update', key: 'a.deploy' }, T_PROJECT)).rejects.toThrow(
      /mode is required/
    );
  });

  it('extraction files the person and lessons workspace-wide, the rest under the thread', async () => {
    for (const kind of ['user', 'agent'] as const)
      expect(extractedMemoryProject(kind)).toEqual({ projectId: null });
    for (const kind of ['connection', 'understanding'] as const)
      expect(extractedMemoryProject(kind)).toEqual({});

    await memoryService.store({
      agentId: AGENT_ID,
      threadId: T_PROJECT,
      key: 'agent.slow-tests',
      content: 'Run tests one at a time.',
      verified: false,
      ...extractedMemoryProject('agent'),
    });
    await memoryService.store({
      agentId: AGENT_ID,
      threadId: T_PROJECT,
      key: 'connection.a-needs-b',
      content: 'A depends on B.',
      verified: false,
      ...extractedMemoryProject('connection'),
    });
    expect(await projectOf('agent.slow-tests')).toBeNull();
    expect(await projectOf('connection.a-needs-b')).toBe(PROJECT);
  });
});
