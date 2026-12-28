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

/**
 * Gemini 3 and later, and the Gemini 4 models Google names without a number.
 * Only these combine Google Search with function calling, which every agent
 * request needs. Image, speech and transcription models are chat-less.
 */
const GEMINI_VERSION = /^gemini-(\d+)(?:\.\d+)?-/;
const GEMINI_NAMED = /^gemini-(?:4-)?(?:carbon|neon|helium|hydrogen)(?:-|$)/;
const GEMINI_NOT_CHAT = /(?:image|tts|transcribe|banana|embedding)/;

const GEMINI_SEARCH: ProviderWebSearch = {
  modes: ['live'],
  announcesSearches: true,
  supportsModel: (modelId) => {
    if (GEMINI_NOT_CHAT.test(modelId)) return false;
    if (GEMINI_NAMED.test(modelId)) return true;
    const match = GEMINI_VERSION.exec(modelId);
    return match !== null && Number(match[1]) >= 3;
  },
};

/** Providers whose own hosted search Snaglet can use. The settings picker and the server both read this. */
export const WEB_SEARCH_PROVIDERS: Readonly<Record<string, ProviderWebSearch>> = {
  anthropic: ANTHROPIC_SEARCH,
  codex: RESPONSES_SEARCH,
  google: GEMINI_SEARCH,
  openai: RESPONSES_SEARCH,
};
