import { MAX_WEB_SEARCH_ACTIONS } from '@snaglet/shared/constants/webSearch';
import type {
  WebCitation,
  WebSearchAction,
  WebSearchData,
  WebSearchMode,
} from '@snaglet/shared/types/webSearch';
import { isRecord } from '@snaglet/shared/utils';
import { safeWebUrl, webSearchModes } from '@snaglet/shared/utils/webSearch';
import { responseContentHash } from '../responsesReplay';
import { MAX_ACTION_SOURCES, MAX_REPLY_CITATIONS, webSearchLabel } from '../webSearchActions';
import type {
  AssistantTurnBlock,
  ProviderChatOptions,
  ProviderMessage,
  ResponsesOutputItem,
  ResponsesTurnState,
} from '../types';
import type { AnthropicApiMessage } from './anthropicMessagePrep';

/** One content block exactly as the Messages API streamed it. */
export type AnthropicNativeBlock = ResponsesOutputItem;

const SEARCH_TOOL_NAME = 'web_search';

/**
 * The hosted search tool, or nothing when this request may not search.
 * The definition never varies, so the cached tools prefix stays valid: the
 * basic version calls the search directly (no code execution container), and
 * the API counts `max_uses` across every request of one turn.
 */
export function anthropicWebSearchTool(
  mode: WebSearchMode | undefined,
  model: string,
  localToolIds: readonly string[]
): Record<string, unknown> | undefined {
  if (mode !== 'live') return;
  if (!webSearchModes('anthropic', model).includes('live')) return;
  if (localToolIds.includes(SEARCH_TOOL_NAME)) return;
  return { type: 'web_search_20250305', name: SEARCH_TOOL_NAME, max_uses: MAX_WEB_SEARCH_ACTIONS };
}

const isThinking = (block: { type: string }): boolean =>
  block.type === 'thinking' || block.type === 'redacted_thinking';

/** A hosted tool's result block; a client `tool_result` is not one. */
const isServerResult = (block: { type: string }): boolean =>
  block.type !== 'tool_result' && block.type.endsWith('_tool_result');

function blockId(block: AnthropicNativeBlock, key: 'id' | 'tool_use_id'): string {
  return typeof block[key] === 'string' ? (block[key] as string) : '';
}

/** True when the blocks carry state that only the native form can replay. */
export function hasHostedSearchBlocks(blocks: readonly AnthropicNativeBlock[]): boolean {
  return blocks.some((block) => block.type === 'server_tool_use' || isServerResult(block));
}

function replayHash(content: ProviderMessage['content']): string {
  // The run may drop thinking from the stored turn without changing what it said.
  return responseContentHash(
    Array.isArray(content)
      ? (content.filter((block) => !isThinking(block)) as ProviderMessage['content'])
      : content
  );
}

/** Bind a turn's native blocks to the provider-neutral content stored beside them. */
export function anthropicTurnState(
  source: Pick<ResponsesTurnState, 'model' | 'credentialId'>,
  content: AssistantTurnBlock[],
  items: AnthropicNativeBlock[]
): ResponsesTurnState {
  return {
    provider: 'anthropic',
    ...source,
    contentHash: replayHash(content),
    reasoningTokens: 0,
    items,
  };
}

/**
 * Swap each assistant turn's content for the native blocks it arrived as, when
 * they came from this model and credential and the stored turn is unedited.
 * Anything else replays as the plain text and tool calls already stored.
 */
export function withNativeAnthropicTurns(
  messages: ProviderMessage[],
  source: Pick<ResponsesTurnState, 'model' | 'credentialId'>
): ProviderMessage[] {
  return messages.map((message) => {
    if (message.role !== 'assistant' || !message.responses) return message;
    const state = message.responses;
    if (
      state.provider !== 'anthropic' ||
      state.model !== source.model ||
      state.credentialId !== source.credentialId ||
      state.contentHash !== replayHash(message.content)
    ) {
      return message;
    }
    const keepThinking = Array.isArray(message.content) && message.content.some(isThinking);
    const items = keepThinking ? state.items : state.items.filter((block) => !isThinking(block));
    return { role: 'assistant', content: items as unknown as AssistantTurnBlock[] };
  });
}

