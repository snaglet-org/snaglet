import { resolveMemoryOwner } from '@server/services/ToolService/ToolValidation';
import type { ToolHandler } from '@server/services/ToolService/types';
import {
  memoryService,
  type EditMemoryResult,
  type MemoryEdit,
} from '@server/services/MemoryService';
import { asTrimmedString } from '@snaglet/shared/utils';
import { MEMORY_KEY_GUIDANCE, normalizeMemoryKey } from '@server/services/memoryKey';
import {
  keyConflictPlace,
  keyMatchLines,
  memoryProjectLabel,
  readMemoryProjectId,
} from './memoryProject';

const MODES = ['overwrite', 'append', 'replace'] as const;
type Mode = (typeof MODES)[number];

function isMode(value: unknown): value is Mode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

/** Raw string read — unlike asTrimmedString, '' survives (a valid replace_with). */
function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Turn the agent-facing params into the service's MemoryEdit. Every mode's
 * requirements fail here, before any lookup, so a malformed call never touches
 * the store.
 */
function buildEdit(mode: Mode, input: Record<string, unknown>): MemoryEdit {
  if (mode === 'replace') {
    const find = readString(input.find);
    if (!find) {
      throw new Error(
        'replace mode requires a non-empty `find` string — the literal text to look for in the memory.'
      );
    }
    const replaceWith = readString(input.replace_with);
    if (replaceWith === undefined) {
      throw new Error(
        'replace mode requires `replace_with` — pass "" to delete the found text outright.'
      );
    }
    return { mode, find, replaceWith, all: input.all === true };
  }

  const content = readString(input.content);
  if (!content?.trim()) throw new Error(`${mode} mode requires non-empty \`content\`.`);
  if (mode === 'append') {
    const separator = readString(input.separator);
    return separator === undefined ? { mode, content } : { mode, content, separator };
  }
  return { mode, content };
}

function readNewKey(value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined;
  const key = normalizeMemoryKey(value);
  if (!key) throw new Error(`new_key is not usable. A key is ${MEMORY_KEY_GUIDANCE}.`);
  return key;
}

function keyTakenReply({
  id,
  existing,
}: Extract<EditMemoryResult, { status: 'key_conflict' }>): string {
  return (
    `Nothing was changed: a memory with the key '${existing.key}' already exists ${keyConflictPlace(existing)} (id ${existing.id}):\n\n${existing.content}\n\n` +
    `If it is the same fact, delete the one you were changing (memory_id ${id}). ` +
    `To add to the existing one or correct it, update memory_id ${existing.id} with mode "append" or "overwrite", then delete ${id}. ` +
    `If it is a different fact, repeat this update with a new_key that is free. ` +
    `To keep both under the same key, repeat it with force: true.`
  );
}

const tool: ToolHandler = async (input, _settings, context) => {
  // Exactly one target, mirroring the owner resolution's discipline: guessing
  // between two selectors is how you edit the wrong memory.
  const memoryId = asTrimmedString(input.memory_id);
  const key = asTrimmedString(input.key);
  if (memoryId && key) {
    throw new Error('memory update targets one memory: pass memory_id or key, not both.');
  }
  if (!memoryId && !key) {
    throw new Error('memory update requires one of memory_id or key.');
  }

  const projectId = readMemoryProjectId(input);
  const newKey = readNewKey(input.new_key);
  if (input.force !== undefined && typeof input.force !== 'boolean') {
    throw new Error('force must be true or false.');
  }
  const mode = input.mode;
  // Only a move or a rename may leave mode out.
  const changesText = Boolean(input.content || input.find || input.replace_with);
  if (mode !== undefined || changesText || (projectId === undefined && !newKey)) {
    if (!isMode(mode)) {
      throw new Error(
        `mode is required and must be one of ${MODES.join(' | ')} (leave it out only to move the memory with project_id or rename it with new_key).`
      );
    }
  }
  const edit = isMode(mode) ? buildEdit(mode, input) : undefined;

  const owner = await resolveMemoryOwner(context, 'memory (update)');
  const result = await memoryService.edit({
    ...owner,
    memoryId,
    key,
    ...(edit ? { edit } : {}),
    ...(projectId !== undefined ? { projectId } : {}),
    ...(newKey ? { newKey } : {}),
    ...(input.force === true ? { force: true } : {}),
  });

  switch (result.status) {
    case 'updated':
      // `(id: …)` then a blank line then the content: recall matches an updated
      // memory by exactly that (memoryRecallInContext), so the project goes first.
      return `Memory updated: '${result.key ?? result.id}', ${memoryProjectLabel(result.projectId, result.projectRemoved, result.projectName)} (id: ${result.id})\n\n${result.content}`;
    case 'key_conflict':
      return keyTakenReply(result);
    case 'ambiguous_key':
      throw new Error(
        `More than one memory has that key. Pass memory_id to choose which one to update:\n${keyMatchLines(result.matches)}`
      );
    case 'not_found':
      // Also the answer when the memory belongs to someone else — update
      // never reaches outside its own owner.
      return `No matching memory: ${
        memoryId ? `id '${memoryId}'` : `key '${key}'`
      } did not resolve to one of your memories. Nothing was changed — update only changes memories you already have; use memory op "create" to make one.`;
    case 'find_absent':
      throw new Error(
        `replace failed: '${edit?.mode === 'replace' ? edit.find : ''}' does not appear in that memory's content. Nothing was changed — read the memory first (memory op "search") and match its text exactly.`
      );
    case 'would_blank':
      throw new Error(
        'That edit would leave the memory empty. Nothing was changed — use memory op "delete" to delete a memory outright.'
      );
  }
};

export default tool;
