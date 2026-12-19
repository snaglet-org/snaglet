import {
  grantedWebSearchMode,
  supportsWebSearchModel,
  webSearchModes,
} from '@snaglet/shared/utils/webSearch';

describe('provider web search support', () => {
  it('lists the levels a supported provider and model can run', () => {
    expect(webSearchModes('codex', 'gpt-6-astra')).toEqual(['cached', 'live']);
    expect(webSearchModes('openai', 'gpt-6.1-sol')).toEqual(['cached', 'live']);
  });

  it.each([
    ['codex', 'unknown-model'],
    ['codex', null],
    ['copilot', 'gpt-6-astra'],
    ['constructor', 'gpt-6-astra'],
  ])('offers nothing for %s with %s', (provider, modelId) => {
    expect(webSearchModes(provider, modelId)).toEqual([]);
    expect(supportsWebSearchModel(provider, modelId)).toBe(false);
  });

  it('grants the requested level where the model can run it', () => {
    expect(grantedWebSearchMode('live', 'codex', 'gpt-6-astra')).toBe('live');
    expect(grantedWebSearchMode('cached', 'codex', 'gpt-6-astra')).toBe('cached');
    expect(grantedWebSearchMode('off', 'codex', 'gpt-6-astra')).toBe('off');
  });

  it('grants nothing on an unsupported model', () => {
    expect(grantedWebSearchMode('live', 'copilot', 'gpt-6-astra')).toBe('off');
    expect(grantedWebSearchMode('cached', 'codex', 'unknown-model')).toBe('off');
  });
});
