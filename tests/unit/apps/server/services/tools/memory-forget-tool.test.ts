import memoryForget from '@server/services/ToolService/handlers/memory/memoryForget';
import { memoryService } from '@server/services/MemoryService';

jest.mock('@server/services/MemoryService.js', () => ({
  memoryService: {
    forget: jest.fn(),
  },
}));

jest.mock('@server/services/ToolService/ToolValidation.js', () => ({
  resolveMemoryOwner: jest.fn().mockResolvedValue({ agentId: 'agent-1' }),
}));

const mockedForget = memoryService.forget as jest.MockedFunction<typeof memoryService.forget>;

describe('memoryForget handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('deletes a memory by key and formats the reply', async () => {
    mockedForget.mockResolvedValueOnce({
      count: 1,
      deleted: { id: 'memory-123', key: 'user.prefs' },
    });

    const result = await memoryForget({ key: 'user.prefs' }, {}, { agentId: 'agent-1' } as never);

    expect(mockedForget).toHaveBeenCalledWith({
      agentId: 'agent-1',
      memoryId: undefined,
      key: 'user.prefs',
      query: undefined,
    });
    expect(result).toBe("Deleted 'user.prefs' (id: memory-123).");
  });

  it('refuses a key that does not exist', async () => {
    mockedForget.mockResolvedValueOnce({ count: 0 });

    await expect(
      memoryForget({ key: 'missing.key' }, {}, { agentId: 'agent-1' } as never)
    ).rejects.toThrow("No matching memory: key 'missing.key' did not resolve to one of your memories.");
  });

  it('refuses two selectors passed at once', async () => {
    await expect(
      memoryForget({ memory_id: 'memory-1', key: 'user.prefs' }, {}, { agentId: 'agent-1' } as never)
    ).rejects.toThrow('memory delete targets one selector: pass memory_id, key, or query, not multiple.');
    expect(mockedForget).not.toHaveBeenCalled();
  });

  it('leaves another owner memory with the same key untouched (returns not found)', async () => {
    mockedForget.mockResolvedValueOnce({ count: 0 });

    await expect(
      memoryForget({ key: 'shared.key' }, {}, { agentId: 'agent-2' } as never)
    ).rejects.toThrow("No matching memory: key 'shared.key' did not resolve to one of your memories.");
  });
});
