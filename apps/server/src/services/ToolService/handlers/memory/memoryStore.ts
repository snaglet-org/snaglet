import type { OwnerRef } from '@snaglet/db/ownerRef';
import { resolveMemoryOwner } from '@server/services/ToolService/ToolValidation';
import type { ToolHandler } from '@server/services/ToolService/types';
import { memoryService, type StoreMemoryResult } from '@server/services/MemoryService';
import {
  MEMORY_KEY_GUIDANCE,
  formatMemoryBranches,
  memoryBranches,
  normalizeMemoryKey,
} from '@server/services/memoryKey';
import { asTrimmedString, normalizeWhitespace } from '@snaglet/shared/utils';
import { keyConflictPlace, memoryProjectLabel, readMemoryProjectId } from './memoryProject';

const AUTO_KEY_MAX_WORDS = 8;
const AUTO_KEY_MAX_LENGTH = 64;
const NEIGHBOR_LIMIT = 8;

function deriveMemoryKey(content: string): string {
  const normalized = normalizeWhitespace(content);
  const slug = normalized
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const limited = slug
    .split('-')
    .filter(Boolean)
    .slice(0, AUTO_KEY_MAX_WORDS)
    .join('-')
    .slice(0, AUTO_KEY_MAX_LENGTH)
    .replace(/-+$/g, '');

  if (limited) return limited;

  const fallbackSuffix = Buffer.from(normalized).toString('hex').slice(0, 12) || 'note';
  return `memory-${fallbackSuffix}`;
}

/**
 * The branches beside a just-saved key, so a fact filed under `user.prefs`
 * shows that `user.preferences` already exists.
 */
async function neighborNote(owner: OwnerRef, key: string): Promise<string> {
  try {
    const parent = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : '';
    const keys = (await memoryService.listKeyed(owner)).map((memory) => memory.key);
    const neighbors = memoryBranches(keys, parent).filter((branch) => branch.path !== key);
    if (neighbors.length === 0) return '';
    const where = parent ? `Also under '${parent}'` : 'Also at the top level';
    return ` ${where}: ${formatMemoryBranches(neighbors, NEIGHBOR_LIMIT)}.`;
  } catch {
    return '';
  }
}

function keyConflictReply({
  existing,
}: Extract<StoreMemoryResult, { status: 'key_conflict' }>): string {
  return (
    `Not saved: a memory with the key '${existing.key}' already exists ${keyConflictPlace(existing)} (id ${existing.id}):\n\n${existing.content}\n\n` +
    `To add to it, use memory op "update" with mode "append". To replace its text, use mode "overwrite". ` +
    `To change part of it, use mode "replace". To save yours as a separate memory here, use op "create" again with force: true. ` +
    `Or save it under a different key.`
  );
}

/** Nothing was saved: show the near match and how to act on it. */
function similarMemoryReply(existing: { id: string; key: string | null; content: string }): string {
  const name = existing.key ? `'${existing.key}', id ${existing.id}` : `id ${existing.id}`;
  return (
    `Not saved: a similar memory already exists (${name}):\n\n${existing.content}\n\n` +
    `To add to it, use memory op "update" with mode "append"; to replace its text, mode "overwrite"; ` +
    `to save yours separately, use op "create" again with force: true.`
  );
}

const tool: ToolHandler = async (input, _settings, context) => {
  const content = typeof input.content === 'string' ? input.content : String(input.content ?? '');
  if (!content.trim()) throw new Error('content is required');
  const owner = await resolveMemoryOwner(context, 'memory (create)');

  const givenKey = asTrimmedString(input.key);
  const key = givenKey ? normalizeMemoryKey(givenKey) : deriveMemoryKey(content);
  if (!key) {
    throw new Error(`key '${givenKey}' is not usable. A key is ${MEMORY_KEY_GUIDANCE}.`);
  }

  const projectId = readMemoryProjectId(input);
  // A string "true" would otherwise be ignored and the save refused again
  // with no reason given.
  if (input.force !== undefined && typeof input.force !== 'boolean') {
    throw new Error('force must be true or false.');
  }
  const result = await memoryService.store({
    ...owner,
    threadId: context?.threadId,
    key,
    content,
    ...(projectId !== undefined ? { projectId } : {}),
    ...(input.force === true ? { force: true } : {}),
  });

  if (result.status === 'key_conflict') return keyConflictReply(result);
  if (result.status === 'similar') return similarMemoryReply(result.existing);

  const where = memoryProjectLabel(result.projectId, result.projectRemoved, result.projectName);
  // `(id: …)` stays exactly so: recall matches a saved memory by it (memoryRecallInContext).
  return `Memory stored: '${key}' (id: ${result.id}), ${where}.${await neighborNote(owner, key)}`;
};

export default tool;
