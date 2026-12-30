import { resolveMemoryOwner } from '@server/services/ToolService/ToolValidation';
import type { ToolHandler } from '@server/services/ToolService/types';
import { memoryService } from '@server/services/MemoryService';
import { memoryBranches, normalizeMemoryKey } from '@server/services/memoryKey';
import { asTrimmedString } from '@snaglet/shared/utils';
import type { KeyedMemory } from '@snaglet/db/tables/memories';
import { keyConflictPlace, memoryProjectLabel } from './memoryProject';

const MAX_LINES = 40;
const CONTENT_PREVIEW_CHARS = 200;

function memoryLine(memory: KeyedMemory, sharedKey = false): string {
  const text = memory.content.replace(/\s+/g, ' ').trim();
  const preview =
    text.length > CONTENT_PREVIEW_CHARS ? `${text.slice(0, CONTENT_PREVIEW_CHARS)}…` : text;
  const notes: string[] = [];
  // Recall finds a browsed copy by the id right after its text (memoryRecallInContext).
  if (sharedKey) notes.push(`id: ${memory.id}`);
  if (memory.projectRemoved) {
    notes.push(memoryProjectLabel(memory.projectId, true, memory.projectName));
  } else if (sharedKey) {
    notes.push(keyConflictPlace(memory));
  }
  return `[${memory.key}] ${preview}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** memory(op: browse): walk the owner's key tree one level at a time. */
const tool: ToolHandler = async (input, _settings, context) => {
  const givenPath = asTrimmedString(input.path);
  const path = givenPath ? normalizeMemoryKey(givenPath) : '';
  if (path === null) throw new Error(`path '${givenPath}' is not a memory key path.`);
  const owner = await resolveMemoryOwner(context, 'memory (browse)');

  const memories = await memoryService.listKeyed(owner);
  const keys = memories.map((memory) => memory.key);
  const byKey = new Map(memories.map((memory) => [memory.key, memory]));
  const here = memories.filter((memory) => memory.key === path);
  const children = memoryBranches(keys, path);

  if (!here.length && children.length === 0) {
    if (!path) return 'No keyed memories yet.';
    const top = memoryBranches(keys).map((branch) => branch.path);
    return `Nothing under '${path}'.${top.length ? ` Top level: ${top.join(', ')}.` : ''}`;
  }

  const lines: string[] = [];
  for (const memory of here) lines.push(memoryLine(memory, here.length > 1));
  for (const child of children) {
    // A child whose one memory sits at its own key is shown as that memory, not as a branch.
    const only = child.count === 1 ? byKey.get(child.path) : undefined;
    lines.push(only ? memoryLine(only) : `${child.path}  (${child.count} memories)`);
  }
  const reply = [path ? `Under '${path}':` : 'Top level:', ...lines.slice(0, MAX_LINES)];
  if (lines.length > MAX_LINES) reply.push(`…and ${lines.length - MAX_LINES} more.`);
  return reply.join('\n');
};

export default tool;
