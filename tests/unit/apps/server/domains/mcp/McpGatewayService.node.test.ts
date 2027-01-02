/**
 * node(op) at the MCP boundary: get (single id), tree and move are external;
 * rename, update, archive and restore are not. Uses the real curation map.
 */
const getDefinitionMock = jest.fn();
const executeMock = jest.fn();

jest.mock('@server/services/ToolService/ToolRegistry', () => ({
  toolRegistry: {
    isLoaded: true,
    load: jest.fn().mockResolvedValue(undefined),
    getDefinition: (...args: unknown[]) => getDefinitionMock(...args),
    getAllDefinitions: jest.fn().mockReturnValue({}),
  },
}));

jest.mock('@server/services/ToolService/ToolExecutor', () => ({
  toolExecutor: { execute: (...args: unknown[]) => executeMock(...args) },
}));

jest.mock('@snaglet/db/tables/containers', () => ({
  Containers: {},
}));
jest.mock('@snaglet/db/tables/projects', () => ({
  Projects: {},
}));

jest.mock('@server/realtime/actorContext', () => ({
  runWithActor: (_actor: unknown, operation: () => unknown) => operation(),
}));

import { mcpGatewayService } from '@server/domains/mcp/McpGatewayService';

const caller = { memberId: 'member-1', name: 'External test' };

const nodeDefinition = {
  id: 'node',
  name: 'Node',
  description: 'node',
  type: 'builtin',
  tier: 'core',
  categoryPath: 'workspace',
  parameters_schema: {},
  keywords: [],
};

const call = (name: string, args: Record<string, unknown>) =>
  mcpGatewayService.executeExternalToolCall(name, args, caller);

describe('McpGatewayService node(op)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getDefinitionMock.mockImplementation((id: string) =>
      id === 'node' ? nodeDefinition : undefined
    );
    executeMock.mockResolvedValue({ success: true, output: 'ok', durationMs: 1 });
  });

  it.each([
    ['snaglet_node', { op: 'get', id: 'doc-1' }],
    ['snaglet_node', { op: 'tree' }],
    ['snaglet_node', { op: 'move', id: 'doc-1', parent_id: 'container-1', sort_order: 0 }],
  ])('allows %s %j', async (name, args) => {
    const result = await call(name, args);
    expect(result.isError).toBeFalsy();
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a multi-id get', async () => {
    const result = await call('snaglet_node', { op: 'get', ids: ['doc-1', 'doc-2'] });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toContain('`ids` is not a parameter of snaglet_node op get');
    expect(executeMock).not.toHaveBeenCalled();
  });

  it.each([
    ['snaglet_node', { op: 'rename', id: 'doc-1', title: 'New' }],
    ['snaglet_node', { op: 'update', id: 'doc-1', parent_id: 'c-1' }],
    ['snaglet_node', { op: 'archive', id: 'doc-1' }],
    ['snaglet_node', { op: 'restore', id: 'doc-1' }],
    ['snaglet_node', {}],
  ])('refuses %s %j (rename/archive/restore are not external)', async (name, args) => {
    const result = await call(name, args);
    expect(result.isError).toBe(true);
    expect(executeMock).not.toHaveBeenCalled();
  });
});
