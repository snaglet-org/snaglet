/** The real hook merge, using the shipped definition. */
import { evaluateToolPermission } from '@server/services/ToolService/lib/toolPermission';
import hookDefinition from '@server/services/ToolService/tools/system/hooks/hook/definition';
import type { ToolAccessConfig } from '@snaglet/shared/types';

const OPS = (hookDefinition.parameters_schema.properties as Record<string, { enum?: string[] }>).op
  .enum as string[];

const access = (partial: Partial<ToolAccessConfig>): ToolAccessConfig => ({
  mode: 'all',
  allowList: [],
  denyList: [],
  ...partial,
});

const allowedOps = (partial: Partial<ToolAccessConfig>): string[] =>
  OPS.filter((op) => evaluateToolPermission(access(partial), 'hook', { op }).decision === 'allow');

describe('hook merge', () => {
  it('advertises exactly the six ops', () => {
    expect(OPS).toEqual(['create', 'run', 'update', 'enable', 'disable', 'run_as']);
  });

  it('denying the canonical tool blocks every op', () => {
    expect(allowedOps({ mode: 'deny_list', denyList: ['hook'] })).toEqual([]);
  });
});

describe('hook op confirmation gate', () => {
  it('declares create, run, update, enable and run_as (and only those) as confirm-gated ops', async () => {
    const { default: definition } =
      await import('@server/services/ToolService/tools/system/hooks/hook/definition');
    // create writes agent code, run executes a saved hook's code, and
    // update/enable/run_as stage or hand code an actor's access — all run as
    // the user. disable only turns a hook off, so it stays ungated.
    expect(definition.destructiveOps).toEqual(['create', 'run', 'update', 'enable', 'run_as']);
  });

  it('puts hook in the guarded tool set that seeds new agents', async () => {
    const { getGuardedToolIds } = await import('@server/services/ToolService/lib/guardedTools');
    expect(await getGuardedToolIds()).toContain('hook');
  });
});
