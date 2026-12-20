/**
 * The `project_id` a memory tool call names: undefined when it is left out
 * (the default applies), null for workspace-wide (`null` or ""), or a
 * project's id. Anything else is refused before any write.
 */
export function readMemoryProjectId(input: Record<string, unknown>): string | null | undefined {
  if (!('project_id' in input) || input.project_id === undefined) return undefined;
  const value = input.project_id;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new Error('project_id must be a project id, or null for workspace-wide.');
  }
  return value.trim() || null;
}

/** How a saved memory's project reads to the agent. */
export function memoryProjectLabel(projectId: string | null): string {
  return projectId ? `project ${projectId}` : 'workspace-wide';
}
