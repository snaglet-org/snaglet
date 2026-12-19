import type { ProviderMessage } from '@server/services/ProviderChatService/types';

const isThinking = (block: { type: string }): boolean =>
  block.type === 'thinking' || block.type === 'redacted_thinking';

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
      const anthropic = message.role === 'assistant' && message.responses?.provider === 'anthropic';
      if (message.role === 'assistant' && message.responses && anthropic) {
        // Thinking signatures are valid only within the run that produced them.
        message.responses.items = message.responses.items.filter((item) => !isThinking(item));
      }
      if (message.role === 'assistant' && (!message.responses || anthropic)) {
        // Other protocols have no persisted provenance for opaque signatures.
        message.content = message.content.filter((block) => !isThinking(block));
        for (const block of message.content) {
          if (block.type === 'tool_use') delete block.gemini;
        }
        if (message.content.length === 0) return [];
      }
      // JSONB key ordering must not change the argument strings sent on replay.
      const stored = {
        ...message,
        content: '',
        serializedContent: JSON.stringify(message.content),
      };
      if (!anthropic || !message.responses) return [stored];
      const { items, ...state } = message.responses;
      return [{ ...stored, responses: { ...state, serializedItems: JSON.stringify(items) } }];
    }
    if (message.role === 'assistant' && !message.responses && !message.content) return [];
    return [message];
  });
}
