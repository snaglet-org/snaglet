import { isThinkingBlock } from '@server/services/ProviderChatService/types';
import type { ProviderMessage } from '@server/services/ProviderChatService/types';

/** Save the run's private context and exchanges without reconstructing tool IDs or results. */
export function buildProviderReplaySnapshot(
  messages: ProviderMessage[],
  tail: ProviderMessage[]
): unknown[] | undefined {
  let start = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if ('ephemeral' in message && message.ephemeral) {
      start = i;
      break;
    }
  }
  if (start < 0) return undefined;
  return [...messages.slice(start), ...tail].flatMap((original): unknown[] => {
    const message = structuredClone(original);
    if ('ephemeral' in message) message.ephemeral = false;
    if (Array.isArray(message.content)) {
      const native =
        message.role === 'assistant' && message.responses?.provider === 'anthropic'
          ? message.responses
          : undefined;
      // Thinking signatures are valid only within the run that produced them.
      if (native) native.items = native.items.filter((item) => !isThinkingBlock(item));
      if (message.role === 'assistant') {
        // A Gemini call's state is valid only within the run that produced it,
        // whatever provider state the turn carries; stored history stays neutral.
        for (const block of message.content) {
          if (block.type === 'tool_use') delete block.gemini;
        }
      }
      if (message.role === 'assistant' && (!message.responses || native)) {
        // Other protocols have no persisted provenance for opaque signatures.
        message.content = message.content.filter((block) => !isThinkingBlock(block));
        if (message.content.length === 0) return [];
      }
      // JSONB key ordering must not change the argument strings sent on replay.
      const stored = {
        ...message,
        content: '',
        serializedContent: JSON.stringify(message.content),
      };
      if (!native) return [stored];
      const { items, ...state } = native;
      return [{ ...stored, responses: { ...state, serializedItems: JSON.stringify(items) } }];
    }
    if (message.role === 'assistant' && !message.responses && !message.content) return [];
    return [message];
  });
}
