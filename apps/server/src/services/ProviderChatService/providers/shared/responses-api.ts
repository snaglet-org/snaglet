/**
 * OpenAI Responses API protocol helpers — shared between providers that speak
 * the Responses surface (`openai`, `codex` and `copilot` for codex-class
 * models). Auth, endpoint URL, and request headers belong in the provider
 * file; everything below is protocol-level and pure.
 */

import { MAX_WEB_SEARCH_ACTIONS } from '@snaglet/shared/types/webSearch';
import { elapsedMs, safeJsonParse } from '@snaglet/shared/utils';
import { logger } from '@server/config/logger';
import { Models } from '@snaglet/db/tables/models';
import {
  ResponsesWebSearch,
  supportsResponsesWebSearch,
  WEB_SEARCH_INSTRUCTIONS,
} from './responsesWebSearch';
import { readSSEJsonEvents } from './sse';
import { responseContentHash } from '../../responsesReplay';
import {
  getToolParametersSchema,
  normalizeAnthropicInputSchema,
} from '@server/services/ToolService/ToolFormatService';
import { NO_DOTS_TOOL_NAME_GRAMMAR } from '@server/services/ToolService/lib/toolName';
import { logProviderPayload, parseToolInputJson } from '../../shared';
import { createToolNameSanitizer, type ToolNameSanitizer } from './toolNameSanitizer';
import type { SnagletAgent } from '@server/services/AgentService';
import type {
  OnChunkCallback,
  OnThinkingChunkCallback,
  OnUsageCallback,
  ProviderChatOptions,
  ProviderChatResult,
  ProviderMessage,
  ToolCall,
  ToolResultBlock,
  ToolUseBlock,
  ResponsesOutputItem,
  ResponsesTurnState,
  AssistantTurnBlock,
} from '../../types';
import { splitToolResultContent } from '../../types';

const DEFAULT_RESPONSES_INSTRUCTIONS = 'You are a concise assistant.';

/**
 * Pull the most useful human-readable reason out of a Responses-API error
 * body. Handles the OpenAI shape (`{ error: { message } }`), the ChatGPT/Codex
 * backend's FastAPI shape (`{ detail }`, where `detail` is a string or an array
 * of validation objects), and falls back to a raw-body snippet so a generic
 * HTTP status never hides the real cause.
 */
export function extractResponsesErrorReason(rawBody: string): string {
  const body = (rawBody ?? '').trim();
  if (!body) return '';

  const parsed = safeJsonParse<Record<string, unknown> | null>(body, null);
  if (!parsed || typeof parsed !== 'object') {
    // Non-JSON (HTML gateway page, plain text) — return a trimmed snippet.
    return body.length > 500 ? `${body.slice(0, 500)}…` : body;
  }

  const err = parsed.error as { message?: string; code?: string } | undefined;
  const detail = parsed.detail;
  let reason = '';
  if (typeof err?.message === 'string' && err.message.trim()) {
    reason = err.message.trim();
  } else if (typeof detail === 'string' && detail.trim()) {
    reason = detail.trim();
  } else if (Array.isArray(detail) && detail.length > 0) {
    // FastAPI validation errors: [{ loc: [...], msg, type }, ...]
    reason = detail
      .map((d) => {
        if (d && typeof d === 'object') {
          const o = d as Record<string, unknown>;
          const loc = Array.isArray(o.loc) ? o.loc.join('.') : '';
          const msg = typeof o.msg === 'string' ? o.msg : '';
          return [loc, msg].filter(Boolean).join(': ');
        }
        return String(d);
      })
      .filter(Boolean)
      .join('; ');
  } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
    reason = parsed.message.trim();
  }

  // When the structured reason is empty or uselessly generic, append the raw
  // body so surrounding fields aren't lost behind a bare "Bad Request".
  if (!reason || /^bad request$/i.test(reason)) {
    const snippet = body.length > 600 ? `${body.slice(0, 600)}…` : body;
    return reason ? `${reason} (${snippet})` : snippet;
  }
  return reason;
}

/**
 * Extract a reason from a Responses-API stream error event (`type: "error"`)
 * or a `response.failed` event's `error` object. Falls back to a compact JSON
 * snippet of the event so an error with no `message`/`code` (which the backend
 * does emit, e.g. on oversized input) still surfaces something diagnostic.
 */
