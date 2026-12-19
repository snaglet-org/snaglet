import type { WebSearchMode } from '../types/webSearch';

export const MAX_WEB_SEARCH_ACTIONS = 8;
export const WEB_SEARCH_PERMISSION = { id: 'web_search', name: 'Search Web' } as const;
export const DEFAULT_WEB_SEARCH_MODE: WebSearchMode = 'live';

export interface ProviderWebSearch {
  /** The levels the provider can run. A provider without a search index offers only `live`. */
  modes: readonly Exclude<WebSearchMode, 'off'>[];
  models: readonly string[];
}

const RESPONSES_SEARCH: ProviderWebSearch = {
  modes: ['cached', 'live'],
  models: ['gpt-6-astra', 'gpt-6.1-sol'],
};

/** Providers whose own hosted search Snaglet can use. The settings picker and the server both read this. */
export const WEB_SEARCH_PROVIDERS: Readonly<Record<string, ProviderWebSearch>> = {
  codex: RESPONSES_SEARCH,
  openai: RESPONSES_SEARCH,
};
