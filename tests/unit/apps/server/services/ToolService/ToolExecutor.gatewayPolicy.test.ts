const handlers = new Map<string, jest.Mock>();
const definitions = new Map<string, Record<string, unknown>>();
const resolveAgentToolsMock = jest.fn();
const resolveAgentToolsForExecutionMock = jest.fn();
const findToolByIdMock = jest.fn();
const findAgentByIdMock = jest.fn();

jest.mock('@server/services/ToolService/ToolRegistry', () => ({
  toolRegistry: {
    isLoaded: true,
    size: 0,
    load: jest.fn().mockResolvedValue(undefined),
    getHandler: (id: string) => handlers.get(id),
    hasHandler: (id: string) => handlers.has(id),
    getDefinition: (id: string) => definitions.get(id),
    getToolIds: () => [...handlers.keys()],
  },
}));

jest.mock('@server/services/AgentToolResolver', () => ({
  resolveAgentTools: (...args: unknown[]) => resolveAgentToolsMock(...args),
  resolveAgentToolsForExecution: (...args: unknown[]) => resolveAgentToolsForExecutionMock(...args),
}));

jest.mock('@snaglet/db/tables/tools', () => ({
  Tools: { findById: (...args: unknown[]) => findToolByIdMock(...args) },
}));

jest.mock('@snaglet/db/tables/agents', () => ({
  Agents: { findById: (...args: unknown[]) => findAgentByIdMock(...args) },
}));

import { toolExecutor } from '@server/services/ToolService/ToolExecutor';
import type { ResolvedAgentTool } from '@server/services/AgentToolResolver';

function agentTool(id: string): ResolvedAgentTool {
  return {
    agentId: 'agent-1',
    settings: {},
    requiresConfirmation: false,
    tool: {
      id,
      name: id,
      description: id,
      type: 'builtin',
      parametersSchema: {},
      keywords: [],
      aliases: [],
      source: null,
      configJson: {},
      enabled: true,
      tier: 'core',
      categoryPath: 'test',
      providerId: null,
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    },
  };
}

describe('ToolExecutor unknown names and action gateway policy', () => {
  beforeEach(() => {
    handlers.clear();
    definitions.clear();
    jest.clearAllMocks();
    findToolByIdMock.mockResolvedValue(null);
    findAgentByIdMock.mockResolvedValue(null);
  });

  // An old id resolves to nothing: the call gets the same result as any name
  // without a handler.
  it.each([
    'exec_command',
    'shell_exec',
    'uuid_generate',
    'sandbox_run',
    'move_container',
    'git_commit',
    'get_clarification',
    'workspace_move',
    'thread_create',
    'git_status',
  ])('treats the old id %s as an unknown tool', async (name) => {
    handlers.set('shell', jest.fn().mockResolvedValue('canonical'));

    const result = await toolExecutor.execute({ name, input: {} }, agentTool(name));

    expect(result).toMatchObject({ success: false, error: `No handler for tool '${name}'` });
    expect(handlers.get('shell')).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'nested params',
      input: { tool: 'search', params: { query: 'nested' } },
      expected: { query: 'nested' },
    },
    {
      label: 'flat params',
      input: { tool_name: 'search', query: 'flat' },
      expected: { query: 'flat' },
    },
  ])('dispatches action $label exactly once', async ({ input, expected }) => {
    const canonicalHandler = jest.fn().mockResolvedValue('found');
    handlers.set('search', canonicalHandler);
    const target = agentTool('search');
    resolveAgentToolsMock.mockResolvedValue([target]);
    // The gateway judges the target as a real agent; one with no row
    // behind it is refused.
    findAgentByIdMock.mockResolvedValue({ id: 'agent-1', toolAccessMode: 'all' });

    const result = await toolExecutor.execute({ name: 'action', input }, agentTool('action'), {
      agentId: 'agent-1',
    });

    expect(result).toMatchObject({ success: true, output: 'found' });
    expect(resolveAgentToolsMock).toHaveBeenCalledWith('agent-1');
    expect(resolveAgentToolsForExecutionMock).not.toHaveBeenCalled();
    expect(canonicalHandler).toHaveBeenCalledTimes(1);
    expect(canonicalHandler).toHaveBeenCalledWith(expected, {}, { agentId: 'agent-1' });
  });

  it('does not let an action wrapper widen a constrained agent to a hidden target', async () => {
    resolveAgentToolsMock.mockResolvedValue([]);

    const result = await toolExecutor.execute(
      {
        name: 'action',
        input: { tool: 'search', params: { query: 'hidden' } },
      },
      agentTool('action'),
      { agentId: 'agent-1' }
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/unavailable or not permitted/i);
    // The model still gets its next step: search, where a blocked tool is
    // listed as blocked rather than missing.
    expect(result.error).toContain("tool({op: 'search', query: '<the thing or the verb>'})");
    expect(result.error).toContain('`blocked`');
    expect(resolveAgentToolsForExecutionMock).not.toHaveBeenCalled();
  });

  it('applies target specifier policy so action cannot bypass a guarded deny', async () => {
    const shellHandler = jest.fn().mockResolvedValue('should not run');
    handlers.set('shell', shellHandler);
    resolveAgentToolsMock.mockResolvedValue([agentTool('shell')]);
    findAgentByIdMock.mockResolvedValue({
      id: 'agent-1',
      toolAccessMode: 'deny_list',
      toolAccessAllowList: [],
      toolAccessDenyList: ['shell(rm:*)'],
    });

    const result = await toolExecutor.execute(
      {
        name: 'action',
        input: { tool: 'shell', params: { op: 'run', cmd: 'rm -rf /tmp/example' } },
      },
      agentTool('action'),
      { agentId: 'agent-1' }
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/blocked by tool-access policy/i);
    expect(shellHandler).not.toHaveBeenCalled();
  });

  it('does not let an action-routed git push bypass a shell git deny', async () => {
    const gitHandler = jest.fn().mockResolvedValue('should not run');
    handlers.set('git', gitHandler);
    resolveAgentToolsMock.mockResolvedValue([agentTool('git')]);
    findAgentByIdMock.mockResolvedValue({
      id: 'agent-1',
      toolAccessMode: 'deny_list',
      toolAccessAllowList: [],
      toolAccessDenyList: ['shell(git:*)'],
    });

    const result = await toolExecutor.execute(
      {
        name: 'action',
        input: {
          tool: 'git',
          params: { subcommand: 'push', remote: 'origin', branch: 'main' },
        },
      },
      agentTool('action'),
      { agentId: 'agent-1' }
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/blocked by tool-access policy/i);
    expect(gitHandler).not.toHaveBeenCalled();
  });
});
