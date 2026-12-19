import type { WebSearchMode } from '../types/webSearch';

export const MAX_WEB_SEARCH_ACTIONS = 8;
export const WEB_SEARCH_PERMISSION = { id: 'web_search', name: 'Search Web' } as const;
export const DEFAULT_WEB_SEARCH_MODE: WebSearchMode = 'live';

export interface ProviderWebSearch {
  /** The levels the provider can run. A provider without a search index offers only `live`. */
  modes: readonly Exclude<WebSearchMode, 'off'>[];
  supportsModel: (modelId: string) => boolean;
  /** The provider reports each search before running it, so a failed call that reported none ran none. */
  announcesSearches?: boolean;
}

const RESPONSES_SEARCH: ProviderWebSearch = {
  modes: ['cached', 'live'],
  supportsModel: (modelId) => modelId === 'gpt-6-astra' || modelId === 'gpt-6.1-sol',
};

/** Claude 4.5 and later, in any family. A dated or `[1m]` id counts as its model. */
const CLAUDE_VERSION = /^claude-(?:fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?!\d)/;

const ANTHROPIC_SEARCH: ProviderWebSearch = {
  modes: ['live'],
  announcesSearches: true,
  supportsModel: (modelId) => {
    const match = CLAUDE_VERSION.exec(modelId);
    if (!match) return false;
    const major = Number(match[1]);
    return major > 4 || (major === 4 && Number(match[2] ?? 0) >= 5);
  },
};

/** Providers whose own hosted search Snaglet can use. The settings picker and the server both read this. */
export const WEB_SEARCH_PROVIDERS: Readonly<Record<string, ProviderWebSearch>> = {
  anthropic: ANTHROPIC_SEARCH,
  codex: RESPONSES_SEARCH,
  openai: RESPONSES_SEARCH,
};
