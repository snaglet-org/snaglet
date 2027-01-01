/**
 * container(op) — each op hands its handler exactly the input it validates,
 * and a field that belongs only to the other op is refused before any handler
 * runs. `container_id` / `container_path` keep their op-specific meanings
 * (create: the parent; get and update: the target).
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const calls: Record<string, unknown[]> = {};
function record(name: string, input: unknown) {
  (calls[name] ??= []).push(input);
}

jest.mock('@server/services/ToolService/handlers/containers/getContainer', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('get', input), 'got')),
}));
jest.mock('@server/services/ToolService/handlers/containers/createContainer', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('create', input), 'created')),
}));
jest.mock('@server/services/ToolService/handlers/containers/updateContainer', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('update', input), 'updated')),
}));

import containerTool from '@server/services/ToolService/tools/workspace/containers/container/tool';
import definition from '@server/services/ToolService/tools/workspace/containers/container/definition';
import {
  listToolFolders,
  loadToolDefinition,
} from '@server/services/ToolService/scripts/lib/tool-metadata';
import { findResolvedAgentTool } from '@server/services/ToolService/lib/resolveAgentTool';
import type { ResolvedAgentTool } from '@server/services/AgentToolResolver';

const run = (input: Record<string, unknown>) => containerTool(input, {}, undefined);

beforeEach(() => {
  for (const k of Object.keys(calls)) delete calls[k];
});

describe('container(op) dispatch', () => {
  it('get → get_container handler input (the target only)', async () => {
    await run({ op: 'get', id: 'c-1' });
    await run({ op: 'get', path: '/Snaglet/x' });
    await run({ op: 'get', container_id: 'target-1', id: 'other' });
    expect(calls.get).toEqual([
      { container_id: 'c-1' },
      { container_path: '/Snaglet/x' },
      { container_id: 'target-1' },
    ]);
    expect(calls.update).toBeUndefined();
  });

  it('create → create_container handler input unchanged, no op', async () => {
    await run({
      op: 'create',
      name: 'N',
      parent_path: '/Snaglet',
      category: 'project',
      folder_path: '/p',
      github_url: 'g',
      sort_order: 2,
    });
    expect(calls.create).toEqual([
      {
        name: 'N',
        parent_path: '/Snaglet',
        category: 'project',
        folder_path: '/p',
        github_url: 'g',
        sort_order: 2,
      },
    ]);
  });

  it('update → update_container handler input (container_id/container_path, present facets only)', async () => {
    await run({ op: 'update', id: 'c-1', description: 'd', folder_path: null });
    await run({ op: 'update', path: '/Snaglet/x', github_url: '' });
    expect(calls.update).toEqual([
      { container_id: 'c-1', description: 'd', folder_path: null },
      { container_path: '/Snaglet/x', github_url: '' },
    ]);
  });

  it('create: container_id means the parent (passed through to create_container)', async () => {
    await run({ op: 'create', name: 'N', container_id: 'parent-1' });
    await run({ op: 'create', name: 'N', container_path: '/Snaglet' });
    expect(calls.create).toEqual([
      { name: 'N', container_id: 'parent-1' },
      { name: 'N', container_path: '/Snaglet' },
    ]);
    expect(calls.update).toBeUndefined();
  });

  it('update: container_id means the target (and wins over id)', async () => {
    await run({ op: 'update', container_id: 'target-1', description: 'd' });
    await run({ op: 'update', container_path: '/Snaglet/t', description: 'd' });
    await run({ op: 'update', container_id: 'target-1', id: 'other', description: 'd' });
    expect(calls.update).toEqual([
      { container_id: 'target-1', description: 'd' },
      { container_path: '/Snaglet/t', description: 'd' },
      { container_id: 'target-1', description: 'd' },
    ]);
    expect(calls.create).toBeUndefined();
  });

  it('refuses a missing or unknown op', async () => {
    await expect(run({ name: 'N' })).rejects.toThrow(/op is required/);
    await expect(run({ op: 'delete', id: 'c-1' })).rejects.toThrow(/get, create, update/);
    expect(calls).toEqual({});
  });

  it.each([
    ['create', { name: 'N', description: 'd' }, 'description'],
    ['create', { name: 'N', id: 'c-1' }, 'id'],
    ['create', { name: 'N', path: '/Snaglet' }, 'path'],
    ['update', { id: 'c-1', parent_id: 'p' }, 'parent_id'],
    ['update', { id: 'c-1', parent_path: '/Snaglet' }, 'parent_path'],
    ['update', { id: 'c-1', name: 'N' }, 'name'],
    ['update', { id: 'c-1', category: 'project' }, 'category'],
    ['update', { id: 'c-1', sort_order: 1 }, 'sort_order'],
    ['get', { id: 'c-1', description: 'd' }, 'description'],
    ['get', { id: 'c-1', folder_path: '/p' }, 'folder_path'],
    ['get', { id: 'c-1', name: 'N' }, 'name'],
  ])('op %s refuses %j (field %s) before any handler runs', async (op, fields, field) => {
    await expect(run({ op, ...fields })).rejects.toThrow(
      new RegExp(`\`${field}\` belongs to op .*Nothing was changed`)
    );
    expect(calls).toEqual({});
  });
});

describe('container definition', () => {
  const schema = definition.parameters_schema as {
    properties: Record<string, { enum?: string[] }>;
  };

  it('ops are get | create | update', () => {
    expect(schema.properties.op.enum).toEqual(['get', 'create', 'update']);
  });

  it('is findable as project and by linked-folder words', () => {
    expect(definition.aliases).toEqual(['project']);
    expect(definition.keywords).toEqual(
      expect.arrayContaining(['linked folder', 'project properties'])
    );
  });

  it('is core and nothing is confirm-gated (neither old tool was destructive)', () => {
    expect(definition.tier).toBe('core');
    expect(definition.destructive).toBeUndefined();
    expect(definition.destructiveOps).toEqual([]);
  });

  it('schema shows id/path only; container_id/container_path stay hidden', () => {
    expect(schema.properties).toHaveProperty('id');
    expect(schema.properties).toHaveProperty('path');
    expect(schema.properties).not.toHaveProperty('container_id');
    expect(schema.properties).not.toHaveProperty('container_path');
    expect(definition.param_aliases).toBeUndefined();
  });
});

describe('project alias', () => {
  it('no other builtin uses project as its id, name or alias', async () => {
    const loaded = await Promise.all(listToolFolders().map(loadToolDefinition));
    const claimants = loaded
      .map(({ definition: d }) => d)
      .filter((d) =>
        [d.id, d.name, ...(d.aliases ?? [])].some((name) => name.toLowerCase() === 'project')
      )
      .map((d) => d.id);
    expect(claimants).toEqual(['container']);
  });

  it('a call to project resolves to container, as chat dispatch and action look it up', () => {
    const asResolved = (d: { id: string; name: string; aliases?: string[] }) =>
      ({
        agentId: 'a',
        tool: { id: d.id, name: d.name, aliases: d.aliases ?? [] },
        settings: {},
        requiresConfirmation: false,
      }) as unknown as ResolvedAgentTool;
    const tools = [
      asResolved({ id: 'node', name: 'Node' }),
      asResolved(definition),
      asResolved({ id: 'doc', name: 'Doc' }),
    ];
    expect(findResolvedAgentTool(tools, 'project')?.tool.id).toBe('container');
    expect(findResolvedAgentTool(tools, 'Project')?.tool.id).toBe('container');
  });
});
