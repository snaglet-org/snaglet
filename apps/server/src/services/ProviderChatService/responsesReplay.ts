import { createHash } from 'node:crypto';
import { isRecord, safeJsonParse } from '@snaglet/shared/utils';
import type { ProviderMessage } from './types';

/** Characters of stored search state that a replay sends back as input. */
export function searchReplayChars(message: ProviderMessage): number {
  if (message.role !== 'assistant' || !Array.isArray(message.responses?.items)) return 0;
  const { provider, items } = message.responses;
  if (provider === 'anthropic') return hostedBlockChars(items);
  if (provider === 'google') return geminiSearchPartChars(items);
  return responsesSearchChars(items);
}

/** Gemini takes its search steps back whole: the queries and Google's suggestions. */
function geminiSearchPartChars(items: unknown[]): number {
  let chars = 0;
  for (const item of items) {
    if (isRecord(item) && (isRecord(item.toolCall) || isRecord(item.toolResponse))) {
      chars += JSON.stringify(item).length;
    }
  }
  return chars;
}

/** Anthropic takes hosted tool blocks back whole, search results included. */
function hostedBlockChars(items: unknown[]): number {
  let chars = 0;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.type === 'server_tool_use' || String(item.type).endsWith('_tool_result')) {
      chars += JSON.stringify(item).length;
    }
  }
  return chars;
}

function responsesSearchChars(items: unknown[]): number {
  let chars = 0;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.type === 'web_search_call') chars += JSON.stringify(item).length;
    if (item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (isRecord(part) && Array.isArray(part.annotations) && part.annotations.length) {
        chars += JSON.stringify(part.annotations).length;
      }
    }
  }
  return chars;
}

export function responseContentHash(content: ProviderMessage['content']): string {
  // JSONB reorders object keys without changing the assistant turn.
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(content)))
    .digest('hex');
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}

/** Rewritten context cannot reuse opaque reasoning bound to its original turns. */
export function stripResponsesState(messages: ProviderMessage[]): void {
  for (const message of messages) {
    if (message.role === 'assistant') delete message.responses;
  }
}

export function readProviderReplay(value: unknown): ProviderMessage[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const messages = value.map((message: unknown) => {
    if (!message || typeof message !== 'object') return message;
    const { serializedContent, ...rest } = message as Record<string, unknown>;
    if (isRecord(rest.responses)) {
      const { serializedItems, ...state } = rest.responses;
      if (typeof serializedItems === 'string') {
        const items = safeJsonParse<unknown>(serializedItems, null);
        rest.responses = Array.isArray(items) ? { ...state, items } : undefined;
      }
    }
    return typeof serializedContent === 'string'
      ? { ...rest, content: safeJsonParse<unknown>(serializedContent, null) }
      : rest;
  });
  if (
    !messages.every((message: unknown) => {
      if (!message || typeof message !== 'object') return false;
      const m = message as Record<string, unknown>;
      return (
        (m.role === 'user' || m.role === 'assistant') &&
        (typeof m.content === 'string' ||
          (Array.isArray(m.content) &&
            m.content.every(
              (block: unknown) =>
                block !== null &&
                typeof block === 'object' &&
                typeof (block as Record<string, unknown>).type === 'string'
            )))
      );
    })
  )
    return undefined;
  return messages as ProviderMessage[];
}
