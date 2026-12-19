import type { WebCitation, WebSearchAction, WebSearchData } from '@snaglet/shared/types/webSearch';
import { safeWebUrl, supportsWebSearchModel } from '@snaglet/shared/utils/webSearch';
import { asStringArray, asTrimmedString, isRecord } from '@snaglet/shared/utils';
import type { ProviderChatOptions, ResponsesOutputItem } from '../../types';
import {
  MAX_ACTION_QUERIES,
  MAX_ACTION_SOURCES,
  MAX_REPLY_CITATIONS,
  WebSearchActionLog,
  webSearchLabel,
} from '../../webSearchActions';

export function supportsResponsesWebSearch(
  model: string,
  provider: string,
  providerLabel: string,
  url: string
): boolean {
  if (!supportsWebSearchModel(provider, model)) return false;
  // Codex API keys use the same public Responses endpoint as OpenAI agents.
  if (providerLabel === 'openai') return url === 'https://api.openai.com/v1/responses';
  return (
    provider === 'codex' &&
    providerLabel === 'codex' &&
    url === 'https://chatgpt.com/backend-api/codex/responses'
  );
}

function details(value: unknown): Partial<WebSearchAction> {
  if (!isRecord(value)) return {};
  const type = value.type;
  const url = safeWebUrl(value.url);
  const pattern = webSearchLabel(value.pattern);
  const queries = asStringArray(value.queries)
    .slice(0, MAX_ACTION_QUERIES)
    .map(webSearchLabel)
    .filter((q): q is string => Boolean(q));
  const single = webSearchLabel(value.query);
  if (!queries.length && single) queries.push(single);
  const sources = new Set<string>();
  if (Array.isArray(value.sources)) {
    for (const source of value.sources) {
      const link = isRecord(source) && safeWebUrl(source.url);
      if (link) sources.add(link);
      if (sources.size >= MAX_ACTION_SOURCES) break;
    }
  }
  return {
    ...(type === 'open_page' || type === 'find_in_page' || type === 'search' ? { type } : {}),
    ...(url ? { url } : {}),
    ...(pattern ? { pattern } : {}),
    ...(queries.length ? { queries } : {}),
    ...(sources.size ? { sources: [...sources] } : {}),
  };
}

function readCitations(items: ResponsesOutputItem[], reply: string): WebCitation[] {
  const citations: WebCitation[] = [];
  let cursor = 0;
  for (const item of items) {
    if (item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!isRecord(part) || part.type !== 'output_text' || typeof part.text !== 'string') continue;
      const offset = reply.indexOf(part.text, cursor);
      if (offset < 0) continue;
      cursor = offset + part.text.length;
      if (!Array.isArray(part.annotations) || !part.annotations.length) continue;
      // Provider indices count Unicode characters within one output part.
      const offsets = [0];
      let length = 0;
      for (const char of part.text) {
        length += char.length;
        offsets.push(length);
      }
      for (const note of part.annotations) {
        if (!isRecord(note) || note.type !== 'url_citation') continue;
        const url = safeWebUrl(note.url);
        const { start_index: start, end_index: end } = note;
        if (
          !url ||
          typeof start !== 'number' ||
          typeof end !== 'number' ||
          !Number.isInteger(start) ||
          !Number.isInteger(end) ||
          start < 0 ||
          end <= start ||
          end >= offsets.length
        )
          continue;
        citations.push({
          url,
          title: webSearchLabel(note.title) ?? url,
          start: offset + offsets[start],
          end: offset + offsets[end],
        });
        if (citations.length >= MAX_REPLY_CITATIONS) return citations;
      }
    }
  }
  return citations;
}

export class ResponsesWebSearch {
  private readonly actions: WebSearchActionLog;

  constructor(
    private readonly enabled: boolean,
    notify: ProviderChatOptions['onWebSearch']
  ) {
    this.actions = new WebSearchActionLog(notify);
  }

  observe(event: Record<string, unknown>): void {
    const type = event.type;
    if (
      (type === 'response.completed' ||
        type === 'response.done' ||
        type === 'response.incomplete' ||
        type === 'response.failed') &&
      isRecord(event.response) &&
      Array.isArray(event.response.output)
    ) {
      for (const item of event.response.output) this.capture(item, 'terminal');
    } else if (type === 'response.output_item.added' || type === 'response.output_item.done') {
      this.capture(event.item, type === 'response.output_item.done' ? 'done' : 'progress');
    } else if (
      type === 'response.web_search_call.in_progress' ||
      type === 'response.web_search_call.searching' ||
      type === 'response.web_search_call.completed'
    ) {
      this.capture(
        { type: 'web_search_call', id: event.item_id },
        type === 'response.web_search_call.completed' ? 'done' : 'progress'
      );
    }
  }

  private capture(item: unknown, phase: 'progress' | 'done' | 'terminal'): void {
    if (!isRecord(item) || item.type !== 'web_search_call') return;
    const id = asTrimmedString(item.id);
    if (!id || !/^[a-zA-Z0-9_-]{1,256}$/.test(id)) return;
    const previous = this.actions.get(id);
    if (!this.enabled) throw new Error('The provider attempted a disabled web search.');
    // Codex can exceed the budget in one request, so finish reading the answer.
    const status =
      item.status === 'failed' || previous?.status === 'failed'
        ? 'failed'
        : item.status === 'completed' || (phase !== 'progress' && !item.status)
          ? 'completed'
          : (previous?.status ?? 'in_progress');
    const action: WebSearchAction = {
      id,
      type: 'search',
      ...previous,
      ...details(item.action),
      status,
    };
    const hasNewDetail =
      (action.queries && !previous?.queries) ||
      (action.url && !previous?.url) ||
      (action.pattern && !previous?.pattern);
    this.actions.set(
      action,
      phase !== 'terminal' && status !== 'failed' && (!previous || Boolean(hasNewDetail))
    );
  }

  finish(items: ResponsesOutputItem[], reply: string): WebSearchData | undefined {
    // The final output item can carry sources missing from earlier progress events.
    const actions = this.actions.finish();
    const citations = readCitations(items, reply);
    return actions.length || citations.length ? { actions, citations } : undefined;
  }
}
