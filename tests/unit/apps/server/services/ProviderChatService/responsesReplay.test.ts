jest.mock('@server/config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('@snaglet/db/tables/models', () => ({
  Models: { findByProviderAndModelId: jest.fn(async () => ({ supportsReasoning: true })) },
}));
jest.mock('@server/services/ProviderChatService/shared', () => ({
  logProviderPayload: jest.fn(),
  parseToolInputJson: (value: string) => JSON.parse(value),
}));

import type { SnagletAgent } from '@snaglet/shared/types';
import type {
  ProviderMessage,
  ResponsesOutputItem,
} from '@server/services/ProviderChatService/types';
import { Models } from '@snaglet/db/tables/models';
import {
  callResponsesEndpoint,
  collectResponsesSSE,
  toResponsesInputItems,
} from '@server/services/ProviderChatService/providers/shared/responses-api';
import { createToolNameSanitizer } from '@server/services/ProviderChatService/providers/shared/toolNameSanitizer';
import {
  responseContentHash,
  stripResponsesState,
} from '@server/services/ProviderChatService/responsesReplay';
import { buildAssistantContentBlocks } from '@server/services/SocketService/handlers/chatPhases/promptBuilder';
import { renderRunForAgent } from '@server/services/SocketService/handlers/chatPhases/replayAssembly';

const items: ResponsesOutputItem[] = [
  {
    type: 'reasoning',
    id: 'rs_test',
    summary: [{ type: 'summary_text', text: 'Plan' }],
    encrypted_content: 'opaque-test-state',
  },
  {
    type: 'message',
    id: 'msg_test',
    role: 'assistant',
    phase: 'commentary',
    status: 'completed',
    content: [{ type: 'output_text', text: 'Reading', annotations: [] }],
  },
  {
    type: 'function_call',
    id: 'fc_test',
    call_id: 'call_test',
    name: 'file',
    arguments: '{ "op": "read", "path": "/test.txt" }',
    status: 'completed',
  },
];
const agent = {
  id: 'test-agent',
  provider: 'openai',
  modelId: 'future-model',
  credentialId: 'test-credential',
  systemPrompt: 'Help',
} as SnagletAgent;
const source = { provider: 'openai', model: 'future-model', credentialId: 'test-credential' };
function stream(events: Record<string, unknown>[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))
      );
      controller.close();
    },
  });
}
const terminal = (type = 'response.completed') => ({
  type,
  response: {
    output: items,
    usage: {
      input_tokens: 5000,
      input_tokens_details: { cached_tokens: 4000 },
      output_tokens: 100,
      output_tokens_details: { reasoning_tokens: 30 },
    },
    ...(type === 'response.incomplete'
      ? { incomplete_details: { reason: 'max_output_tokens' } }
      : {}),
  },
});
afterEach(() => {
  jest.restoreAllMocks();
});

it.each(['response.completed', 'response.done', 'response.incomplete'])(
  'captures ordered complete items on %s without leaking ciphertext into thinking',
  async (type) => {
    const thinking = jest.fn();
    const result = await collectResponsesSSE(
      stream([
        { type: 'response.reasoning.encrypted_content.delta', delta: 'opaque-test-state' },
        { type: 'response.reasoning_summary_text.delta', delta: 'Plan' },
        terminal(type),
      ]),
      undefined,
      thinking
    );
    expect(result.outputItems).toEqual(items);
    expect(result.text).toBe('Reading');
    expect(result.reasoningTokens).toBe(30);
    expect(result.thinkingContent).toBe('Plan');
    expect(thinking).toHaveBeenCalledTimes(1);
    expect(result.stopReason).toBe(
      type === 'response.incomplete' ? 'max_output_tokens' : 'tool_use'
    );
  }
);

it('keeps streamed done items in output order when terminal output is absent', async () => {
  const result = await collectResponsesSSE(
    stream([
      { type: 'response.output_item.done', output_index: 2, item: items[2] },
      { type: 'response.output_item.done', output_index: 0, item: items[0] },
      { type: 'response.output_item.done', output_index: 1, item: items[1] },
      {
        type: 'response.incomplete',
        response: { incomplete_details: { reason: 'max_output_tokens' } },
      },
    ])
  );
  expect(result.outputItems).toEqual(items);
});

it('does not execute or replay truncated calls when a done event follows an incomplete response', async () => {
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(
      stream([
        {
          type: 'response.output_item.done',
          output_index: 0,
          item: {
            type: 'function_call',
            id: 'fc_test',
            call_id: 'call_test',
            name: 'file',
            arguments: '{"op":"re',
          },
        },
        {
          type: 'response.incomplete',
          response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
        },
        { type: 'response.done', response: { status: 'incomplete' } },
      ])
    )
  );
  const result = await callResponsesEndpoint({
    url: 'https://provider.example/responses',
    headers: {},
    agent,
    messages: [],
    providerLabel: 'openai',
    preserveReasoning: true,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.stopReason).toBe('max_output_tokens');
  expect(result.toolCalls).toBeUndefined();
  expect(result.responses).toBeUndefined();
});

