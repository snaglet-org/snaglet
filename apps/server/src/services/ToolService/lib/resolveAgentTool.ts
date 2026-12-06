import type { ResolvedAgentTool } from '@server/services/AgentToolResolver';
import { toSnakeCase } from '@snaglet/shared/utils';

/** Resolve the same id/name/definition-name surface used by chat dispatch. */
export function findResolvedAgentTool(
  tools: readonly ResolvedAgentTool[],
  lookup: string
): ResolvedAgentTool | undefined {
  const normalized = toSnakeCase(lookup);
  const lower = lookup.toLowerCase();
  return tools.find(
    ({ tool }) =>
      tool.id === lookup ||
      tool.id === normalized ||
      tool.name === lookup ||
      tool.name.toLowerCase() === lower ||
      (tool.aliases ?? []).some(
        (alias: string) => alias === lookup || alias.toLowerCase() === lower
      )
  );
}
