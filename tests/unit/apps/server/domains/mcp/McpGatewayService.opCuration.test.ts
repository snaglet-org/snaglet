/**
 * Op curation at the MCP boundary: a merged `tool(op)` never reaches an op the
 * curated tier does not expose. Uses a fake `memory(op)` with only
 * `create`/`search` curated.
 */
const getDefinitionMock = jest.fn();
const executeMock = jest.fn();

jest.mock('@server/domains/mcp/mcpProjection', () => {
  const actual = jest.requireActual('@server/domains/mcp/mcpProjection');
  const curatedIds = [...actual.CURATED_TOOL_IDS, 'memory'];
  const curatedOps = { memory: ['create', 'search'] };
  return {
    ...actual,
    fromMcpToolName: (name: string) => actual.fromMcpToolName(name, { curatedIds }),
    isExternalOpAllowed: (toolId: string, op: string | null) =>
      actual.isExternalOpAllowed(toolId, op, curatedOps),
  };
});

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

function memoryDefinition() {
  return {
    id: 'memory',
    name: 'memory',
    description: 'memory',
    type: 'builtin',
    tier: 'core',
    categoryPath: 'memory',
    parameters_schema: {},
    keywords: [],
  };
}

describe('McpGatewayService op curation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getDefinitionMock.mockImplementation((id: string) =>
      id === 'memory' ? memoryDefinition() : undefined
    );
    executeMock.mockResolvedValue({ success: true, output: 'ok', durationMs: 1 });
  });

  it('refuses an uncurated op on the merged tool name with a plain message', async () => {
    const result = await mcpGatewayService.executeExternalToolCall(
      'snaglet_memory',
      { op: 'delete', memory_id: 'm1' },
      caller
    );
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toContain('op `delete`');
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('allows a curated op on the merged tool name', async () => {
    await mcpGatewayService.executeExternalToolCall(
      'snaglet_memory',
      { op: 'search', query: 'q' },
      caller
    );
    expect(executeMock).toHaveBeenCalledTimes(1);
  });
});