export function extractStreamErrorReason(
  ev: Record<string, unknown> | undefined,
  fallback: string
): string {
  if (!ev || typeof ev !== 'object') return fallback;
  const message = typeof ev.message === 'string' ? ev.message.trim() : '';
  const code = typeof ev.code === 'string' ? ev.code.trim() : '';
  const param = typeof ev.param === 'string' ? ev.param.trim() : '';
  if (message) {
    return [message, code && `(${code})`, param && `[param: ${param}]`].filter(Boolean).join(' ');
  }
  if (code) return code;
  try {
    return `${fallback}: ${JSON.stringify(ev).slice(0, 600)}`;
  } catch {
    return fallback;
  }
}

/** A stop that ended the response before it finished (the output limit). */
function isCutOff(stopReason: string): boolean {
  return (
    stopReason === 'max_output_tokens' || stopReason === 'length' || stopReason === 'max_tokens'
  );
}

function toUnifiedStopReason(value: unknown): string {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  if (!raw) return 'end_turn';
  if (raw === 'tool_calls' || raw === 'tool_use' || raw === 'function_call') return 'tool_use';
  if (raw === 'stop' || raw === 'end_turn' || raw === 'completed') return 'end_turn';
  return raw;
}

interface ResponsesTextToolCallExtraction {
  text: string;
  thinkingText: string;
  toolCalls: ToolCall[];
}

function findBalancedJsonEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }

  return -1;
}

/**
 * Some Responses-API providers (notably Codex) sometimes emit a textual
 * fallback like `[tool_call:action] {"tool":"file_read","params":{...}}`
 * instead of a native function-call item. Treat that as a real tool call
 * rather than persisting it as user-visible assistant text. Conservative:
 * only recognizes the explicit bracket marker followed by balanced JSON,
 * and should only run when no native tool calls were parsed.
 */
function extractResponsesTextToolCalls(text: string): ResponsesTextToolCallExtraction {
  const markerRe = /\[tool_call:([A-Za-z0-9_-]+)\]\s*/g;
  const toolCalls: ToolCall[] = [];
  const keep: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = markerRe.exec(text)) !== null) {
    const markerStart = match.index;
    const jsonStart = markerRe.lastIndex;
    const end = findBalancedJsonEnd(text, jsonStart);
    if (end < 0) continue;

    const parsed = safeJsonParse<Record<string, unknown>>(text.slice(jsonStart, end));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;

    keep.push(text.slice(cursor, markerStart));
    const name = match[1]!;
    toolCalls.push({
      id: `responses-text-call-${toolCalls.length + 1}`,
      name,
      input: parsed,
    });
    cursor = end;
    markerRe.lastIndex = end;
  }

  if (toolCalls.length === 0) return { text, thinkingText: '', toolCalls };
  keep.push(text.slice(cursor));
  const thinkingText = keep.join('').trim();
  return {
    text: '',
    thinkingText,
    toolCalls,
  };
}

