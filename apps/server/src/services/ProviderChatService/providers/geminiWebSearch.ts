import type {
  WebCitation,
  WebSearchAction,
  WebSearchData,
  WebSearchMode,
} from '@snaglet/shared/types/webSearch';
import { isRecord } from '@snaglet/shared/utils';
import { safeWebUrl, webSearchModes } from '@snaglet/shared/utils/webSearch';
import { responseContentHash } from '../responsesReplay';
import {
  isWebSearchActionId,
  MAX_ACTION_QUERIES,
  MAX_ACTION_SOURCES,
  MAX_REPLY_CITATIONS,
  webSearchBudget,
  webSearchLabel,
} from '../webSearchActions';
import type {
  ProviderChatOptions,
  ProviderMessage,
  ResponsesOutputItem,
  ResponsesTurnState,
} from '../types';

/**
 * Grounding with Google Search on the Gemini API (`streamGenerateContent`).
 * https://ai.google.dev/gemini-api/docs/google-search
 *
 * With `toolConfig.includeServerSideToolInvocations`, each search streams as
 * a `toolCall` part (`toolType: GOOGLE_SEARCH_WEB`, the queries in
 * `args.queries`) and its `toolResponse` part, both carrying a thought
 * signature. The last chunk carries `groundingMetadata`: the sources
 * (`groundingChunks`), which text each cites (`groundingSupports`, in UTF-8
 * byte offsets) and Google's Search Suggestions (`searchEntryPoint`).
 */

const SEARCH_TOOL_TYPE = 'GOOGLE_SEARCH_WEB';

interface GroundingSource {
  url: string;
  title: string;
}

/** One part exactly as Gemini streamed it, kept to send back unchanged. */
export type GeminiPart = ResponsesOutputItem;

/** The search tool and its config, or nothing when this request may not search. */
export function geminiWebSearchRequest(
  mode: WebSearchMode | undefined,
  model: string,
  remaining?: number
): { tool: Record<string, unknown>; toolConfig: Record<string, unknown> } | undefined {
  if (mode !== 'live') return;
  // Google has no per-request cap, so a spent budget withholds the tool.
  if (webSearchBudget(remaining) === 0) return;
  if (!webSearchModes('google', model).includes('live')) return;
  return {
    tool: { googleSearch: {} },
    // Without it, Gemini refuses a request that mixes a built-in tool with
    // function declarations, and returns no search steps to replay.
    toolConfig: { includeServerSideToolInvocations: true },
  };
}

/** A search part (`toolCall` / `toolResponse`): Gemini ran it, not Snaglet. */
function isServerSidePart(part: unknown): boolean {
  if (!isRecord(part)) return false;
  const step = isRecord(part.toolCall) ? part.toolCall : part.toolResponse;
  return isRecord(step) && step.toolType === SEARCH_TOOL_TYPE;
}

/**
 * Byte offsets into `text` (UTF-8) as UTF-16 offsets, the unit
 * `WebCitation` uses. Google reports grounding segments in bytes: with
 * accented text, character offsets drift. An offset past the end clamps.
 */
export function utf8ToUtf16Offsets(text: string, byteOffsets: number[]): number[] {
  const wanted = [...new Set(byteOffsets)].sort((a, b) => a - b);
  const map = new Map<number, number>();
  let bytes = 0;
  let next = 0;
  for (let i = 0; i < text.length && next < wanted.length; ) {
    for (; next < wanted.length && wanted[next] <= bytes; next++) map.set(wanted[next], i);
    const code = text.codePointAt(i) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    i += code > 0xffff ? 2 : 1;
  }
  return byteOffsets.map((offset) => map.get(offset) ?? text.length);
}

/** Collects one model call's Google searches, citations and Search Suggestions. */
export class GeminiWebSearch {
  private readonly actions = new Map<string, WebSearchAction>();
  private grounding: Record<string, unknown> | undefined;
  /** The parts of the response, search steps included, in the order they streamed. */
  readonly parts: GeminiPart[] = [];

  constructor(private readonly notify: ProviderChatOptions['onWebSearch']) {}

  /** Every part of the response, in order. A search step is shown as it runs. */
  part(part: Record<string, unknown>): void {
    this.parts.push(part as GeminiPart);
    const call = isRecord(part.toolCall) ? part.toolCall : undefined;
    const response = isRecord(part.toolResponse) ? part.toolResponse : undefined;
    const step = call ?? response;
    if (!step || step.toolType !== SEARCH_TOOL_TYPE) return;
    const id = typeof step.id === 'string' ? step.id : this.unnamedId(Boolean(response));
    if (!isWebSearchActionId(id)) return;
    if (call) {
      const queries = (
        isRecord(call.args) && Array.isArray(call.args.queries) ? call.args.queries : []
      )
        .filter((query): query is string => typeof query === 'string' && query.trim() !== '')
        .slice(0, MAX_ACTION_QUERIES);
      this.settle({
        id,
        type: 'search',
        status: 'in_progress',
        ...(queries.length ? { queries } : {}),
      });
    } else {
      const known = this.actions.get(id) ?? { id, type: 'search' as const };
      this.settle({ ...known, status: 'completed' });
    }
  }