/**
 * Remove hosted tool blocks the API would reject. A `server_tool_use` may wait
 * for its result only while the next message holds nothing but tool results:
 * that is a search requested beside local tool calls, which the API runs on
 * the following request. Results whose request is gone go too, with the
 * citations that point into them.
 */
export function dropUnpairedServerBlocks(messages: AnthropicApiMessage[]): AnthropicApiMessage[] {
  const blocksOf = (index: number): AnthropicNativeBlock[] | undefined => {
    const message = messages[index];
    return message?.role === 'assistant' && Array.isArray(message.content)
      ? (message.content as unknown as AnthropicNativeBlock[])
      : undefined;
  };
  const onlyToolResults = (index: number): boolean => {
    const message = messages[index];
    return (
      message?.role === 'user' &&
      Array.isArray(message.content) &&
      message.content.length > 0 &&
      message.content.every((block) => block.type === 'tool_result')
    );
  };

  const kept = new Set<string>();
  const out = messages.map((message, index) => {
    const blocks = blocksOf(index);
    if (!blocks || !hasHostedSearchBlocks(blocks)) return message;
    const answered = new Set(blocks.filter(isServerResult).map((b) => blockId(b, 'tool_use_id')));
    const later = blocksOf(index + 2);
    const deferred = (id: string): boolean =>
      onlyToolResults(index + 1) &&
      (index + 2 >= messages.length ||
        Boolean(later?.some((b) => isServerResult(b) && blockId(b, 'tool_use_id') === id)));
    const requested = new Set(blocksOf(index - 2)?.map((b) => blockId(b, 'id')));
    let droppedResult = false;
    let content = blocks.filter((block) => {
      if (block.type === 'server_tool_use') {
        const id = blockId(block, 'id');
        if (!answered.has(id) && !deferred(id)) return false;
        kept.add(id);
        return true;
      }
      if (!isServerResult(block)) return true;
      const id = blockId(block, 'tool_use_id');
      const paired =
        kept.has(id) && (blocks.some((b) => blockId(b, 'id') === id) || requested.has(id));
      if (!paired) droppedResult = true;
      return paired;
    });
    if (content.length === blocks.length) return message;
    if (droppedResult) {
      content = content.map((block) => {
        if (block.type !== 'text' || !('citations' in block)) return block;
        const { citations: _dropped, ...rest } = block;
        return rest as AnthropicNativeBlock;
      });
    }
    return { ...message, content: content as unknown as AnthropicApiMessage['content'] };
  });
  return out.filter((message) => !Array.isArray(message.content) || message.content.length > 0);
}

/** Searches the latest assistant turn still has open, with their queries. */
export function pendingServerSearches(messages: AnthropicApiMessage[]): Map<string, string> {
  const pending = new Map<string, string>();
  const turn = messages.filter((message) => message.role === 'assistant').at(-1);
  if (!turn || !Array.isArray(turn.content)) return pending;
  const blocks = turn.content as unknown as AnthropicNativeBlock[];
  for (const block of blocks) {
    if (block.type === 'server_tool_use' && block.name === SEARCH_TOOL_NAME) {
      pending.set(blockId(block, 'id'), queryOf(block));
    } else if (isServerResult(block)) {
      pending.delete(blockId(block, 'tool_use_id'));
    }
  }
  return pending;
}

function queryOf(block: AnthropicNativeBlock): string {
  return (isRecord(block.input) && webSearchLabel(block.input.query)) || '';
}

/** Collects one agent turn's hosted searches and citations from the stream. */
export class AnthropicWebSearch {
  private readonly actions = new Map<string, WebSearchAction>();
  private readonly citations: WebCitation[] = [];
  /** Searches past the limit. The API refuses them itself when it counts the same turn. */
  private readonly overLimit = new Set<string>();

