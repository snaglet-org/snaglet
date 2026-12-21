/**
 * The `project_id` a memory tool call names: undefined when it is left out
 * (the default applies), null for workspace-wide, or a project's id. An empty
 * string is refused rather than read as workspace-wide: models send "" for
 * optional fields they don't mean to set, and that would silently widen scope.
 * Anything else is refused before any write.
 */
export function readMemoryProjectId(input: Record<string, unknown>): string | null | undefined {
  if (!('project_id' in input) || input.project_id === undefined) return undefined;
  const value = input.project_id;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new Error('project_id must be a project id, or null for workspace-wide.');
  }
  const id = value.trim();
  if (!id) {
    throw new Error(
      "project_id is empty: leave it out for the thread's project, or pass null for workspace-wide."
    );
  }
  return id;
}

/** What a memory from an archived or deleted project is called wherever it is shown. */
export const REMOVED_PROJECT_LABEL = 'from a removed project';

/**
 * How a saved memory's project reads to the agent. A memory whose project was
 * archived or deleted is never called workspace-wide, even with no project id.
 */
export function memoryProjectLabel(projectId: string | null, projectRemoved = false): string {
  if (projectRemoved) return REMOVED_PROJECT_LABEL;
  return projectId ? `project ${projectId}` : 'workspace-wide';
}