  /** The candidate's `groundingMetadata`; the last one streamed wins. */
  ground(metadata: unknown): void {
    if (isRecord(metadata)) this.grounding = metadata;
  }

  /** True when the response searched; its parts then replay as they arrived. */
  get searched(): boolean {
    return this.parts.some(isServerSidePart);
  }

  /** The turn's searches and the citations into `reply`, or nothing when it never searched. */
  finish(reply: string): WebSearchData | undefined {
    const sources = this.sources();
    const urls = [...new Set(sources.flatMap((source) => (source ? [source.url] : [])))].slice(
      0,
      MAX_ACTION_SOURCES
    );
    const actions = [...this.actions.values()].map((action) => {
      const settled =
        action.status === 'in_progress' ? { ...action, status: 'failed' as const } : action;
      return urls.length && settled.status === 'completed'
        ? { ...settled, sources: urls }
        : settled;
    });
    for (const action of actions) if (action.status === 'failed') this.notify?.(action);
    const citations = this.citations(reply, sources);
    const suggestions = this.suggestions();
    if (!actions.length && !citations.length && !suggestions) return;
    return { actions, citations, ...(suggestions ? { searchSuggestions: suggestions } : {}) };
  }

  /** A step without an id: a result answers the oldest search still running. */
  private unnamedId(isResult: boolean): string {
    const running = [...this.actions.values()].find((action) => action.status === 'in_progress');
    return isResult && running ? running.id : `gemini-search-${this.actions.size}`;
  }

  private settle(action: WebSearchAction): void {
    this.actions.set(action.id, action);
    this.notify?.(action);
  }

  /** `groundingChunks` in order, each a web source or a gap that keeps the indexes aligned. */
  private sources(): Array<GroundingSource | undefined> {
    const chunks = Array.isArray(this.grounding?.groundingChunks)
      ? this.grounding.groundingChunks
      : [];
    return chunks.map((chunk) => {
      const web = isRecord(chunk) && isRecord(chunk.web) ? chunk.web : undefined;
      const url = web ? safeWebUrl(web.uri) : undefined;
      return url ? { url, title: webSearchLabel(web?.title) ?? url } : undefined;
    });
  }

  private citations(reply: string, sources: Array<GroundingSource | undefined>): WebCitation[] {
    const supports = Array.isArray(this.grounding?.groundingSupports)
      ? this.grounding.groundingSupports.filter(isRecord)
      : [];
    const spans = supports.flatMap((support) => {
      const segment = isRecord(support.segment) ? support.segment : undefined;
      const start = Number(segment?.startIndex ?? 0);
      const end = Number(segment?.endIndex);
      const indexes = Array.isArray(support.groundingChunkIndices)
        ? support.groundingChunkIndices
        : [];
      return Number.isInteger(start) && Number.isInteger(end) && end > start
        ? [{ start, end, indexes }]
        : [];
    });
    const offsets = utf8ToUtf16Offsets(
      reply,
      spans.flatMap(({ start, end }) => [start, end])
    );
    const citations: WebCitation[] = [];
    spans.forEach(({ indexes }, i) => {
      const start = offsets[i * 2] ?? reply.length;
      const end = offsets[i * 2 + 1] ?? reply.length;
      if (end <= start) return;
      const seen = new Set<string>();
      for (const index of indexes) {
        if (citations.length >= MAX_REPLY_CITATIONS) return;
        const source = typeof index === 'number' ? sources[index] : undefined;
        if (!source || seen.has(source.url)) continue;
        seen.add(source.url);
        citations.push({ url: source.url, title: source.title, start, end });
      }
    });
    return citations;
  }

  /** Google's Search Suggestions HTML, shown under the reply as Google sent it. */
  private suggestions(): string | undefined {
    const entry = isRecord(this.grounding?.searchEntryPoint)
      ? this.grounding.searchEntryPoint
      : undefined;
    const html = entry?.renderedContent;
    return typeof html === 'string' && html.trim() && html.length <= 64_000 ? html : undefined;
  }
}

/** Bind a searched turn's parts to the provider-neutral content stored beside them. */
export function geminiTurnState(
  source: Pick<ResponsesTurnState, 'model' | 'credentialId'>,
  content: ProviderMessage['content'],
  parts: GeminiPart[]
): ResponsesTurnState {
  return {
    provider: 'google',
    ...source,
    contentHash: responseContentHash(content),
    reasoningTokens: 0,
    items: parts,
  };
}

/**
 * The parts to send back for a stored model turn, when it searched with this
 * model and credential and is unedited. Otherwise nothing, and the turn goes
 * back as its plain text and function calls. Replaying the search steps keeps
 * Gemini from running (and billing) the same searches again.
 */
export function nativeGeminiParts(
  message: ProviderMessage,
  source: Pick<ResponsesTurnState, 'model' | 'credentialId'>
): GeminiPart[] | undefined {
  if (message.role !== 'assistant' || !message.responses) return;
  const state = message.responses;
  if (
    state.provider !== 'google' ||
    state.model !== source.model ||
    state.credentialId !== source.credentialId ||
    state.contentHash !== responseContentHash(message.content) ||
    !state.items.some(isServerSidePart)
  ) {
    return;
  }
  return state.items;
}
