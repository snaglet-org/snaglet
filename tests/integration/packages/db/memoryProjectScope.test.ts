/**
 * Memories.hybridSearch `projectScope` (auto-recall project filter), against
 * the real database.
 *
 * A memory has its own project (`memories.project_id`, #285; NULL is
 * workspace-wide). With a scope, a memory is a candidate only when it is
 * workspace-wide or its project is in `allowedProjectIds`; its source thread
 * no longer matters. Without a scope the search is unscoped (explicit
 * memory-tool recall).
 *
 * Every arm (keyword-only, vector-only, hybrid) is executed so the extra
 * parameter placement is exercised in each SQL statement.
 */

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Agents, Containers, Memories, Threads, getDb } from '@snaglet/db';

const PREFIX = 'mem-project-scope-test';
const AGENT_ID = `agent-${PREFIX}`;

const PROJECT = 'container-3333333333333-memscope1';
const SUBPROJECT = 'container-3333333333333-memscope2';
const OTHER_PROJECT = 'container-3333333333333-memscope3';

const T_PROJECT = 'thread-3333333333333-memscopeA';
const T_SUB = 'thread-3333333333333-memscopeB';
const T_OTHER = 'thread-3333333333333-memscopeC';
const T_FLAT = 'thread-3333333333333-memscopeD';
const T_DELETED = 'thread-3333333333333-memscopeE';

const M = {
  project: `memory-${PREFIX}-project`,
  sub: `memory-${PREFIX}-sub`,
  other: `memory-${PREFIX}-other`,
  flat: `memory-${PREFIX}-flat`,
  global: `memory-${PREFIX}-global`,
};
// Source thread hard-deleted: memories_source_thread_id_fkey is ON DELETE
// SET NULL (#284). The memory keeps its own project (#285), so it stays in
// OTHER_PROJECT and never leaks into every project.
const M_DELETED_SOURCE = `memory-${PREFIX}-deleted-source`;
// Saved in a project thread but filed workspace-wide (project_id null).
const M_FILED_GLOBAL = `memory-${PREFIX}-filed-global`;
// Saved in a workspace-wide thread but filed under PROJECT.
const M_FILED_PROJECT = `memory-${PREFIX}-filed-project`;

// Shared keyword so every row matches the keyword arm.
const WORD = 'zephyrquokka';

async function ids(projectScope?: { allowedProjectIds: string[] }): Promise<string[]> {
  const rows = await Memories.hybridSearch(null, WORD, AGENT_ID, {
    limit: 20,
    ...(projectScope ? { projectScope } : {}),
  });
  return rows.map((r) => r.id).sort();
}