export interface ResponsesFunctionTool {
  type: 'function';
  strict: false;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/**
 * Advertise tools on the Responses wire. Names go through the request-scoped
 * `sanitizer` (no-dots grammar) so an id like `get.time` or an MCP `a:b` reaches
 * the backend as a legal function name; the inbound path resolves the echoed
 * name back. Schemas are flattened because the codex/copilot Responses backends
 * 400 on top-level `anyOf`/`oneOf`/`allOf`.
 */
export function toResponsesTools(
  tools: NonNullable<ProviderChatOptions['tools']>,
  sanitizer: ToolNameSanitizer
): ResponsesFunctionTool[] {
  return tools.map((tool) => ({
    type: 'function',
    // Responses otherwise attempts strict normalization, making optional fields required.
    // Snaglet schemas deliberately support omitted patch fields; runtime handlers validate them.
    // https://developers.openai.com/api/docs/guides/function-calling#strict-mode
    strict: false,
    name: sanitizer.sanitize(tool.id),
    description: tool.description,
    parameters: normalizeAnthropicInputSchema(getToolParametersSchema(tool)),
  }));
}

type ResponsesContentPart =
  | { type: 'input_text' | 'output_text'; text: string }
  | { type: 'input_image'; image_url: string };

type ResponsesMessageItem = {
  role: 'user' | 'assistant' | 'developer';
  content: ResponsesContentPart[];
};

/**
 * Assistant function call from a prior turn (Responses API native shape). Must
 * appear as a sibling item in `input`, not flattened into message content —
 * otherwise the model sees the serialized text in history and starts imitating
 * it instead of using the real tool-call mechanism.
 */
type ResponsesFunctionCallItem = {
  type: 'function_call';
  call_id: string;
  name: string;
  arguments: string;
};

/**
 * Result of a prior tool call. `call_id` must match the corresponding
 * function_call item's `call_id` so the model can pair them.
 */
type ResponsesFunctionCallOutputItem = {
  type: 'function_call_output';
  call_id: string;
  output: string;
};

export type ResponsesInputItem =
  | ResponsesMessageItem
  | ResponsesFunctionCallItem
  | ResponsesFunctionCallOutputItem
  | ResponsesOutputItem;

/**
 * Convert one ProviderMessage into one or more Responses-API input items.
 * An assistant turn with tool_use expands into a message item (text reply,
 * if any) followed by one function_call item per tool_use block. A user
 * turn carrying tool_result blocks expands into one function_call_output
 * per result with no surrounding message — results are not user messages.
 *
 * `sanitizer` maps every replayed `tool_use.name` to its legal wire name so a
 * single poisoned historical name (e.g. `action→<id>`, or a dotted/`:` name)
 * can't 400 the whole request. `call_id` correlation is by id, never by name,
 * so sanitizing here can't break function_call ↔ function_call_output pairing.
 */
export function toResponsesInputItems(
  message: ProviderMessage,
  sanitizer: ToolNameSanitizer,
  source?: Pick<ResponsesTurnState, 'provider' | 'model' | 'credentialId'>
): ResponsesInputItem[] {
  if (message.role === 'assistant' && message.responses && source) {
    const state = message.responses;
    if (
      state.provider === source.provider &&
      state.model === source.model &&
      state.credentialId === source.credentialId &&
      state.contentHash === responseContentHash(message.content)
    ) {
      return state.items;
    }
  }
  if (typeof message.content === 'string') {
    return [
      {
        role: message.role,
        content: [
          {
            type: message.role === 'assistant' ? 'output_text' : 'input_text',
            text: message.content,
          },
        ],
      },
    ];
  }

  if (message.role === 'assistant') {
    const items: ResponsesInputItem[] = [];
    const textParts: string[] = [];
    const toolCallItems: ResponsesFunctionCallItem[] = [];

    for (const block of message.content) {
      const b = block as { type?: string };
      if (b.type === 'text') {
        textParts.push((block as { text: string }).text);
      } else if (b.type === 'tool_use') {
        const toolUse = block as ToolUseBlock;
        toolCallItems.push({
          type: 'function_call',
          call_id: toolUse.id,
          name: sanitizer.sanitize(toolUse.name),
          arguments: JSON.stringify(toolUse.input ?? {}),
        });
      }
    }

    // Only emit a message item when there's actual assistant prose. An empty
    // output_text next to a function_call confuses the model into thinking the
    // prior turn was "silent + tool call", which it shouldn't have to ack.
    const text = textParts.filter(Boolean).join('\n');
    if (text) {
      items.push({
        role: 'assistant',
        content: [{ type: 'output_text', text }],
      });
    }
    items.push(...toolCallItems);
    return items;
  }

  // user (or system, fallback): may carry tool_result blocks.
  const blocks = message.content as Array<unknown>;
  const toolResultItems: ResponsesFunctionCallOutputItem[] = [];
  const parts: ResponsesContentPart[] = [];
  // Images inside a tool_result are re-emitted as a following user message
  // (the Responses `function_call_output` channel is text-only).
  const followupImageParts: ResponsesContentPart[] = [];

  for (const block of blocks) {
    const b = block as Record<string, unknown>;
    if (b.type === 'tool_result') {
      const toolResult = block as ToolResultBlock;
      // `function_call_output.output` is text-only; images follow as a user
      // message (see followupImageParts) so the model still sees them.
      const { text, images } = splitToolResultContent(toolResult.content);
      toolResultItems.push({
        type: 'function_call_output',
        call_id: toolResult.tool_use_id,
        output: text || '[tool result]',
      });
      for (const img of images) {
        followupImageParts.push({
          type: 'input_image',
          image_url:
            img.source.type === 'base64'
              ? `data:${img.source.media_type};base64,${img.source.data}`
              : img.source.url,
        });
      }
    } else if (b.type === 'text' && typeof b.text === 'string') {
      parts.push({ type: 'input_text', text: b.text });
    } else if (b.type === 'image') {
      const src = b.source as
        | { type: 'base64'; media_type: string; data: string }
        | { type: 'url'; url: string }
        | undefined;
      if (!src) continue;
      const imageUrl =
        src.type === 'base64' ? `data:${src.media_type};base64,${src.data}` : src.url;
      parts.push({ type: 'input_image', image_url: imageUrl });
    }
  }

  const items: ResponsesInputItem[] = [];
  if (parts.length > 0) {
    items.push({ role: 'user', content: parts });
  }
  items.push(...toolResultItems);
  if (followupImageParts.length > 0) {
    items.push({ role: 'user', content: followupImageParts });
  }

  // Defensive: never emit zero items for a non-empty message — the API expects
  // every input message to map to at least one item, and a silent drop would
  // scramble the model's view of turn ordering.
  if (items.length === 0) {
    items.push({ role: 'user', content: [{ type: 'input_text', text: '' }] });
  }
  return items;
}

interface ToolCallState {
  id: string;
  name: string;
  args: string;
}

export interface ResponsesSSEResult {
  text: string;
  thinkingContent?: string;
  toolCalls?: ToolCall[];
  stopReason: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
  outputItems?: ResponsesOutputItem[];
}

export async function collectResponsesSSE(
  body: ReadableStream<Uint8Array>,
  onChunk?: OnChunkCallback,
  onThinkingChunk?: OnThinkingChunkCallback,
  sanitizer?: ToolNameSanitizer,
  onUsage?: OnUsageCallback,
  /** Fired on every raw read from the stream (see ProviderChatOptions.onStreamActivity). */
  onActivity?: () => void,
  webSearch?: ResponsesWebSearch
): Promise<ResponsesSSEResult> {
  let terminal: 'completed' | 'incomplete' | undefined;
  let sawWebSearch = Boolean(webSearch);
  let text = '';
  let thinkingContent = '';
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let cacheReadTokens: number | undefined;
  let stopReason = 'end_turn';
  let reasoningTokens = 0;
  const completedItems = new Map<number, ResponsesOutputItem>();
  let terminalItems: ResponsesOutputItem[] | undefined;

  const toolCalls = new Map<string, ToolCallState>();
  const itemToCallKey = new Map<string, string>();

  const upsertToolCallFromItem = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    const item = value as Record<string, unknown>;
    if (item.type === 'web_search_call') sawWebSearch = true;
    if (String(item.type ?? '') !== 'function_call') return;

    const itemId = String(item.id ?? '');
    const callId = String(item.call_id ?? '');
    const key = callId || itemId;
    if (!key) return;

    const existing = toolCalls.get(key) ??
      (itemId ? toolCalls.get(itemId) : undefined) ?? {
        id: key,
        name: '',
        args: '',
      };
    if (callId) existing.id = callId;

    const name = String(item.name ?? '');
    if (name) existing.name = name;

    const args = item.arguments ?? item.input;
    if (typeof args === 'string') {
      existing.args = args;
    } else if (args && typeof args === 'object') {
      existing.args = JSON.stringify(args);
    }

    toolCalls.set(key, existing);
    if (itemId && callId && itemId !== callId) {
      toolCalls.delete(itemId);
    }
    if (itemId) itemToCallKey.set(itemId, key);
  };

