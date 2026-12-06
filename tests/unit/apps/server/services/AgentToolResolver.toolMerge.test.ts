/** The real discovery/authoring merge, using the shipped definitions. */
import { evaluateToolPermission } from '@server/services/ToolService/lib/toolPermission';
import toolDefinition from '@server/services/ToolService/tools/system/tool/definition';
import customToolDefinition from '@server/services/ToolService/tools/system/custom-tool/definition';
import type { ToolAccessConfig } from '@snaglet/shared/types';

const opsOf = (def: { parameters_schema: unknown }): string[] =>
  ((def.parameters_schema as { properties: Record<string, { enum?: string[] }> }).properties.op
    .enum ?? []) as string[];

const access = (partial: Partial<ToolAccessConfig>): ToolAccessConfig => ({
  mode: 'all',
  allowList: [],
  denyList: [],
  ...partial,
});

const allowedOps = (id: string, ops: string[], partial: Partial<ToolAccessConfig>): string[] =>
  ops.filter((op) => evaluateToolPermission(access(partial), id, { op }).decision === 'allow');

describe('tool / custom_tool merge', () => {
  it('advertises the documented ops', () => {
    expect(opsOf(toolDefinition)).toEqual(['search', 'schema']);
    expect(opsOf(customToolDefinition)).toEqual(['create', 'update']);
  });

  it('the discovery tool is always available, so no rule gates search or schema', () => {
    expect(
      allowedOps('tool', opsOf(toolDefinition), { mode: 'deny_list', denyList: ['tool'] })
    ).toEqual(['search', 'schema']);
  });

  it('authoring stays gateable: denying custom_tool blocks its ops', () => {
    expect(
      allowedOps('custom_tool', opsOf(customToolDefinition), {
        mode: 'deny_list',
        denyList: ['custom_tool'],
      })
    ).toEqual([]);
  });
});

describe('custom_tool op confirmation gate', () => {
  it('declares create and update as confirm-gated ops', () => {
    // both ops build and run agent-authored Node code as the user.
    expect(customToolDefinition.destructiveOps).toEqual(['create', 'update']);
  });

  it('puts custom_tool in the guarded tool set that seeds new agents', async () => {
    const { getGuardedToolIds } = await import('@server/services/ToolService/lib/guardedTools');
    expect(await getGuardedToolIds()).toContain('custom_tool');
  });
});
