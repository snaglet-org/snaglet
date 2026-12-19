/**
 * memoryRecallInContext — which recalled memories a turn's payload already
 * shows, so recall does not send them again.
 *
 * Only the places that carry a memory as a memory count: an earlier turn's
 * recalled-memories block, a `memory` tool call and its result, and a memory
 * hit of the `search` tool. The same words in a chat message do not. A memory
 * counts only when the payload shows its whole current text, so one that was
 * edited since, cut short, or folded out of the history is sent again.
 */

import {
  flattenToolResultContentToText,
  type ProviderMessage,
} from '@server/services/ProviderChatService/types';
import { TURN_CONTEXT_SENTINEL } from '@server/services/SystemPromptComposer/composeTurnContextTail';
import { neutralizeSystemFraming } from '@server/services/ToolService/lib/untrustedContent';
import { MEMORY_RECALL_HEADER, type RecalledMemory } from './memoryRecallSegment';

const MEMORY_TOOL = 'memory';
const SEARCH_TOOL = 'search';
const RECALL_LINE_PREFIX = '· ';

interface ToolExchange {
  tool: string;
  input: Record<string, unknown>;
  result: string;
}

/** A recall line without its trailing `(<owner>, <age>)`, which changes as the memory ages. */
function recallLineBody(line: string): string {
  const metaAt = line.lastIndexOf(' (');
  return metaAt > 0 ? line.slice(0, metaAt) : line;
}

/** The memory lines of the recalled-memories blocks that earlier turns were sent. */
function earlierRecallLines(messages: readonly ProviderMessage[]): Set<string> {
  const bodies = new Set<string>();
  for (const message of messages) {
    if (message.role !== 'user' || typeof message.content !== 'string') continue;
    if (!message.content.startsWith(TURN_CONTEXT_SENTINEL)) continue;
    const headerAt = message.content.indexOf(MEMORY_RECALL_HEADER);
    if (headerAt < 0) continue;
    const lines = message.content.slice(headerAt + MEMORY_RECALL_HEADER.length).split('\n');
    for (const line of lines.slice(1)) {
      if (!line.startsWith(RECALL_LINE_PREFIX)) break;
      bodies.add(recallLineBody(line));
    }
  }
  return bodies;
}

/** Successful `memory` and `search` tool calls, each with the result text the agent read. */
function memoryToolExchanges(messages: readonly ProviderMessage[]): ToolExchange[] {
  const calls = new Map<string, { tool: string; input: Record<string, unknown> }>();
  const exchanges: ToolExchange[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'tool_use') {
        if (block.name === MEMORY_TOOL || block.name === SEARCH_TOOL) {
          calls.set(block.id, { tool: block.name, input: block.input ?? {} });
        }
      } else if (block.type === 'tool_result' && !block.is_error) {
        const call = calls.get(block.tool_use_id);
        if (call) {
          exchanges.push({ ...call, result: flattenToolResultContentToText(block.content) });
        }
      }
    }
  }
  return exchanges;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether `content` sits at `from` and is the whole entry, not the start of a longer one. */
function isWholeEntryAt(text: string, from: number, content: string): boolean {
  if (!text.startsWith(content, from)) return false;
  const rest = text.slice(from + content.length);
  return rest === '' || rest.startsWith('\n\n');
}

function shownBySearchOp(result: string, memory: RecalledMemory, content: string): boolean {
  const lead = `[${memory.key}] (score: `;
  const bodyLead = ')\n   ';
  for (let at = result.indexOf(lead); at >= 0; at = result.indexOf(lead, at + 1)) {
    const bodyAt = result.indexOf(bodyLead, at + lead.length);
    if (bodyAt < 0) return false;
    if (isWholeEntryAt(result, bodyAt + bodyLead.length, content)) return true;
  }
  return false;
}

function shownByUpdateOp(result: string, memory: RecalledMemory, content: string): boolean {
  const lead = `(id: ${memory.id})\n\n`;
  const at = result.indexOf(lead);
  return at >= 0 && isWholeEntryAt(result, at + lead.length, content);
}

function shownByCreateOp(exchange: ToolExchange, memory: RecalledMemory): boolean {
  return (
    exchange.input.content === memory.content && exchange.result.includes(`(id: ${memory.id})`)
  );
}

/** A browse line shows a preview; it counts only when the preview is the whole memory. */
function shownByBrowseOp(result: string, memory: RecalledMemory, content: string): boolean {
  return memory.key !== null && result.split('\n').includes(`[${memory.key}] ${oneLine(content)}`);
}

/** A `search` hit names the memory by id and ends with a one-line preview of it. */
function shownBySearchTool(result: string, memory: RecalledMemory, content: string): boolean {
  const preview = `  ${oneLine(content)}`;
  return result
    .split('\n\n')
    .some((hit) => hit.includes(`](${memory.id})`) && hit.split('\n').includes(preview));
}

function shownByTool(exchange: ToolExchange, memory: RecalledMemory): boolean {
  // Tool results reach the agent neutralized, so that is the text to look for.
  const content = neutralizeSystemFraming(memory.content);
  if (exchange.tool === SEARCH_TOOL) return shownBySearchTool(exchange.result, memory, content);
  switch (exchange.input.op) {
    case 'search':
      return shownBySearchOp(exchange.result, memory, content);
    case 'update':
      return shownByUpdateOp(exchange.result, memory, content);
    case 'create':
      return shownByCreateOp(exchange, memory);
    case 'browse':
      return shownByBrowseOp(exchange.result, memory, content);
    default:
      return false;
  }
}

/**
 * The recalled memories that `messages` does not already show. `messages` is
 * the payload the turn is sent with; its own ephemeral tail is ignored.
 */
export function dropRecalledMemoriesInPayload(
  memories: readonly RecalledMemory[],
  messages: readonly ProviderMessage[]
): RecalledMemory[] {
  if (memories.length === 0) return [];
  const sent = messages.filter((message) => !('ephemeral' in message && message.ephemeral));
  const recalled = earlierRecallLines(sent);
  const exchanges = memoryToolExchanges(sent);
  return memories.filter(
    (memory) =>
      !recalled.has(recallLineBody(memory.line)) &&
      !exchanges.some((exchange) => shownByTool(exchange, memory))
  );
}
