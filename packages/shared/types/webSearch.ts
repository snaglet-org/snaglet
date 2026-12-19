export const MAX_WEB_SEARCH_ACTIONS = 8;
export const WEB_SEARCH_PERMISSION = { id: 'web_search', name: 'Search Web' } as const;

export type WebSearchMode = 'off' | 'cached' | 'live';

export const DEFAULT_WEB_SEARCH_MODE: WebSearchMode = 'live';

export function isWebSearchMode(value: unknown): value is WebSearchMode {
  return value === 'off' || value === 'cached' || value === 'live';
}

export function supportsWebSearchModel(provider: string, modelId?: string | null): boolean {
  return (
    (provider === 'codex' || provider === 'openai') &&
    (modelId === 'gpt-6-astra' || modelId === 'gpt-6.1-sol')
  );
}

export interface WebSearchAction {
  id: string;
  type: 'search' | 'open_page' | 'find_in_page';
  status: 'in_progress' | 'completed' | 'failed';
  queries?: string[];
  url?: string;
  pattern?: string;
  sources?: string[];
}

export interface WebCitation {
  url: string;
  title: string;
  /** UTF-16 offsets into the displayed message, with an exclusive end. */
  start: number;
  end: number;
}

export interface WebSearchData {
  actions: WebSearchAction[];
  citations: WebCitation[];
}

export function safeWebUrl(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !/^https?:\/\//i.test(value) ||
    /[\p{Cc}\s<>\\]/u.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
  } catch {
    return undefined;
  }
}

/** Checkbox toggles preserve the text that the original citation offsets identify. */
export function isCheckboxOnlyEdit(previous: string, next: string): boolean {
  return (
    previous.length === next.length &&
    previous !== next &&
    previous.replace(/\[[ xX]\]/g, '[ ]') === next.replace(/\[[ xX]\]/g, '[ ]')
  );
}
