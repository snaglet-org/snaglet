/**
 * node(op). Each op hands its handler exactly the input it validates. move
 * and rename are separate ops; a field belonging to the other op is refused
 * before anything runs.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const log: string[] = [];
const calls: Record<string, unknown[]> = {};
function record(name: string, input: unknown) {
  log.push(name);
  (calls[name] ??= []).push(input);
}

jest.mock('@server/services/ToolService/handlers/workspace/getNode', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('get', input), { id: 'doc-1' })),
}));
jest.mock('@server/services/ToolService/handlers/workspace/verifyIds', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('verify', input), { verified: [] })),
}));
jest.mock('@server/services/ToolService/handlers/workspace/workspaceTreeOp', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('tree', input), 'tree-text')),
}));
jest.mock('@server/services/ToolService/handlers/workspace/archiveNode', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('archive', input), { success: true })),
}));
jest.mock('@server/services/ToolService/handlers/workspace/restoreNode', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('restore', input), { success: true })),
}));

jest.mock('@server/services/ToolService/handlers/workspace/moveNode', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('move', input), { output: 'moved' })),
}));
jest.mock('@server/services/ToolService/handlers/workspace/renameNode', () => ({
  __esModule: true,
  default: jest.fn(async (input: unknown) => (record('rename', input), { output: 'renamed' })),
}));

import nodeTool from '@server/services/ToolService/tools/workspace/node/tool';
import definition from '@server/services/ToolService/tools/workspace/node/definition';

const run = (input: Record<string, unknown>) => nodeTool(input, {}, undefined);

beforeEach(() => {
  log.length = 0;
  for (const k of Object.keys(calls)) delete calls[k];
});

describe('node(op) dispatch', () => {
  it('get with id → get_node handler input (node_id), no op leaked', async () => {
    await run({ op: 'get', id: 'doc-1', include_children: true });
    expect(calls.get).toEqual([{ node_id: 'doc-1', include_children: true }]);
  });

  it('get with ids → verify_ids handler', async () => {
    await run({ op: 'get', ids: ['doc-1', 'doc-2'] });
    expect(calls.verify).toEqual([{ ids: ['doc-1', 'doc-2'] }]);
  });

  it('get refuses id and ids together', async () => {
    await expect(run({ op: 'get', id: 'doc-1', ids: ['doc-2'] })).rejects.toThrow('not both');
  });

  it('tree maps id → container_id and keeps scope/kinds', async () => {
    await run({ op: 'tree', id: 'container-1', kinds: ['doc'], scope: 'workspace' });
    expect(calls.tree).toEqual([
      { container_id: 'container-1', kinds: ['doc'], scope: 'workspace' },
    ]);
  });

  it('archive keeps kind container, defaults to node', async () => {
    await run({ op: 'archive', path: '/Snaglet/old', kind: 'container' });
    await run({ op: 'archive', id: 'doc-1' });
    expect(calls.archive).toEqual([
      { path: '/Snaglet/old', kind: 'container' },
      { id: 'doc-1', kind: 'node' },
    ]);
  });

  it('restore maps parent_id → container_id (null kept)', async () => {
    await run({ op: 'restore', id: 'doc-1', parent_id: null });
    expect(calls.restore).toEqual([{ node_id: 'doc-1', container_id: null }]);
  });

  it('refuses a missing or unknown op', async () => {
    await expect(run({ id: 'doc-1' })).rejects.toThrow('op is required');
    await expect(run({ op: 'delete', id: 'doc-1' })).rejects.toThrow('op is required');
  });
});

describe('node(op:move)', () => {
  it('maps to the move handler with its old field names', async () => {
    await run({ op: 'move', id: 'doc-1', parent_id: 'container-2', sort_order: 3 });
    expect(calls.move).toEqual([{ id: 'doc-1', new_parent_id: 'container-2', sort_order: 3 }]);
  });

  it('keeps null (root / flat) and parent_path', async () => {
    await run({ op: 'move', id: 'thread-1', kind: 'thread', parent_id: null });
    await run({ op: 'move', path: '/Snaglet/a', parent_path: '/' });
    expect(calls.move).toEqual([
      { id: 'thread-1', kind: 'thread', new_parent_id: null },
      { path: '/Snaglet/a', new_parent_path: '/' },
    ]);
  });

  it.each([{ title: 'New' }, { new_title: 'New' }, { validate_only: true }])(
    'refuses %j before anything runs',
    async (extra) => {
      await expect(
        run({ op: 'move', id: 'doc-1', parent_id: 'container-2', ...extra })
      ).rejects.toThrow('Nothing was changed');
      expect(log).toEqual([]);
    }
  );
});

describe('node(op:rename)', () => {
  it('maps to the rename handler (title → new_title, preview and labels kept)', async () => {
    await run({
      op: 'rename',
      id: 'doc-1',
      title: 'New',
      update_inline_labels: false,
      validate_only: true,
    });
    expect(calls.rename).toEqual([
      { id: 'doc-1', new_title: 'New', update_inline_labels: false, validate_only: true },
    ]);
  });

  it.each(['parent_id', 'parent_path', 'sort_order'])(
    'refuses placement field %s before anything runs',
    async (field) => {
      await expect(run({ op: 'rename', id: 'doc-1', title: 'New', [field]: 'x' })).rejects.toThrow(
        'Nothing was changed'
      );
      expect(log).toEqual([]);
    }
  );

  it.each(['thread'])('refuses a %s before anything runs', async (kind) => {
    await expect(run({ op: 'rename', id: `${kind}-1`, kind, title: 'New' })).rejects.toThrow(
      'docs, containers and images, not a thread'
    );
    expect(log).toEqual([]);
  });
});

describe('node definition', () => {
  const schema = definition.parameters_schema as {
    properties: Record<string, { enum?: string[] }>;
  };

  it('ops are get | tree | move | rename | archive | restore (no combined update)', () => {
    expect(schema.properties.op.enum).toEqual([
      'get',
      'tree',
      'move',
      'rename',
      'archive',
      'restore',
    ]);
  });

  it('is core, and no op is confirm-gated', () => {
    expect(definition.tier).toBe('core');
    expect(definition.destructive).toBeUndefined();
    expect(definition.destructiveOps).toEqual([]);
  });
});