  const updateToolArgs = (identifier: unknown, value: unknown, replace = false): void => {
    const id = String(identifier ?? '');
    if (!id) return;
    const key = itemToCallKey.get(id) ?? id;
    if (!itemToCallKey.has(id)) itemToCallKey.set(id, key);
    const existing = toolCalls.get(key) ?? { id: key, name: '', args: '' };

    let next = '';
    if (typeof value === 'string') {
      next = value;
    } else if (value && typeof value === 'object') {
      next = JSON.stringify(value);
    }

    if (replace) existing.args = next;
    else existing.args += next;
    toolCalls.set(key, existing);
  };

  for await (const ev of readSSEJsonEvents(body, onActivity)) {
    webSearch?.observe(ev);
    const type = ev.type as string | undefined;
    if (typeof type === 'string' && type.startsWith('response.web_search_call.'))
      sawWebSearch = true;

    if (type === 'error') {
      const errObj = (ev.error as Record<string, unknown> | undefined) ?? ev;
      throw new Error(extractStreamErrorReason(errObj, 'Responses stream error'));
    }
    if (
      type === 'response.failed' ||
      (type === 'response.done' &&
        (ev.response as { status?: unknown } | undefined)?.status === 'failed')
    ) {
      const resp = ev.response as { error?: Record<string, unknown> } | undefined;
      throw new Error(extractStreamErrorReason(resp?.error ?? ev, 'Responses request failed'));
    }

    if (type === 'response.output_text.delta') {
      const delta = String((ev.delta as string | undefined) ?? '');
      text += delta;
      if (delta) onChunk?.(delta);
    }

    // Only text reasoning events belong in the UI; opaque state stays in output items.
    if (
      type === 'response.reasoning_summary_text.delta' ||
      type === 'response.reasoning_text.delta'
    ) {
      const delta = String((ev.delta as string | undefined) ?? '');
      if (delta) {
        thinkingContent += delta;
        onThinkingChunk?.(delta);
      }
    }

    // When one reasoning part ends and another begins, separate them so
    // multi-part summaries stay readable. Only fires after we've
    // accumulated something — leading newlines look broken.
    if (type === 'response.reasoning_summary_part.added' && thinkingContent.length > 0) {
      const sep = '\n\n';
      thinkingContent += sep;
      onThinkingChunk?.(sep);
    }

    if (type === 'response.output_item.added' || type === 'response.output_item.done') {
      upsertToolCallFromItem(ev.item);
      if (type === 'response.output_item.done' && ev.item && typeof ev.item === 'object') {
        const item = ev.item as ResponsesOutputItem;
        if (typeof item.type === 'string')
          completedItems.set(Number(ev.output_index ?? completedItems.size), item);
      }
    }

    if (type === 'response.function_call_arguments.delta') {
      updateToolArgs(ev.item_id ?? ev.call_id, ev.delta);
    }

    if (type === 'response.function_call_arguments.done') {
      updateToolArgs(ev.item_id ?? ev.call_id, ev.arguments, true);
    }

    if (
      type === 'response.completed' ||
      type === 'response.done' ||
      type === 'response.incomplete'
    ) {
      const resp = ev.response as Record<string, unknown> | undefined;
      // Usage arrives with the terminal event.
      const usage = resp?.usage as Record<string, unknown> | undefined;
      if (usage) {
        inputTokens = Number(usage.input_tokens ?? 0) || undefined;
        outputTokens = Number(usage.output_tokens ?? 0) || undefined;
        reasoningTokens = Number(
          (usage.output_tokens_details as Record<string, unknown> | undefined)?.reasoning_tokens ??
            0
        );
        const inputDetails = usage.input_tokens_details as Record<string, unknown> | undefined;
        // Responses reports cache hits, but no Anthropic-style cache-write
        // quantity. Preserve that distinction instead of deriving writes
        // from fresh input, which is not guaranteed to populate a cache.
        cacheReadTokens = Number(inputDetails?.cached_tokens ?? 0) || undefined;
        onUsage?.({ inputTokens, outputTokens, cacheReadTokens });
      }

      const output = resp?.output;
      if (Array.isArray(output)) {
        terminalItems = output as ResponsesOutputItem[];
        for (const item of output) upsertToolCallFromItem(item);
      }

      if (type === 'response.incomplete' || resp?.status === 'incomplete') {
        terminal = 'incomplete';
        const details = resp?.incomplete_details as { reason?: unknown } | undefined;
        stopReason =
          typeof details?.reason === 'string' && details.reason
            ? details.reason
            : 'max_output_tokens';
      } else if (terminal !== 'incomplete') {
        terminal = 'completed';
        if (!isCutOff(stopReason))
          stopReason = toUnifiedStopReason(resp?.stop_reason ?? resp?.finish_reason);
      }
    }
  }
  if (webSearch && !terminal) throw new Error('Search-enabled response ended before completion');

