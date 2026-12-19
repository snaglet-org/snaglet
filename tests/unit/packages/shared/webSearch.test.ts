import {
  announcesWebSearches,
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
    'claude-sonnet-4-6',
    'claude-opus-4-7[1m]',
    'claude-haiku-4-5-20251001',
    'claude-fable-5-2',
  ])('offers Live only for Anthropic %s', (modelId) => {
    expect(webSearchModes('anthropic', modelId)).toEqual(['live']);
  });

  it('knows which providers report a search before running it', () => {
    expect(announcesWebSearches('anthropic')).toBe(true);
    expect(announcesWebSearches('codex')).toBe(false);
    expect(announcesWebSearches('constructor')).toBe(false);
  });

  it('never turns a Cached request into Live', () => {
    expect(grantedWebSearchMode('cached', 'anthropic', 'claude-sonnet-4-6')).toBe('off');
    expect(grantedWebSearchMode('live', 'anthropic', 'claude-sonnet-4-6')).toBe('live');
  });

  it.each([
    ['anthropic', 'claude-opus-4-1-20250805'],
    ['anthropic', 'claude-sonnet-4-20250514'],
    ['anthropic', 'claude-3-5-sonnet-20241022'],
    ['copilot', 'claude-sonnet-4-6'],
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
