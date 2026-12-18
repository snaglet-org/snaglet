import {
  safeWebUrl,
  type WebCitation,
  type WebSearchAction,
  type WebSearchData,
} from '@snaglet/shared/types/webSearch';

// The provider can add attribution parameters only to links in the reply.
export function sourceKey(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('utm_source', 'openai');
  return parsed.href;
}

export function readWebSearchAction(value: unknown): WebSearchAction | undefined {
  if (!value || typeof value !== 'object') return;
  const { id, type, status, queries, url, pattern, sources } = value as Partial<WebSearchAction>;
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
    queries: Array.isArray(queries) ? queries.filter((q) => typeof q === 'string' && q) : undefined,
    url: safeWebUrl(url),
    pattern: typeof pattern === 'string' ? pattern : undefined,
    sources: Array.isArray(sources)
      ? sources.map(safeWebUrl).filter((s) => s !== undefined)
      : undefined,
  };
}

export function readWebSearchData(value: unknown, content: string): WebSearchData | undefined {
  if (!value || typeof value !== 'object') return;
  const data = value as Partial<WebSearchData>;
  const actions = new Map<string, WebSearchAction>();
  for (const item of Array.isArray(data.actions) ? data.actions : []) {
    const action = readWebSearchAction(item);
    if (action) actions.set(action.id, action);
  }
  const citations = new Map<string, WebCitation>();
  for (const item of Array.isArray(data.citations) ? data.citations : []) {
    const url = safeWebUrl(item?.url);
    if (!url) continue;
    const { start, end, title } = item;
    if (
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
  if (!actions.size && !citations.size) return;
  return {
    actions: [...actions.values()],
    citations: [...citations.values()].sort((a, b) => a.end - b.end),
  };
}
