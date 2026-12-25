// Unit tests for the get_provider_models tool.
const mockListActive = jest.fn();

jest.mock('@snaglet/db/tables/models', () => ({
  Models: { listActiveByProviderId: mockListActive },
}));

import getProviderModels from '@server/services/ToolService/handlers/agents/getProviderModels';

describe('get_provider_models tool', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires a provider_id', async () => {
    const result = (await getProviderModels({}, {}, undefined as never)) as { output: string };
    expect(result.output).toContain('`provider_id` is required');
    expect(mockListActive).not.toHaveBeenCalled();
  });

  it('lists the chat catalog; an old model_kind:"chat" still works', async () => {
    mockListActive.mockResolvedValue([]);

    await getProviderModels({ provider_id: 'anthropic' }, {}, undefined as never);
    await getProviderModels(
      { provider_id: 'anthropic', model_kind: 'chat' },
      {},
      undefined as never
    );

    expect(mockListActive).toHaveBeenCalledTimes(2);
    expect(mockListActive).toHaveBeenNthCalledWith(1, 'anthropic');
    expect(mockListActive).toHaveBeenNthCalledWith(2, 'anthropic');
  });

  it('refuses model_kind:"embedding" with a clear message and no discovery call', async () => {
    const result = (await getProviderModels(
      { provider_id: 'openai', model_kind: 'embedding' },
      {},
      undefined as never
    )) as { output: string };

    expect(result.output).toMatch(/only chat models/);
    expect(result.output).toMatch(/built-in local model/);
    expect(mockListActive).not.toHaveBeenCalled();
  });

  it('includes custom chat models and excludes non-chat rows', async () => {
    mockListActive.mockResolvedValue([
      { type: 'llm', modelId: 'custom-astra', displayName: 'Custom Astra', supportsVision: true },
      { type: 'embedding', modelId: 'not-chat' },
    ]);
    const result = (await getProviderModels({ provider_id: 'codex' }, {}, undefined as never)) as {
      output: string;
    };
    expect(mockListActive).toHaveBeenCalledWith('codex');
    expect(result.output).toContain('custom-astra — Custom Astra [vision]');
    expect(result.output).not.toContain('not-chat');
  });

  it('reports an empty configured list without falling back to discovery', async () => {
    mockListActive.mockResolvedValue([]);
    const result = (await getProviderModels({ provider_id: 'codex' }, {}, undefined as never)) as {
      output: string;
    };
    expect(result.output).toContain('No active chat models configured');
  });
});