  const outputItems = terminalItems?.length
    ? terminalItems
    : [...completedItems.entries()].sort(([a], [b]) => a - b).map(([, item]) => item);
  for (const item of outputItems) upsertToolCallFromItem(item);
  if (!text) {
    text = outputItems
      .filter((item) => item.type === 'message')
      .flatMap((item) =>
        Array.isArray(item.content)
          ? item.content
              .filter((part: Record<string, unknown>) => part.type === 'output_text')
              .map((part: Record<string, unknown>) => String(part.text ?? ''))
          : []
      )
      .join('');
    if (text) onChunk?.(text);
  }
  if (!thinkingContent) {
    thinkingContent = outputItems
      .filter((item) => item.type === 'reasoning')
      .flatMap((item) =>
        Array.isArray(item.summary)
          ? item.summary.map((part: Record<string, unknown>) => String(part.text ?? ''))
          : []
      )
      .filter(Boolean)
      .join('\n\n');
    if (thinkingContent) onThinkingChunk?.(thinkingContent);
  }
  // The model echoes back the SANITIZED name it was advertised; map it back to
  // the real tool id so downstream dispatch + persistence see the canonical id.
  const resolveName = (name: string): string => (sanitizer ? sanitizer.resolve(name) : name);

  const cutOff = terminal === 'incomplete' || isCutOff(stopReason);
  const parsedToolCalls: ToolCall[] = [];
  for (const toolCall of toolCalls.values()) {
    if (cutOff) continue;
    if (!toolCall.name) continue;
    parsedToolCalls.push({
      id: toolCall.id || `responses-call-${parsedToolCalls.length + 1}`,
      name: resolveName(toolCall.name),
      input: parseToolInputJson(toolCall.args || '{}'),
    });
  }