it('returns encrypted reasoning and exact arguments on the next call', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(stream([terminal()])));
  const first = await callResponsesEndpoint({
    url: 'https://provider.example/responses',
    headers: {},
    agent,
    messages: [],
    providerLabel: 'openai',
    preserveReasoning: true,
    respectMaxOutputTokens: true,
    options: { maxOutputTokens: 1000 },
  });
  const message: ProviderMessage = {
    role: 'assistant',
    content: buildAssistantContentBlocks(first),
    responses: first.responses,
  };
  expect(first.responses).toMatchObject({ ...source, reasoningTokens: 30 });
  expect(toResponsesInputItems(message, createToolNameSanitizer(), source)).toEqual(items);
  await callResponsesEndpoint({
    url: 'https://provider.example/responses',
    headers: {},
    agent,
    messages: [message],
    providerLabel: 'openai',
    preserveReasoning: true,
  });
  const calls = (global.fetch as jest.Mock).mock.calls;
  const before = JSON.parse(calls[0][1].body);
  const after = JSON.parse(calls[1][1].body);
  expect(before).toMatchObject({
    store: false,
    include: ['reasoning.encrypted_content'],
    max_output_tokens: 1000,
    reasoning: { summary: 'auto' },
  });
  expect(after.input).toEqual(items);
});

function replayMessage(): ProviderMessage {
  const content = [
    { type: 'text' as const, text: 'Reading' },
    {
      type: 'tool_use' as const,
      id: 'call_test',
      name: 'file',
      input: { op: 'read', path: '/test.txt' },
    },
  ];
  return {
    role: 'assistant',
    content,
    responses: { ...source, contentHash: responseContentHash(content), items, reasoningTokens: 30 },
  };
}

it.each([
  { ...source, provider: 'codex' },
  { ...source, model: 'different-model' },
  { ...source, credentialId: 'different-credential' },
])('drops opaque state after a source switch: %j', (other) => {
  const converted = toResponsesInputItems(replayMessage(), createToolNameSanitizer(), other);
  expect(converted.some((item) => item.type === 'reasoning')).toBe(false);
  expect(converted.some((item) => item.type === 'function_call')).toBe(true);
});

it('drops stale native output when assistant text is rewritten', () => {
  const message = replayMessage();
  message.content = 'Rewritten';
  expect(toResponsesInputItems(message, createToolNameSanitizer(), source)).toEqual([
    { role: 'assistant', content: [{ type: 'output_text', text: 'Rewritten' }] },
  ]);
});

it('keeps native state after JSONB reorders object keys', () => {
  const message = replayMessage();
  const reorder = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(reorder);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([key, nested]) => [key, reorder(nested)])
      );
    return value;
  };
  const reloaded = reorder(message) as ProviderMessage;
  expect(toResponsesInputItems(reloaded, createToolNameSanitizer(), source)).toEqual(items);
});

it('replays private state only for its owner and drops it when over the replay cap', () => {
  const snapshot: ProviderMessage[] = [
    { role: 'user', content: 'Original context' },
    replayMessage(),
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'call_test', content: 'result' }],
    },
  ];
  const options = { status: 'completed', providerReplay: snapshot };
  expect(renderRunForAgent('owner', 'owner', [], [], options)).toEqual(snapshot);
  expect(renderRunForAgent('peer', 'owner', [], [], options)).toEqual([]);
  expect(renderRunForAgent('owner', 'owner', [], [], { ...options, runTokenCap: 1 })).toEqual([]);
  expect(renderRunForAgent('owner', 'owner', [], [], { ...options, status: 'failed' })).not.toEqual(
    snapshot
  );
  const dropped = structuredClone(snapshot);
  stripResponsesState(dropped);
  expect(JSON.stringify(dropped)).not.toContain('opaque-test-state');
  expect(JSON.stringify(snapshot)).toContain('opaque-test-state');
});

it('does not request reasoning summaries for non-reasoning models', async () => {
  (Models.findByProviderAndModelId as jest.Mock).mockResolvedValueOnce({
    supportsReasoning: false,
  });
  const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(stream([terminal()])));
  await callResponsesEndpoint({
    url: 'https://provider.example/responses',
    headers: {},
    agent,
    messages: [],
    providerLabel: 'openai',
    preserveReasoning: true,
  });
  expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).not.toHaveProperty('reasoning');
});
