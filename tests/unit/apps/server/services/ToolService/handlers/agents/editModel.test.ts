/**
 * Unit tests for model(op: edit) handler.
 */
import editModel from '@server/services/ToolService/handlers/agents/editModel';

const mockFindProvider = jest.fn();
const mockFindByProviderAndModelId = jest.fn();
const mockUpdateModel = jest.fn();
const mockEmitModelsChanged = jest.fn();

jest.mock('@snaglet/db/tables/providers', () => ({
  Providers: {
    findProvider: (...args: unknown[]) => mockFindProvider(...args),
  },
}));

jest.mock('@snaglet/db/tables/models', () => ({
  Models: {
    findByProviderAndModelId: (...args: unknown[]) => mockFindByProviderAndModelId(...args),
    updateModel: (...args: unknown[]) => mockUpdateModel(...args),
  },
}));

jest.mock('@server/realtime/surfaces/models', () => ({
  emitModelsChanged: (...args: unknown[]) => mockEmitModelsChanged(...args),
}));

const baseRow = {
  id: 'row-1',
  providerId: 'openai',
  modelId: 'gpt-4o',
  displayName: 'GPT-4o',
  type: 'llm',
  contextWindowTokens: 128000,
  maxOutputTokens: 4096,
  isActive: true,
  metadata: { safetyMarginPct: 10 },
};

describe('editModel handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindProvider.mockResolvedValue({ id: 'openai', type: 'llm' });
    mockFindByProviderAndModelId.mockResolvedValue(baseRow);
  });

  it('refuses non-llm providers', async () => {
    mockFindProvider.mockResolvedValue({ id: 'local-onnx', type: 'runtime' });

    const res = await editModel(
      { provider_id: 'local-onnx', model_id: 'nomic-embed-text-v1.5', display_name: 'x' },
      {} as never,
      {} as never
    );

    expect(res.output).toContain('runtime provider');
    expect(mockUpdateModel).not.toHaveBeenCalled();
  });

  it('fails when model is missing or inactive', async () => {
    mockFindByProviderAndModelId.mockResolvedValue({ ...baseRow, isActive: false });

    const res = await editModel(
      { provider_id: 'openai', model_id: 'gpt-4o', display_name: 'New' },
      {} as never,
      {} as never
    );

    expect(res.output).toContain('was not found');
    expect(mockUpdateModel).not.toHaveBeenCalled();
  });

  it('fails when updateModel returns null (removed concurrently)', async () => {
    mockUpdateModel.mockResolvedValue(null);

    const res = await editModel(
      { provider_id: 'openai', model_id: 'gpt-4o', display_name: 'New' },
      {} as never,
      {} as never
    );

    expect(res.output).toContain('was not found');
    expect(mockEmitModelsChanged).not.toHaveBeenCalled();
  });

  it('metadata-only edit does not pass limits to updateModel', async () => {
    const updated = { ...baseRow, metadata: { safetyMarginPct: 10, cacheTtl: '5m' } };
    mockUpdateModel.mockResolvedValue(updated);

    const res = await editModel(
      { provider_id: 'openai', model_id: 'gpt-4o', metadata: { cacheTtl: '5m' } },
      {} as never,
      {} as never
    );

    expect(mockUpdateModel).toHaveBeenCalledWith(
      'row-1',
      { metadata: { cacheTtl: '5m' } },
      { byUser: true, activeOnly: true }
    );
    expect(res.output).toContain('Updated model');
    expect(mockEmitModelsChanged).toHaveBeenCalledWith('openai');
  });

  it('merges contextCompression metadata with existing keys', async () => {
    mockFindByProviderAndModelId.mockResolvedValue({
      ...baseRow,
      metadata: { contextCompression: { tokenBudgetRatio: 0.7, tailMessages: 4 } },
    });
    mockUpdateModel.mockResolvedValue(baseRow);

    await editModel(
      {
        provider_id: 'openai',
        model_id: 'gpt-4o',
        metadata: { contextCompression: { tailMessages: 8 } },
      },
      {} as never,
      {} as never
    );

    expect(mockUpdateModel).toHaveBeenCalledWith(
      'row-1',
      { metadata: { contextCompression: { tokenBudgetRatio: 0.7, tailMessages: 8 } } },
      { byUser: true, activeOnly: true }
    );
  });
});
