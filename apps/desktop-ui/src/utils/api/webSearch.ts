import type { WebCitation, WebSearchAction, WebSearchData } from '@snaglet/shared/types/webSearch';
import { isRecord } from '@snaglet/shared/utils';
import { safeWebUrl } from '@snaglet/shared/utils/webSearch';

// A provider can tag the links in a reply for attribution, so one page has two spellings.
export function sourceKey(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('utm_source', 'openai');
  return parsed.href;
}

export function readWebSearchAction(value: unknown): WebSearchAction | undefined {
  if (!isRecord(value)) return;
  const { id, type, status, queries, url, pattern, sources } = value;
  if (
    typeof id !== 'string' ||
    !id ||
    (type !== 'search' && type !== 'open_page' && type !== 'find_in_page') ||
    (status !== 'in_progress' && status !== 'completed' && status !== 'failed')
  )
    return;
  return {
    id,
    type,
    status,
    queries: Array.isArray(queries)
      ? queries.filter((q): q is string => typeof q === 'string' && q !== '')
      : undefined,
    url: safeWebUrl(url),
    pattern: typeof pattern === 'string' ? pattern : undefined,
    sources: Array.isArray(sources)
      ? sources.map(safeWebUrl).filter((s) => s !== undefined)
      : undefined,
  };
}

export function readWebSearchData(value: unknown, content: string): WebSearchData | undefined {
  if (!isRecord(value)) return;
  const actions = new Map<string, WebSearchAction>();
  for (const item of Array.isArray(value.actions) ? value.actions : []) {
    const action = readWebSearchAction(item);
    if (action) actions.set(action.id, action);
  }
  const citations = new Map<string, WebCitation>();
  for (const item of Array.isArray(value.citations) ? value.citations : []) {
    if (!isRecord(item)) continue;
    const url = safeWebUrl(item.url);
    if (!url) continue;
    const { start, end, title } = item;
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > content.length
    )
      continue;
    citations.set(`${end}:${sourceKey(url)}`, {
      start,
      end,
      url,
      title: typeof title === 'string' ? title : '',
    });
  }
  const searchSuggestions =
    typeof value.searchSuggestions === 'string' && value.searchSuggestions.trim()
      ? value.searchSuggestions
      : undefined;
  if (!actions.size && !citations.size && !searchSuggestions) return;
  return {
    actions: [...actions.values()],
    citations: [...citations.values()].sort((a, b) => a.end - b.end),
    ...(searchSuggestions ? { searchSuggestions } : {}),
  };
}

/**
 * Grounding with Google Search links every source through a Google redirect,
 * so its hostname is the same for all of them. Google's title for the source
 * is the site's own name; show that instead.
 */
const GOOGLE_GROUNDING_REDIRECT = 'vertexaisearch.cloud.google.com';

/** What the sources list shows for a link: the link, or its place in the list when it is an opaque redirect. */
export function sourceLabel(url: string, position: number): string {
  return new URL(url).hostname === GOOGLE_GROUNDING_REDIRECT
    ? `Source ${position} (via Google)`
    : url;
}

/** The short name a citation chip shows: the site the link leads to. */
export function citationLabel(citation: Pick<WebCitation, 'url' | 'title'>): string {
  const host = new URL(citation.url).hostname;
  const title = citation.title.trim();
  return host === GOOGLE_GROUNDING_REDIRECT && title ? title : host;
}
