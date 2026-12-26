import { trimUntrustedToOneLine } from '@server/services/ToolService/handlers/search/workspaceSearch/helpers';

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

/** The longest project name a label shows; a longer one is cut with an ellipsis. */
export const PROJECT_NAME_MAX = 80;

/**
 * What a memory from an archived or deleted project is called wherever it is
 * shown, after "from" (or "From"): "removed project Travel (archived)" while
 * the project still exists (`projectId` set), "removed project Travel
 * (deleted)" once it is gone, and "a removed project" when no name was kept.
 * The name is user-written text shown to an agent, so it is flattened to one
 * line and a tag-shaped fragment in it is neutralized.
 */
export function removedProjectPhrase(projectId: string | null, projectName: string | null): string {
  const name = projectName ? trimUntrustedToOneLine(projectName, PROJECT_NAME_MAX) : '';
  if (!name) return 'a removed project';
  return `removed project ${name} (${projectId ? 'archived' : 'deleted'})`;
}

/**
 * How a saved memory's project reads to the agent. A memory whose project was
 * archived or deleted is never called workspace-wide, even with no project id.
 */
export function memoryProjectLabel(
  projectId: string | null,
  projectRemoved = false,
  projectName: string | null = null
): string {
  if (projectRemoved) return `from ${removedProjectPhrase(projectId, projectName)}`;
  return projectId ? `project ${projectId}` : 'workspace-wide';
}

export function keyConflictPlace(memory: {
  projectId: string | null;
  projectName: string | null;
  projectRemoved: boolean;
}): string {
  const name = memory.projectName
    ? trimUntrustedToOneLine(memory.projectName, PROJECT_NAME_MAX)
    : '';
  if (memory.projectRemoved) {
    return name
      ? `in a removed project "${name}" (${memory.projectId ? 'archived' : 'deleted'})`
      : 'in a removed project';
  }
  if (!memory.projectId) return 'global (whole workspace)';
  return name ? `in project "${name}"` : `in project ${memory.projectId}`;
}

/** One line per memory that shares a key: its id and where it lives. */
export function keyMatchLines(
  memories: ReadonlyArray<{ id: string } & Parameters<typeof keyConflictPlace>[0]>
): string {
  return memories.map((memory) => `- ${memory.id} ${keyConflictPlace(memory)}`).join('\n');
}
