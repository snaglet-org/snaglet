/**
 * get_container — read one container's properties: name, parent,
 * description, whether it is a project, and dates; for a project also its
 * linked folder, git repository and whether file indexing is on.
 *
 * Reads through `readNodeRow` (the same join map `node` op get uses), so the
 * two tools never disagree. Children stay on `node` (`include_children`,
 * `tree`). An archived container reads as not found, as `node` op get does by
 * default.
 */

import type { ToolHandler } from '@server/services/ToolService/types';
import { readNodeRow } from '@server/services/ToolService/handlers/workspace/getNode';
import { resolveContainerByPath } from '@server/services/WorkspaceService/pathResolver';
import { isArchived } from '@server/services/ToolService/tools/_shared/archiveGuard';
import { linkForm } from '@server/services/ToolService/lib/linkForm';

const handler: ToolHandler = async (input) => {
  const i = (input ?? {}) as Record<string, unknown>;
  const containerId = typeof i.container_id === 'string' ? i.container_id.trim() : '';
  const containerPath = typeof i.container_path === 'string' ? i.container_path.trim() : '';
  if (containerId && containerPath) {
    throw new Error('get_container: pass either `id` or `path`, not both');
  }
  if (!containerId && !containerPath) {
    throw new Error('get_container: provide `id` or `path`');
  }

  const resolvedId = containerId || (await resolveContainerByPath(containerPath));
  if (!resolvedId) {
    throw new Error(`get_container: "${containerPath}" is the workspace root, not a container`);
  }

  const row = await readNodeRow(resolvedId);
  if (!row || row.type !== 'container') {
    throw new Error(
      row
        ? `get_container: ${resolvedId} is a ${row.type}, not a container; read it with \`node\` op get`
        : `get_container: container not found: ${resolvedId}`
    );
  }
  if (isArchived(row)) {
    throw new Error(
      `get_container: container not found: ${resolvedId} (it is archived; read it with \`node\` op get and include_archived: true)`
    );
  }

  const isProject = row.category === 'project';
  const name = row.title ?? '(untitled)';
  const container = {
    id: row.id,
    name,
    parent_id: row.container_id,
    description: row.description,
    is_project: isProject,
    created_at: row.created_at,
    updated_at: row.updated_at,
    // Project facets: always present on a project (null when unset), absent
    // on a plain container, which cannot carry them.
    ...(isProject
      ? {
          folder_path: row.folder_path,
          github_url: row.github_url,
          file_indexing_enabled: row.file_indexing_enabled === true,
        }
      : {}),
  };
  const result = { container, link: linkForm('container', row.id, name) };
  return { output: JSON.stringify(result, null, 2), rawContent: result };
};

export default handler;
