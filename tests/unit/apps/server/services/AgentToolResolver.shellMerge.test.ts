/** The real shell merge, end to end, including the command guard engine. */
const listResolvableMock = jest.fn();
const findAgentByIdMock = jest.fn();

jest.mock('@snaglet/db/tables/tools', () => ({
  Tools: { listResolvable: (...args: unknown[]) => listResolvableMock(...args) },
}));
jest.mock('@snaglet/db/tables/agents', () => ({
  Agents: { findById: (...args: unknown[]) => findAgentByIdMock(...args) },
}));
jest.mock('@server/services/ToolAvailabilityService', () => ({
  getToolAvailability: jest.fn().mockResolvedValue('available'),
}));
jest.mock('@server/services/McpService', () => ({
  mcpService: {
    ensureServersConnected: jest.fn(),
    getToolDefsForServers: jest.fn().mockReturnValue([]),
    getConfirmationPolicy: jest.fn().mockReturnValue(true),
  },
}));

import { resolveAgentTools } from '@server/services/AgentToolResolver';
import { evaluateToolPermission } from '@server/services/ToolService/lib/toolPermission';
import shellDefinition from '@server/services/ToolService/tools/system/shell/shell/definition';
import type { ToolRow } from '@snaglet/db/tables/tools';
import type { ToolAccessConfig } from '@snaglet/shared/types';

const OPS = (shellDefinition.parameters_schema.properties as Record<string, { enum?: string[] }>).op
  .enum as string[];

function shellRow(): ToolRow {
  return {
    id: 'shell',
    name: shellDefinition.name,
    description: shellDefinition.description,
    type: 'builtin',
    parametersSchema: shellDefinition.parameters_schema,
    keywords: [],
    aliases: [],
    source: null,
    configJson: {},
    enabled: true,
    tier: 'core',
    categoryPath: 'shell',
    providerId: null,
    sortOrder: 20,
    createdAt: '',
    updatedAt: '',
  } as ToolRow;
}

const access = (partial: Partial<ToolAccessConfig>): ToolAccessConfig => ({
  mode: 'all',
  allowList: [],
  denyList: [],
  ...partial,
});

async function advertised(partial: Partial<ToolAccessConfig>): Promise<boolean> {
  findAgentByIdMock.mockResolvedValue({
    id: 'agent-1',
    toolAccessMode: partial.mode ?? 'all',
    toolAccessAllowList: partial.allowList ?? [],
    toolAccessDenyList: partial.denyList ?? [],
    toolOverrides: null,
    mcpServers: null,
  });
  const resolved = await resolveAgentTools('agent-1');
  return resolved.some(({ tool }) => tool.id === 'shell');
}

const decide = (partial: Partial<ToolAccessConfig>, name: string, input: Record<string, unknown>) =>
  evaluateToolPermission(access(partial), name, input).decision;

describe('shell merge', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    listResolvableMock.mockResolvedValue([shellRow()]);
  });

  it('ships ops run and write', () => {
    expect(OPS).toEqual(['run', 'write']);
  });

  it('a command allow never approves another command', () => {
    const partial = { mode: 'allow_list' as const, allowList: ['shell(git:*)'] };
    expect(decide(partial, 'shell', { op: 'run', cmd: 'git status' })).toBe('allow');
    expect(decide(partial, 'shell', { op: 'run', cmd: 'rm -rf /tmp/x' })).toBe('ask');
  });

  it('a scoped deny applies to the merged tool and keeps it advertised', async () => {
    const partial = { mode: 'deny_list' as const, denyList: ['shell(rm:*)'] };
    expect(await advertised(partial)).toBe(true);
    expect(decide(partial, 'shell', { op: 'run', cmd: 'rm -rf /tmp/x' })).toBe('deny');
    expect(decide(partial, 'shell', { op: 'run', cmd: 'ls' })).toBe('allow');
  });

  it('a bare deny hides shell and blocks both ops', async () => {
    const partial = { mode: 'deny_list' as const, denyList: ['shell'] };
    expect(await advertised(partial)).toBe(false);
    expect(decide(partial, 'shell', { op: 'run', cmd: 'ls' })).toBe('deny');
    expect(decide(partial, 'shell', { op: 'write', session_id: 1 })).toBe('deny');
  });

  it('a bare allow covers both ops', () => {
    const partial = { mode: 'allow_list' as const, allowList: ['shell'] };
    expect(decide(partial, 'shell', { op: 'run', cmd: 'rm -rf /tmp/x' })).toBe('allow');
    expect(decide(partial, 'shell', { op: 'write', session_id: 1 })).toBe('allow');
  });
});
