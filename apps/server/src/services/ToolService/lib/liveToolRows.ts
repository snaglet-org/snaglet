import { toolRegistry } from '../ToolRegistry';

/**
 * `rows` without builtin tools whose definition is gone. The catalog sync
 * disables such a row and never deletes it, so it must not be offered in a
 * list a person picks from. An unloaded registry filters nothing.
 */
export function liveToolRows<T extends { id: string; type?: string | null }>(
  rows: readonly T[],
  liveIds: readonly string[] = toolRegistry.getToolIds()
): T[] {
  if (liveIds.length === 0) return [...rows];
  const live = new Set(liveIds);
  return rows.filter((row) => row.type !== 'builtin' || live.has(row.id));
}
