/**
 * Renaming an archived project renames it on its memories, against the real
 * database: through the model and through the `rename` tool, which renames an
 * archived container when told to. A live project's memories carry no name,
 * so renaming it writes none; a deleted project's memories keep the name it
 * had when it was deleted.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb, transaction, Agents, Containers, Memories, Projects } from '@snaglet/db';
import renameNode from '@server/services/ToolService/handlers/workspace/renameNode';
import { overlapProjectWrites } from './memoryProjectBarrier';

const PREFIX = 'mem-project-rename';
const AGENT_ID = `agent-${PREFIX}`;
const TRAVEL = 'container-8888888888888-memrenamA';
const M_TRAVEL = `memory-${PREFIX}-travel`;

const pool = () => getDb();

async function projectName(id: string): Promise<string | null | undefined> {
  return (await Memories.findById(id))?.projectName;
}

async function archive(id: string): Promise<void> {
  await pool().query(`UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1`, [
    id,
  ]);
}

describe('renaming a removed project', () => {
  beforeAll(async () => {
    await Agents.create({ id: AGENT_ID, name: `${PREFIX} agent` });
  });

  beforeEach(async () => {
    await pool().query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [TRAVEL]);
    await Containers.create({ id: TRAVEL, name: 'Travel', category: 'project' });
    await Memories.create({
      id: M_TRAVEL,
      agentId: AGENT_ID,
      key: M_TRAVEL,
      content: 'hotel note',
      projectId: TRAVEL,
    });
  });

  afterAll(async () => {
    await pool().query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool().query(`DELETE FROM public.agents WHERE id = $1`, [AGENT_ID]);
    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [TRAVEL]);
  });

  it.each(['container', 'project'])('waits for archive before a %s rename', async (kind) => {
    await overlapProjectWrites(
      () =>
        transaction((tx) =>
          tx.query('UPDATE public.nodes SET archived = true, archived_at = now() WHERE id = $1', [
            TRAVEL,
          ])
        ),
      () => (kind === 'project' ? Projects : Containers).update(TRAVEL, { name: 'Trips' })
    );
    expect(await projectName(M_TRAVEL)).toBe('Trips');
  });

  it('archives under the new name when rename gets the node first', async () => {
    await overlapProjectWrites(
      () => Containers.update(TRAVEL, { name: 'Trips' }),
      () => archive(TRAVEL)
    );
    expect(await projectName(M_TRAVEL)).toBe('Trips');
  });

  it('renaming an archived project renames it on its memories', async () => {
    await archive(TRAVEL);
    expect(await projectName(M_TRAVEL)).toBe('Travel');

    await Containers.update(TRAVEL, { name: 'Trips' });
    expect(await projectName(M_TRAVEL)).toBe('Trips');

    await renameNode(
      { id: TRAVEL, kind: 'container', new_title: 'Journeys', allow_archived: true },
      {},
      {}
    );
    expect((await Containers.findById(TRAVEL))?.name).toBe('Journeys');
    expect(await projectName(M_TRAVEL)).toBe('Journeys');
  });

  it('renaming a live project writes no name; a deleted project’s memories keep theirs', async () => {
    await Containers.update(TRAVEL, { name: 'Trips' });
    expect(await projectName(M_TRAVEL)).toBeNull();

    await pool().query(`DELETE FROM public.nodes WHERE id = $1`, [TRAVEL]);
    expect(await projectName(M_TRAVEL)).toBe('Trips');
  });
});
