/**
 * container op get — read a container's properties through the same row
 * `node` op get reads (integration, real DB). Each test creates its own
 * containers and removes them afterward.
 */

import { afterAll, describe, expect, it } from '@jest/globals';
import { Containers } from '@snaglet/db/tables/containers';
import containerTool from '@server/services/ToolService/tools/workspace/containers/container/tool';

interface Result {
  rawContent: {
    container: Record<string, unknown>;
    link: string;
  };
}

async function get(input: Record<string, unknown>): Promise<Result> {
  const out = await containerTool({ op: 'get', ...input }, {}, undefined);
  if (typeof out === 'string') throw new Error('expected structured result');
  return out as Result;
}

describe('container op get', () => {
  const createdIds: string[] = [];
  const suffix = `-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  afterAll(async () => {
    for (let i = createdIds.length - 1; i >= 0; i--) {
      try {
        await Containers.delete(createdIds[i]);
      } catch {
        // best-effort
      }
    }
  });

  it('reads a plain container: no project facets', async () => {
    const parent = await Containers.create({ name: `get-parent${suffix}` });
    createdIds.push(parent.id);
    const plain = await Containers.create({ name: `get-plain${suffix}`, parentId: parent.id });
    createdIds.push(plain.id);
    await Containers.update(plain.id, { description: 'just docs' });

    const { container, link } = (await get({ id: plain.id })).rawContent;
    expect(container).toEqual({
      id: plain.id,
      name: `get-plain${suffix}`,
      parent_id: parent.id,
      description: 'just docs',
      is_project: false,
      created_at: expect.anything(),
      updated_at: expect.anything(),
    });
    expect(link).toContain(plain.id);
  });

  it('reads a project with its facets set', async () => {
    const project = await Containers.create({
      name: `get-proj${suffix}`,
      category: 'project',
      folderPath: '/tmp/snaglet-get-container-test',
      githubUrl: 'git@github.com:example/repo.git',
      fileIndexingEnabled: true,
    });
    createdIds.push(project.id);

    const { container } = (await get({ id: project.id })).rawContent;
    expect(container).toMatchObject({
      id: project.id,
      parent_id: null,
      is_project: true,
      folder_path: '/tmp/snaglet-get-container-test',
      github_url: 'git@github.com:example/repo.git',
      file_indexing_enabled: true,
    });
  });

  it('reads a project with no facets set: present and null, indexing off', async () => {
    const project = await Containers.create({ name: `get-bare${suffix}`, category: 'project' });
    createdIds.push(project.id);

    const { container } = (await get({ id: project.id })).rawContent;
    expect(container).toMatchObject({
      is_project: true,
      description: null,
      folder_path: null,
      github_url: null,
      file_indexing_enabled: false,
    });
  });

  it('resolves a container by path', async () => {
    const project = await Containers.create({ name: `get-path${suffix}`, category: 'project' });
    createdIds.push(project.id);
    const child = await Containers.create({ name: 'Notes', parentId: project.id });
    createdIds.push(child.id);

    const { container } = (await get({ path: `/get-path${suffix}/Notes` })).rawContent;
    expect(container).toMatchObject({ id: child.id, parent_id: project.id, is_project: false });
  });

  it('refuses an unknown id', async () => {
    await expect(get({ id: `container-missing${suffix}` })).rejects.toThrow(
      /container not found: container-missing/
    );
  });

  it('refuses an unknown path', async () => {
    await expect(get({ path: `/no-such-container${suffix}` })).rejects.toThrow(
      /Container not found at path/
    );
  });
});
