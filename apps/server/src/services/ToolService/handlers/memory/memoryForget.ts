import { resolveMemoryOwner } from '@server/services/ToolService/ToolValidation';
import type { ToolHandler } from '@server/services/ToolService/types';
import { memoryService } from '@server/services/MemoryService';
import { asTrimmedString } from '@snaglet/shared/utils';
import { keyMatchLines, memoryProjectLabel } from './memoryProject';

const tool: ToolHandler = async (input, _settings, context) => {
  const memoryId = asTrimmedString(input.memory_id);
  const key = asTrimmedString(input.key);
  const query = asTrimmedString(input.query);
  if ([memoryId, key, query].filter(Boolean).length !== 1) {
    throw new Error('memory delete requires exactly one of memory_id, key or query.');
  }

  const owner = await resolveMemoryOwner(context, 'memory (delete)');

  if (key) {
    const result = await memoryService.forgetByKey({ ...owner, key });
    switch (result.status) {
      case 'deleted': {
        const { id, key: deletedKey, projectId, projectRemoved, projectName } = result.memory;
        return `Deleted '${deletedKey}', ${memoryProjectLabel(projectId, projectRemoved, projectName)} (id: ${id}).`;
      }
      case 'ambiguous_key':
        throw new Error(
          `More than one memory has that key. Nothing was deleted. Pass memory_id to choose which one to delete:\n${keyMatchLines(result.matches)}`
        );
      case 'not_found':
        throw new Error(`No memory of yours has the key '${key}'. Nothing was deleted.`);
    }
  }

  const result = await memoryService.forget({ ...owner, memoryId, query });
  return `Forgot ${result.count} memory(ies).`;
};

export default tool;