  // Never interpret text quoted from web pages as executable tool calls.
  if (!sawWebSearch && parsedToolCalls.length === 0 && !cutOff) {
    const extracted = extractResponsesTextToolCalls(text);
    if (extracted.toolCalls.length > 0) {
      text = extracted.text;
      if (extracted.thinkingText) {
        const sep = thinkingContent.length > 0 ? '\n\n' : '';
        thinkingContent = `${thinkingContent}${sep}${extracted.thinkingText}`;
      }
      parsedToolCalls.push(
        ...extracted.toolCalls.map((call) => ({ ...call, name: resolveName(call.name) }))
      );
    }
  }

  if (parsedToolCalls.length > 0) stopReason = 'tool_use';

  return {
    text,
    thinkingContent: thinkingContent || undefined,
    toolCalls: parsedToolCalls.length > 0 ? parsedToolCalls : undefined,
    stopReason,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    reasoningTokens,
    outputItems: outputItems.length ? outputItems : undefined,
  };
}

//
// Each provider builds its own headers, URL, and (optionally) instructions /
// model id, then hands the request off here. `callResponsesEndpoint` builds
// the canonical Responses-API body, runs the fetch, parses the SSE stream,
// and surfaces errors through `errorTransform` if provided.

export interface CallResponsesEndpointArgs {
  /** Round-trip native output only on this provider, model and credential. */
  preserveReasoning?: boolean;
  /** Codex sign-in refuses max_output_tokens; the public API accepts it. */
  respectMaxOutputTokens?: boolean;
  url: string;
  headers: Record<string, string>;
  agent: SnagletAgent;
  messages: ProviderMessage[];
  options?: ProviderChatOptions;
  onChunk?: OnChunkCallback;
  /** Provider id used for payload logging + the default failure message. */
  providerLabel: string;
  /** Optional override: model id sent in the body. Defaults to `agent.modelId`. */
  modelId?: string;
  /** Optional override: the system prompt. Defaults to `agent.systemPrompt`. */
  instructions?: string;
  /**
   * Where the system prompt goes. `first-message` sends it as the first
   * `developer` item of `input` and omits `instructions`, so it sits in the
   * cached prefix on every model: some models place a top-level
   * `instructions` after `input`, where it is never cached. Defaults to
   * `instructions`.
   */
  systemPromptPlacement?: 'instructions' | 'first-message';
  /**
   * Optional transform applied to the upstream error message before it's
   * wrapped in `new Error(...)`. Lets the provider quarantine bad models,
   * append hints, etc.
   */
  errorTransform?: (rawMessage: string) => string | Promise<string>;
  /**
   * Optional `prompt_cache_key` (see shared/promptCacheKey.ts). Codex passes
   * one; Copilot does not, since its backend refuses fields it does not know.
   */
  promptCacheKey?: string;
}

