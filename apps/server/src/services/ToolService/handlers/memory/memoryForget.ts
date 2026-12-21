import { resolveMemoryOwner } from '@server/services/ToolService/ToolValidation';
import type { ToolHandler } from '@server/services/ToolService/types';
import { memoryService } from '@server/services/MemoryService';
import { asTrimmedString } from '@snaglet/shared/utils';

const tool: ToolHandler = async (input, _settings, context) => {
  const memoryId = asTrimmedString(input.memory_id);
  const key = asTrimmedString(input.key);
  const query = asTrimmedString(input.query);

  const selectorCount = [memoryId, key, query].filter(Boolean).length;
  if (selectorCount === 0) {
    throw new Error('memory delete requires one of memory_id, key, or query.');
  }
  if (selectorCount > 1) {
    throw new Error(
      'memory delete targets one selector: pass memory_id, key, or query, not multiple.'
    );
  }

  const owner = await resolveMemoryOwner(context, 'memory (delete)');

  const result = await memoryService.forget({
    ...owner,
    memoryId,
    key,
    query,
  });

  if (key) {
    if (result.count === 0 || !result.deleted) {
      throw new Error(`No matching memory: key '${key}' did not resolve to one of your memories.`);
    }
    return `Deleted '${result.deleted.key ?? key}' (id: ${result.deleted.id}).`;
  }

  return `Forgot ${result.count} memory(ies).`;
};

export default tool;
