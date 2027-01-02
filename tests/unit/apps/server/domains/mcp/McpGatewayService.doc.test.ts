/**
 * doc(op) at the MCP boundary: get, create and update are external, delete is
 * not. Uses the real curation map.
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

const docDefinition = {
  id: 'doc',
  name: 'Doc',
  description: 'doc',
  type: 'builtin',
  tier: 'core',
  categoryPath: 'docs',
  parameters_schema: {},
  keywords: [],
};

const call = (name: string, args: Record<string, unknown>) =>
  mcpGatewayService.executeExternalToolCall(name, args, caller);

describe('McpGatewayService doc(op)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getDefinitionMock.mockImplementation((id: string) =>
      id === 'doc' ? docDefinition : undefined
    );
    executeMock.mockResolvedValue({ success: true, output: 'ok', durationMs: 1 });
  });

  it.each([
    ['snaglet_doc', { op: 'get', id: 'doc-1' }],
    ['snaglet_doc', { op: 'create', title: 'T', parent_id: 'container-1' }],
    ['snaglet_doc', { op: 'update', id: 'doc-1', edits: [{ old_text: 'a', new_text: 'b' }] }],
    ['snaglet_doc', { op: 'create', title: 'T', parent_path: '/Snaglet' }],
  ])('allows %s %j', async (name, args) => {
    const result = await call(name, args);
    expect(result.isError).toBeFalsy();
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['snaglet_doc', { op: 'delete', id: 'doc-1' }],
    ['snaglet_doc', { op: 'delete', id: 'doc-1', force: true }],
    ['snaglet_doc', {}],
  ])('refuses %s %j (delete is not external)', async (name, args) => {
    const result = await call(name, args);
    expect(result.isError).toBe(true);
    expect(executeMock).not.toHaveBeenCalled();
  });
});