export async function callResponsesEndpoint({
  preserveReasoning = false,
  respectMaxOutputTokens = false,
  url,
  headers,
  agent,
  messages,
  options,
  onChunk,
  providerLabel,
  modelId,
  instructions,
  systemPromptPlacement = 'instructions',
  errorTransform,
  promptCacheKey,
}: CallResponsesEndpointArgs): Promise<ProviderChatResult> {
  // One request-scoped sanitizer, shared across all three wire sites (advertised
  // tool defs, replayed function_call names, inbound name resolution) so the
  // round-trip stays correlated. The Responses wire uses the stricter no-dots
  // grammar. Seed the live tool ids first so canonical tools win the un-suffixed
  // wire name and only stale historical names take a `_2` suffix.
  const sanitizer = createToolNameSanitizer(NO_DOTS_TOOL_NAME_GRAMMAR);
  const resolvedModel = modelId ?? agent.modelId ?? '';
  const model = await Models.findByProviderAndModelId(agent.provider, resolvedModel);
  const remaining = options?.webSearchBudget ?? MAX_WEB_SEARCH_ACTIONS;
  const budget = Number.isSafeInteger(remaining)
    ? Math.max(0, Math.min(remaining, MAX_WEB_SEARCH_ACTIONS))
    : 0;
  const supportsSearch =
    agent.provider === providerLabel &&
    model?.supportsTools !== false &&
    supportsResponsesWebSearch(resolvedModel, providerLabel, url);
  const mode = options?.webSearchMode;
  const searchTool =
    supportsSearch && (mode === 'live' || mode === 'cached')
      ? { type: 'web_search', external_web_access: mode === 'live' }
      : undefined;
  const tools = options?.tools ?? [];
  if (searchTool) sanitizer.sanitize('web_search');
  for (const tool of tools) sanitizer.sanitize(tool.id);

  const source = {
    provider: providerLabel,
    model: resolvedModel,
    credentialId: agent.credentialId ?? null,
  };
  const history = messages.flatMap((m) =>
    toResponsesInputItems(m, sanitizer, preserveReasoning ? source : undefined)
  );
  // Revocation prevents new searches, but earlier results remain untrusted.
  const replayingSearch = history.some((item) => 'type' in item && item.type === 'web_search_call');
  const hasWebContent =
    Boolean(searchTool) ||
    replayingSearch ||
    messages.some((message) => message.role === 'assistant' && message.citedUrls?.length);
  const toolList = searchTool ? tools.filter((tool) => tool.id !== 'web_search') : tools;
  const baseInstructions = instructions ?? agent.systemPrompt ?? DEFAULT_RESPONSES_INSTRUCTIONS;
  // The developer prefix stays stable when search is revoked or its history is compacted.
  const resolvedInstructions =
    supportsSearch || hasWebContent
      ? baseInstructions + '\n\n' + WEB_SEARCH_INSTRUCTIONS
      : baseInstructions;
  const systemFirst = systemPromptPlacement === 'first-message';
  const systemItem: ResponsesInputItem = {
    role: 'developer',
    content: [{ type: 'input_text', text: resolvedInstructions }],
  };
  let inputItems = systemFirst ? [systemItem, ...history] : history;

  const body: Record<string, unknown> = {
    model: resolvedModel,
    store: false,
    stream: true,
    ...(systemFirst ? {} : { instructions: resolvedInstructions }),
    text: { verbosity: 'medium' },
  };
  if (promptCacheKey) body.prompt_cache_key = promptCacheKey;
  const include = preserveReasoning ? ['reasoning.encrypted_content'] : [];
  if (searchTool) {
    include.push('web_search_call.action.sources');
    // ChatGPT sign-in rejects max_tool_calls.
    if (providerLabel === 'openai' && budget > 0) body.max_tool_calls = budget;
  }
  if (include.length) body.include = include;
  if (respectMaxOutputTokens && options?.maxOutputTokens)
    body.max_output_tokens = options.maxOutputTokens;

  if (toolList.length > 0 || searchTool) {
    const functions = toResponsesTools(toolList, sanitizer);
    body.tools = searchTool ? [...functions, searchTool] : functions;
    if (searchTool && budget === 0) {
      // Restrict the next call without changing the cached tool definitions.
      body.tool_choice = functions.length
        ? {
            type: 'allowed_tools',
            mode: 'auto',
            tools: functions.map(({ name }) => ({ type: 'function', name })),
          }
        : 'none';
    }
  }
  if (model?.supportsReasoning) {
    body.reasoning = { summary: 'auto', ...(preserveReasoning ? { effort: 'medium' } : {}) };
  }

  const send = async (input: ResponsesInputItem[]) => {
    const request = { ...body, input };
    logProviderPayload(providerLabel, agent, request, headers);
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal: options?.signal,
      ...(hasWebContent ? { redirect: 'error' } : {}),
    });
    return { res, rawBody: res.ok ? '' : await res.text().catch(() => '') };
  };

  const requestStartedAt = Date.now();
  let { res, rawBody } = await send(inputItems);
  if (
    !searchTool &&
    replayingSearch &&
    res.status === 400 &&
    /\bweb_search_call\b/i.test(rawBody) &&
    !options?.signal?.aborted
  ) {
    // Only a rejected replay can be resent safely with the stored text and local tool pairs.
    const plain = messages.flatMap((message) => toResponsesInputItems(message, sanitizer));
    inputItems = systemFirst ? [systemItem, ...plain] : plain;
    ({ res, rawBody } = await send(inputItems));
  }

  if (!res.ok) {
    const reason = extractResponsesErrorReason(rawBody);
    // The upstream reason is easily lost downstream (errorTransform, UI
    // truncation), and a bare "Bad Request" hides what the backend rejected.
    // Log the full failure once here — status, request shape, and raw body —
    // so the real cause is always recoverable from server logs.
    logger.error(`[${providerLabel}] responses request failed`, {
      status: res.status,
      model: resolvedModel,
      requestShape: {
        inputItems: inputItems.length,
        hasTools: Array.isArray(body.tools) && body.tools.length > 0,
        toolCount: Array.isArray(body.tools) ? body.tools.length : 0,
        hasReasoning: Boolean(body.reasoning),
        verbosity: (body.text as { verbosity?: string } | undefined)?.verbosity,
      },
      requestId: res.headers.get('x-request-id') ?? res.headers.get('cf-ray') ?? undefined,
      body: rawBody.slice(0, 4000),
    });
    const message = reason
      ? `${providerLabel} request failed (${res.status}): ${reason}`
      : `${providerLabel} request failed (${res.status})`;
    const transformed = errorTransform ? await errorTransform(message) : message;
    throw new Error(transformed);
  }

  if (!res.body) throw new Error(`${providerLabel} returned no response body`);

  const search = hasWebContent
    ? new ResponsesWebSearch(Boolean(searchTool) && budget > 0, options?.onWebSearch)
    : undefined;
  let result: ResponsesSSEResult;
  try {
    result = await collectResponsesSSE(
      res.body,
      onChunk,
      options?.onThinkingChunk,
      sanitizer,
      options?.onUsage,
      options?.onStreamActivity,
      search
    );
  } catch (error) {
    search?.finish([], '');
    throw error;
  }
  const webSearch = search?.finish(result.outputItems ?? [], result.text);

  // Same line shape as the other providers. `input_tokens` includes cached
  // reads, so `input=` is the fresh part. Logged on every call that reports
  // usage, zero hits included: a miss on this path is the thing to see.
  if (result.inputTokens !== undefined) {
    const read = result.cacheReadTokens ?? 0;
    const hitRatio = read / result.inputTokens;
    logger.info(
      `[cache_metrics] pid=${process.pid} thread_id=${options?.threadId || 'unknown'} ` +
        `agent_id=${agent.id} agent_name=${(agent.name ?? '').replace(/\s+/g, '_')} ` +
        `model=${resolvedModel} input=${Math.max(0, result.inputTokens - read)} cache_read=${read} ` +
        `cache_creation=0 output=${result.outputTokens ?? 0} ` +
        `hit_ratio=${hitRatio.toFixed(3)} latency_ms=${elapsedMs(requestStartedAt)}`
    );
  }

  const content: AssistantTurnBlock[] = [
    ...(result.text ? [{ type: 'text' as const, text: result.text }] : []),
    ...(result.toolCalls ?? []).map((call) => ({
      type: 'tool_use' as const,
      id: call.id,
      name: call.name,
      input: call.input,
    })),
  ];
  return {
    reply: result.text,
    ...(webSearch ? { webSearch } : {}),
    ...(preserveReasoning &&
    result.outputItems?.length &&
    // A truncated or text-only call has no matching native call/result pair.
    Boolean(result.toolCalls?.length) ===
      result.outputItems.some((item) => item.type === 'function_call')
      ? {
          responses: {
            ...source,
            items: result.outputItems,
            contentHash: responseContentHash(content),
            reasoningTokens: result.reasoningTokens ?? 0,
          },
        }
      : {}),
    thinkingContent: result.thinkingContent,
    toolCalls: result.toolCalls,
    stopReason: result.stopReason,
    usage: {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      cacheReadTokens: result.cacheReadTokens,
      ...(result.reasoningTokens ? { thinkingTokens: result.reasoningTokens } : {}),
    },
  };
}