  constructor(
    private readonly budget: number,
    private readonly notify: ProviderChatOptions['onWebSearch']
  ) {}

  /** A search the previous request deferred; it runs at the start of this one. */
  resume(id: string, query: string): void {
    this.start(id);
    this.setQuery(id, query);
  }

  /** A `server_tool_use` block opened. */
  begin(block: AnthropicNativeBlock): void {
    if (block.type !== 'server_tool_use' || block.name !== SEARCH_TOOL_NAME) return;
    this.start(blockId(block, 'id'));
  }

  /** The block closed with its full input: show the query. */
  requested(block: AnthropicNativeBlock): void {
    if (block.type !== 'server_tool_use' || block.name !== SEARCH_TOOL_NAME) return;
    this.setQuery(blockId(block, 'id'), queryOf(block));
  }

  /** A `web_search_tool_result` block arrived whole. */
  result(block: AnthropicNativeBlock): void {
    if (block.type !== 'web_search_tool_result') return;
    const id = blockId(block, 'tool_use_id');
    if (!this.actions.has(id)) this.start(id);
    const action = this.actions.get(id);
    if (!action) return;
    // A failed search is an error object in place of the result list, and is not billed.
    if (!Array.isArray(block.content)) {
      this.settle({ ...action, status: 'failed' });
      return;
    }
    if (this.overLimit.has(id)) {
      this.settle({ ...action, status: 'failed' });
      throw new Error(`Web search exceeded the remaining limit of ${this.budget} actions.`);
    }
    const sources = new Set<string>();
    for (const item of block.content) {
      const url = isRecord(item) && safeWebUrl(item.url);
      if (url) sources.add(url);
      if (sources.size >= MAX_ACTION_SOURCES) break;
    }
    this.settle({
      ...action,
      status: 'completed',
      ...(sources.size ? { sources: [...sources] } : {}),
    });
  }

  /** A text block closed. `start` and `end` are its UTF-16 span in the reply. */
  cite(citations: unknown, start: number, end: number): void {
    if (!Array.isArray(citations) || end <= start) return;
    const seen = new Set<string>();
    for (const item of citations) {
      if (this.citations.length >= MAX_REPLY_CITATIONS) return;
      if (!isRecord(item) || item.type !== 'web_search_result_location') continue;
      const url = safeWebUrl(item.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      this.citations.push({ url, title: webSearchLabel(item.title) ?? url, start, end });
    }
  }

  /** True once any search of this request has started; a re-send could repeat it. */
  get started(): boolean {
    return this.actions.size > 0;
  }

  /**
   * Close the request. Searches still open have failed, unless the model also
   * called local tools: those run on the next request and are reported there.
   */
  finish(deferOpen: boolean): WebSearchData | undefined {
    const actions: WebSearchAction[] = [];
    for (const action of this.actions.values()) {
      if (action.status !== 'in_progress') actions.push(action);
      else if (!deferOpen) actions.push(this.settle({ ...action, status: 'failed' }));
    }
    return actions.length || this.citations.length
      ? { actions, citations: [...this.citations] }
      : undefined;
  }

  /** The request died: nothing still open will complete. */
  abandon(): void {
    this.finish(false);
  }

  private start(id: string): void {
    if (!id || !/^[a-zA-Z0-9_-]{1,256}$/.test(id) || this.actions.has(id)) return;
    if (this.actions.size >= this.budget) this.overLimit.add(id);
    this.actions.set(id, { id, type: 'search', status: 'in_progress' });
  }

  private setQuery(id: string, query: string): void {
    const action = this.actions.get(id);
    if (!action || action.status !== 'in_progress') return;
    const next = { ...action, ...(query ? { queries: [query] } : {}) };
    this.actions.set(id, next);
    this.notify?.(next);
  }

  private settle(action: WebSearchAction): WebSearchAction {
    this.actions.set(action.id, action);
    this.notify?.(action);
    return action;
  }
}
