import type { ActivityRowFilter } from '@snaglet/db/tables/agent_activity_log';

const ACTIVITY_ACTION_TYPES = ['tool_call', 'thinking'] as const;

/** Read `action_type` and `tool` params into a SQL-side row filter. */
export function resolveActivityRowFilter(params: Record<string, unknown>): ActivityRowFilter {
  const actionType =
    typeof params.action_type === 'string' && params.action_type.trim()
      ? params.action_type.trim()
      : undefined;
  const tool = typeof params.tool === 'string' && params.tool.trim() ? params.tool : undefined;
  return {
    ...(actionType ? { actionType } : {}),
    ...(tool ? { tools: [tool.trim()] } : {}),
  };
}

/** One-line hint for a filtered query that matched nothing. Undefined when no filter was set. */
export function emptyFilterHint(params: Record<string, unknown>): string | undefined {
  if (!params.action_type && !params.tool) return undefined;
  return `No entries matched. action_type is ${ACTIVITY_ACTION_TYPES.join('|')}; filter by tool name with tool.`;
}
