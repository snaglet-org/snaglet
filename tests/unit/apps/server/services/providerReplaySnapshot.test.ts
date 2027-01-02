import type { ProviderMessage } from '@server/services/ProviderChatService/types';
import {
  readProviderReplay,
  responseContentHash,
} from '@server/services/ProviderChatService/responsesReplay';
import { buildProviderReplaySnapshot } from '@server/services/SocketService/handlers/chatPhases/providerReplaySnapshot';
import { renderRunForAgent } from '@server/services/SocketService/handlers/chatPhases/replayAssembly';
import { buildOpenAICompatibleChatCompletionBody } from '@server/services/ProviderChatService/providers/shared/chat-completions';
import type { SnagletAgent } from '@snaglet/shared/types';

function reorderKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reorderKeys);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, reorderKeys(nested)])
    );
  return value;
}

const context: ProviderMessage = {
  role: 'user',
  content: '[turn context] original coordinates and scope',
  ephemeral: true,
};
const call: ProviderMessage = {
  role: 'assistant',
  content: [
    { type: 'text', text: 'Reading.' },
    {
      type: 'tool_use',
      id: 'live-call-id',
      name: 'file',
      input: { path: '/test.txt', op: 'read', options: { z: 1, a: 2 } },
    },
  ],
};
const result: ProviderMessage = {
  role: 'user',
  content: [
    { type: 'tool_result', tool_use_id: 'live-call-id', content: 'Exact original output\n' },
  ],
};

it('replays a completed non-Responses run with its original context, IDs, and argument strings', () => {
  const messages: ProviderMessage[] = [
    { role: 'user', content: 'Earlier history and trigger' },
    context,
    call,
    result,
  ];
  const tail: ProviderMessage[] = [{ role: 'assistant', content: 'Done.' }];
  const snapshot = buildProviderReplaySnapshot(messages, tail);
  const decoded = readProviderReplay(reorderKeys(snapshot));
  expect(decoded).toEqual([{ ...context, ephemeral: false }, call, result, ...tail]);
  if (!decoded) throw new Error('Expected a replay snapshot');
  const replay = renderRunForAgent('owner', 'owner', [], [], {
    status: 'completed',
    providerReplay: decoded,
  });
  const agent = {
    provider: 'copilot',
    modelId: 'test-model',
    systemPrompt: 'Help',
  } as SnagletAgent;
  const wire = (input: ProviderMessage[]) =>
    buildOpenAICompatibleChatCompletionBody({ agent, messages: input }).body.messages;
  expect(JSON.stringify(wire(replay))).toBe(
    JSON.stringify(wire([{ ...context, ephemeral: false }, call, result, ...tail]))
  );
  expect(context.ephemeral).toBe(true);
  expect(
    renderRunForAgent('peer', 'owner', [], [], { status: 'completed', providerReplay: decoded })
  ).toEqual([]);
  expect(
    renderRunForAgent('owner', 'owner', [], [], {
      status: 'completed',
      providerReplay: decoded,
      runTokenCap: 1,
    })
  ).toEqual([]);
});

it('does not carry unbound thinking or Gemini signatures into generic persisted replay', () => {
  const signed: ProviderMessage = {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'Private reasoning', signature: 'private-signature' },
      { type: 'redacted_thinking', data: 'private-redaction' },
      {
        type: 'tool_use',
        id: 'call',
        name: 'file',
        input: {},
        gemini: { thoughtSignature: 'private-gemini' },
      },
    ],
  };
  const snapshot = buildProviderReplaySnapshot([context], [signed]);
  expect(readProviderReplay(snapshot)?.[1].content).toEqual([
    { type: 'tool_use', id: 'call', name: 'file', input: {} },
  ]);
  expect(JSON.stringify(signed)).toContain('private-signature');
  expect(JSON.stringify(snapshot)).not.toContain('private-');
});

it('keeps the current run only and preserves image results', () => {
  const imageResult: ProviderMessage = {
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: 'live-call-id',
        content: [
          { type: 'text', text: 'An image' },
          { type: 'image', source: { type: 'url', url: 'https://example.com/test.png' } },
        ],
      },
    ],
  };
  const current = { ...context, content: 'Current context' };
  const snapshot = buildProviderReplaySnapshot(
    [context, call, result, current, call],
    [imageResult]
  );
  expect(readProviderReplay(snapshot)).toEqual([
    { ...current, ephemeral: false },
    call,
    imageResult,
  ]);
  expect(buildProviderReplaySnapshot([call, result], [])).toBeUndefined();
});

it('omits assistant turns left empty after dropping unbound reasoning', () => {
  const snapshot = buildProviderReplaySnapshot(
    [context],
    [
      { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'private' }] },
      { role: 'assistant', content: '' },
    ]
  );
  expect(readProviderReplay(snapshot)).toEqual([{ ...context, ephemeral: false }]);
});

it('retains provenance-bound Responses items through encoded storage', () => {
  const response: ProviderMessage = {
    ...call,
    responses: {
      provider: 'openai',
      model: 'test-model',
      credentialId: 'test-credential',
      contentHash: responseContentHash(call.content),
      reasoningTokens: 12,
      items: [{ type: 'reasoning', encrypted_content: 'opaque-test-state', summary: [] }],
    },
  };
  const snapshot = buildProviderReplaySnapshot([context], [response]);
  expect(readProviderReplay(reorderKeys(snapshot))?.[1]).toEqual(response);
});

it('rejects malformed encoded content and still accepts existing snapshots', () => {
  expect(readProviderReplay([{ ...context, serializedContent: 'invalid json' }])).toBeUndefined();
  expect(readProviderReplay([{ ...context, serializedContent: 'null' }])).toBeUndefined();
  expect(readProviderReplay([call, result])).toEqual([call, result]);
});