describe('Memories.hybridSearch projectScope (real DB)', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: `${PREFIX} agent` });
    await Containers.create({ id: PROJECT, name: `${PREFIX} project`, category: 'project' });
    await Containers.create({
      id: SUBPROJECT,
      name: `${PREFIX} subproject`,
      category: 'project',
      parentId: PROJECT,
    });
    await Containers.create({ id: OTHER_PROJECT, name: `${PREFIX} other`, category: 'project' });

    await Threads.create({ id: T_PROJECT, title: 'p', projectId: PROJECT });
    await Threads.create({ id: T_SUB, title: 's', projectId: SUBPROJECT });
    await Threads.create({ id: T_OTHER, title: 'o', projectId: OTHER_PROJECT });
    await Threads.create({ id: T_FLAT, title: 'f' });
    await Threads.create({ id: T_DELETED, title: 'd', projectId: OTHER_PROJECT });

    const mk = (id: string, sourceThreadId: string | null, projectId: string | null) =>
      Memories.create({
        id,
        agentId: AGENT_ID,
        key: id,
        content: `${WORD} probe for ${id}`,
        sourceThreadId,
        projectId,
      });
    await mk(M.project, T_PROJECT, PROJECT);
    await mk(M.sub, T_SUB, SUBPROJECT);
    await mk(M.other, T_OTHER, OTHER_PROJECT);
    await mk(M.flat, T_FLAT, null);
    await mk(M.global, null, null);
    await mk(M_DELETED_SOURCE, T_DELETED, OTHER_PROJECT);
    await mk(M_FILED_GLOBAL, T_OTHER, null);
    await mk(M_FILED_PROJECT, T_FLAT, PROJECT);
    await getDb().query(`DELETE FROM public.nodes WHERE id = $1`, [T_DELETED]);
  });

  afterAll(async () => {
    const pool = getDb();
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [
      [M_DELETED_SOURCE, M_FILED_GLOBAL, M_FILED_PROJECT],
    ]);
    await pool.query(`DELETE FROM public.agents WHERE id = $1`, [AGENT_ID]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [
      [T_PROJECT, T_SUB, T_OTHER, T_FLAT, T_DELETED],
    ]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [
      [SUBPROJECT, OTHER_PROJECT],
    ]);
    await pool.query(`DELETE FROM public.nodes WHERE id = $1`, [PROJECT]);
  });

  it('without a scope returns every memory (explicit recall unchanged)', async () => {
    expect(await ids()).toEqual(
      [...Object.values(M), M_DELETED_SOURCE, M_FILED_GLOBAL, M_FILED_PROJECT].sort()
    );
  });

  it('deleting a source thread keeps its memories, in their own project', async () => {
    const { rows } = await getDb().query(
      `SELECT source_thread_id, project_id FROM public.memories WHERE id = $1`,
      [M_DELETED_SOURCE]
    );
    expect(rows).toEqual([{ source_thread_id: null, project_id: OTHER_PROJECT }]);
  });

  it('single project: own + workspace-wide; never another project', async () => {
    // The deleted thread's memory stays in OTHER_PROJECT, so it is left out.
    expect(await ids({ allowedProjectIds: [PROJECT] })).toEqual(
      [M.project, M.flat, M.global, M_FILED_GLOBAL, M_FILED_PROJECT].sort()
    );
  });

  it("scope follows the memory's own project, not its source thread", async () => {
    // Filed workspace-wide from OTHER_PROJECT's thread: recalled everywhere.
    expect(await ids({ allowedProjectIds: [SUBPROJECT] })).toContain(M_FILED_GLOBAL);
    // Filed under PROJECT from a workspace-wide thread: only in PROJECT.
    expect(await ids({ allowedProjectIds: [SUBPROJECT] })).not.toContain(M_FILED_PROJECT);
    expect(await ids({ allowedProjectIds: [PROJECT] })).toContain(M_FILED_PROJECT);
  });

  it('nested project family: parent + subproject both allowed', async () => {
    const family = [PROJECT, SUBPROJECT];
    expect(await ids({ allowedProjectIds: family })).toEqual(
      [M.project, M.sub, M.flat, M.global, M_FILED_GLOBAL, M_FILED_PROJECT].sort()
    );
    // From the subproject's side the family is the same set; the other
    // project still never leaks in.
    expect(await ids({ allowedProjectIds: [SUBPROJECT, PROJECT] })).not.toContain(M.other);
  });

  it('a project named in the query can be allowed explicitly', async () => {
    const both = await ids({ allowedProjectIds: [PROJECT, OTHER_PROJECT] });
    expect(both).toContain(M.other);
    expect(both).toContain(M_DELETED_SOURCE);
  });

  it('empty allowed set = workspace-wide memories only', async () => {
    expect(await ids({ allowedProjectIds: [] })).toEqual([M.flat, M.global, M_FILED_GLOBAL].sort());
  });

  it('deleting a project makes its memories workspace-wide', async () => {
    const doomed = 'container-3333333333333-memscope9';
    const memory = `memory-${PREFIX}-doomed`;
    await Containers.create({ id: doomed, name: `${PREFIX} doomed`, category: 'project' });
    await Memories.create({
      id: memory,
      agentId: AGENT_ID,
      key: memory,
      content: `${WORD} doomed`,
      projectId: doomed,
    });
    await getDb().query(`DELETE FROM public.nodes WHERE id = $1`, [doomed]);
    const { rows } = await getDb().query(`SELECT project_id FROM public.memories WHERE id = $1`, [
      memory,
    ]);
    expect(rows).toEqual([{ project_id: null }]);
    await getDb().query(`DELETE FROM public.nodes WHERE id = $1`, [memory]);
  });

  it('refuses a project id that is not a project container', async () => {
    await expect(
      Memories.create({
        id: `memory-${PREFIX}-bad`,
        agentId: AGENT_ID,
        key: 'bad',
        content: 'x',
        projectId: T_PROJECT,
      })
    ).rejects.toThrow(/not a project container/);
  });

  it('vector-only and hybrid arms execute with the scope parameter', async () => {
    const vec = new Array(768).fill(0).map((_, i) => (i === 0 ? 1 : 0));
    // No embedding rows exist for these memories, so the vector arm returns
    // nothing; the point is that each SQL statement binds the scope param.
    await expect(
      Memories.hybridSearch(vec, '', AGENT_ID, { projectScope: { allowedProjectIds: [PROJECT] } })
    ).resolves.toEqual([]);
    const hybrid = await Memories.hybridSearch(vec, WORD, AGENT_ID, {
      limit: 20,
      projectScope: { allowedProjectIds: [PROJECT] },
    });
    expect(hybrid.map((r) => r.id)).not.toContain(M.other);
    expect(hybrid.map((r) => r.id)).toContain(M.project);
  });
});
