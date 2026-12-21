export type WebSearchMode = 'off' | 'cached' | 'live';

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
  /**
   * Google's Search Suggestions for a Gemini reply grounded with Google
   * Search: HTML that Google's terms require shown with the reply, unmodified.
   */
  searchSuggestions?: string;
}
