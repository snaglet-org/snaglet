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
  toolExecutor: {
    execute: (...args: unknown[]) => executeMock(...args),
  },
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

function definition(id: string) {
  return {
    id,
    name: id,
    description: id,
    type: 'builtin',
    tier: 'core',
    categoryPath: 'search',
    parameters_schema: {},
    keywords: [],
  };
}

describe('McpGatewayService old tool names', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    'snaglet_workspace_search',
    'snaglet_thread_send',
    'snaglet_get_node',
    'snaglet_move',
    'snaglet_delete_doc',
    'snaglet_sandbox_run',
    'snaglet_uuid_generate',
    'snaglet_doc_search',
    'snaglet_git_log',
    'snaglet_workspace_move',
    'snaglet_thread_create',
  ])('answers the old name %s as an unknown tool', async (mcpName) => {
    getDefinitionMock.mockImplementation((id: string) =>
      ['search', 'shell', 'git', 'node', 'thread'].includes(id) ? definition(id) : undefined
    );

    const result = await mcpGatewayService.executeExternalToolCall(
      mcpName,
      {},
      { memberId: 'member-1', name: 'External test' }
    );

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: 'text',
        text: `Unknown tool: ${mcpName}. Call tools/list for the available Snaglet tools.`,
      },
    ]);
    expect(executeMock).not.toHaveBeenCalled();
  });
});
