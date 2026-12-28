/**
 * Each adapter sends only the fields its API accepts, whatever was stored on
 * a block. A Gemini turn that searched the web and called a tool used to keep
 * its private `gemini` call state in the saved run, and the Anthropic adapter
 * copied it to Claude, which refuses the request:
 * `messages.N.content.0.tool_use.gemini: Extra inputs are not permitted`.
 */

jest.mock('@server/services/ProviderChatService/shared', () => {
  const actual = jest.requireActual('@server/services/ProviderChatService/shared');
  return {
    ...actual,
    pickSecret: jest.fn(async () => 'gemini-test-key'),
    logProviderPayload: jest.fn(),
  };
});

jest.mock('@server/services/ToolService', () => ({
  toGeminiTools: jest.fn(() => ({ functionDeclarations: [] })),
}));

jest.mock('@server/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { SnagletAgent } from '@server/services/AgentService';
import { chatGemini } from '@server/services/ProviderChatService/providers/gemini';
import {
  applyMessageCacheBreakpoints,
  prepareAnthropicApiMessages,
  toAnthropicBlock,
} from '@server/services/ProviderChatService/providers/anthropicMessagePrep';
import { toResponsesInputItems } from '@server/services/ProviderChatService/providers/shared/responses-api';
import { buildOpenAICompatibleChatCompletionBody } from '@server/services/ProviderChatService/providers/shared/chat-completions';
import { createToolNameSanitizer } from '@server/services/ProviderChatService/providers/shared/toolNameSanitizer';
import { readProviderReplay } from '@server/services/ProviderChatService/responsesReplay';
import type { ProviderMessage } from '@server/services/ProviderChatService/types';
import { buildProviderReplaySnapshot } from '@server/services/SocketService/handlers/chatPhases/providerReplaySnapshot';

/** Sent the way the Anthropic adapter builds a request body's messages. */
const anthropicWire = (messages: ProviderMessage[]) =>
  applyMessageCacheBreakpoints(prepareAnthropicApiMessages(messages).apiMessages, '1h');

const blocksOf = (message: { content: unknown }) =>
  message.content as Array<Record<string, unknown>>;

const context: ProviderMessage = {
  role: 'user',
  content: 'Plan my week',
  ephemeral: true,
};

/** A Gemini turn that searched (so it carries Google's state) and called a tool. */
const searchedGeminiCall: ProviderMessage = {
  role: 'assistant',
  content: [
    { type: 'text', text: 'Let me check the calendar.' },
    {
      type: 'tool_use',
      id: 'call-1',
      name: 'calendar',
      input: { op: 'list' },
      gemini: { id: 'gemini-call-1', thoughtSignature: 'opaque-signature' },
    },
  ],
  responses: {
    provider: 'google',
    model: 'gemini-3.8-flash',
    credentialId: null,
    contentHash: 'hash',
    reasoningTokens: 0,
    items: [],
  },
} as ProviderMessage;

const result: ProviderMessage = {
  role: 'user',
  content: [{ type: 'tool_result', tool_use_id: 'call-1', content: 'Two meetings.' }],
};

describe('a searched Gemini tool turn, saved and continued on Claude', () => {
  it('reaches Claude with no `gemini` field', () => {
    const snapshot = buildProviderReplaySnapshot([context, searchedGeminiCall], [result]);
    const replayed = readProviderReplay(JSON.parse(JSON.stringify(snapshot)));
    if (!replayed) throw new Error('Expected a replay snapshot');

    const sent = anthropicWire([...replayed, { role: 'user', content: 'Continue on Claude.' }]);

    const toolUse = sent
      .flatMap((m) => (Array.isArray(m.content) ? blocksOf(m) : []))
      .find((b) => b.type === 'tool_use');
    expect(toolUse).toEqual({
      type: 'tool_use',
      id: 'call-1',
      name: 'calendar',
      input: { op: 'list' },
    });
    expect(JSON.stringify(sent)).not.toContain('gemini');
  });

  it('the saved run no longer stores the Gemini call state', () => {
    const snapshot = buildProviderReplaySnapshot([context, searchedGeminiCall], [result]);
    expect(JSON.stringify(snapshot)).not.toContain('opaque-signature');
  });

  it('a thread saved before the fix (field still stored) is repaired at send time', () => {
    const sent = anthropicWire([context, searchedGeminiCall, result]);
    expect(JSON.stringify(sent)).not.toContain('gemini');
  });
});

describe('a tool_use with a field no API accepts', () => {
  const stray: ProviderMessage[] = [
    { role: 'user', content: 'Hi' },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'call-1',
          name: 'file',
          input: { path: 'a' },
          unknownExtra: 'stored by something else',
        } as never,
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'call-1',
          content: 'ok',
          unknownExtra: 'x',
        } as never,
      ],
    },
  ];

  it('Anthropic sends only type, id, name and input', () => {
    const sent = anthropicWire(stray);
    expect(blocksOf(sent[1]!)).toEqual([
      { type: 'tool_use', id: 'call-1', name: 'file', input: { path: 'a' } },
    ]);
    expect(blocksOf(sent[2]!)[0]).toEqual({
      type: 'tool_result',
      tool_use_id: 'call-1',
      content: 'ok',
      cache_control: { type: 'ephemeral', ttl: '1h' },
    });
  });

  it('OpenAI Responses sends no extra field', () => {
    const sanitizer = createToolNameSanitizer();
    const items = stray.flatMap((m) => toResponsesInputItems(m, sanitizer));
    expect(JSON.stringify(items)).not.toContain('unknownExtra');
  });

  it('chat completions sends no extra field', () => {
    const { body } = buildOpenAICompatibleChatCompletionBody({
      agent: { id: 'a', name: 'A', modelId: 'm', systemPrompt: 's' } as SnagletAgent,
      messages: stray,
    });
    expect(JSON.stringify(body)).not.toContain('unknownExtra');
  });

  it('Gemini sends no extra field', async () => {
    const enc = new TextEncoder();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const done = {
              candidates: [
                { content: { parts: [{ text: 'ok' }], role: 'model' }, finishReason: 'STOP' },
              ],
            };
            controller.enqueue(enc.encode(`data: ${JSON.stringify(done)}\r\n\r\n`));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } }
      )
    );
    try {
      await chatGemini(
        {
          id: 'a',
          name: 'A',
          provider: 'gemini',
          modelId: 'gemini-3.8-flash',
          systemPrompt: 's',
        } as unknown as SnagletAgent,
        stray,
        () => undefined
      );
      const posted = String((fetchSpy.mock.calls[0]?.[1] as RequestInit).body);
      expect(posted).not.toContain('unknownExtra');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('toAnthropicBlock keeps what Claude accepts', () => {
  it('keeps a thinking signature and a text block’s citations byte for byte', () => {
    const thinking = { type: 'thinking', thinking: 'why', signature: 'sig==' };
    const cited = {
      type: 'text',
      text: 'Lisbon',
      citations: [{ type: 'web_search_result_location', url: 'https://x', title: 'X' }],
    };
    expect(toAnthropicBlock(thinking)).toEqual(thinking);
    expect(toAnthropicBlock({ type: 'redacted_thinking', data: 'd' })).toEqual({
      type: 'redacted_thinking',
      data: 'd',
    });
    expect(toAnthropicBlock(cited)).toEqual(cited);
  });

  it('passes Anthropic’s hosted search blocks through, without cache_control', () => {
    const request = {
      type: 'server_tool_use',
      id: 'srvtoolu_1',
      name: 'web_search',
      input: { query: 'lisbon' },
      cache_control: { type: 'ephemeral' },
    };
    const found = {
      type: 'web_search_tool_result',
      tool_use_id: 'srvtoolu_1',
      content: [{ type: 'web_search_result', url: 'https://x', encrypted_content: 'e' }],
    };
    const { cache_control: _c, ...requestWire } = request;
    expect(toAnthropicBlock(request)).toEqual(requestWire);
    expect(toAnthropicBlock(found)).toEqual(found);
  });

  it('keeps is_error and image parts on a tool result, and drops unknown block types', () => {
    expect(
      toAnthropicBlock({
        type: 'tool_result',
        tool_use_id: 't',
        is_error: true,
        content: [
          { type: 'text', text: 'see', extra: 1 },
          { type: 'image', source: { type: 'url', url: 'https://i' } },
        ],
      })
    ).toEqual({
      type: 'tool_result',
      tool_use_id: 't',
      is_error: true,
      content: [
        { type: 'text', text: 'see' },
        { type: 'image', source: { type: 'url', url: 'https://i' } },
      ],
    });
    expect(toAnthropicBlock({ type: 'gemini_only_part', data: 1 })).toBeNull();
  });
});
