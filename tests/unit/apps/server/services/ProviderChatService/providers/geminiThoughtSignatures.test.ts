/**
 * Gemini thought signatures. Gemini 3 and later return a `thoughtSignature`
 * on a function call part and refuse the next request (HTTP 400) unless that
 * part goes back with it. These pin that the signature and the call id are
 * read from the stream, returned on the same parts, and that a function call
 * Gemini did not produce in this run gets Google's documented placeholder.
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
import type {
  AssistantTurnBlock,
  ProviderMessage,
} from '@server/services/ProviderChatService/types';
import { buildAssistantContentBlocks } from '@server/services/SocketService/handlers/chatPhases/promptBuilder';

const agent = {
  id: 'agent-1',
  name: 'Test Agent',
  provider: 'gemini',
  modelId: 'gemini-3.6-flash',
  systemPrompt: 'be helpful',
} as unknown as SnagletAgent;

const PLACEHOLDER = 'skip_thought_signature_validator';

/** Gemini's stream uses CRLF line endings. */
function sseResponse(events: Array<Record<string, unknown>>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\r\n\r\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

const finalEvent = {
  candidates: [{ content: { parts: [{ text: '' }], role: 'model' }, finishReason: 'STOP' }],
};

type Part = Record<string, unknown>;
type Content = { role: string; parts: Part[] };

/** Send `messages` and return the `contents` of the posted request. */
async function postedContents(messages: ProviderMessage[]): Promise<Content[]> {
  const fetchSpy = jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(sseResponse([{ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }]));
  await chatGemini(agent, messages);
  const body = JSON.parse(String((fetchSpy.mock.calls[0]?.[1] as RequestInit).body));
  return body.contents as Content[];
}

const toolResult = (toolUseId: string, content: string): ProviderMessage => ({
  role: 'user',
  content: [{ type: 'tool_result', tool_use_id: toolUseId, content }],
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('chatGemini reading function calls from the stream', () => {
  test('keeps the thought signature and call id of a function call', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      sseResponse([
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: { name: 'search', args: { query: 'onboarding' }, id: 'call_1' },
                    thoughtSignature: 'sig-A',
                  },
                ],
                role: 'model',
              },
            },
          ],
        },
        finalEvent,
      ])
    );

    const result = await chatGemini(agent, [{ role: 'user', content: 'find it' }]);

    expect(result.stopReason).toBe('tool_use');
    expect(result.toolCalls).toHaveLength(1);
    const callId = result.toolCalls![0]!.id;
    expect(result.assistantContent).toEqual([
      {
        type: 'tool_use',
        id: callId,
        name: 'search',
        input: { query: 'onboarding' },
        gemini: { id: 'call_1', thoughtSignature: 'sig-A' },
      },
    ]);
  });

  test('parallel calls: only the first carries a signature, text comes first', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      sseResponse([
        { candidates: [{ content: { parts: [{ text: 'Looking.' }] } }] },
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: { name: 'search', args: { q: 'a' }, id: 'c1' },
                    thoughtSignature: 'sig-A',
                  },
                  { functionCall: { name: 'read', args: { q: 'b' }, id: 'c2' } },
                ],
              },
            },
          ],
        },
        finalEvent,
      ])
    );

    const result = await chatGemini(agent, [{ role: 'user', content: 'find it' }]);

    expect(result.reply).toBe('Looking.');
    expect(result.assistantContent).toEqual([
      { type: 'text', text: 'Looking.' },
      expect.objectContaining({ name: 'search', gemini: { id: 'c1', thoughtSignature: 'sig-A' } }),
      expect.objectContaining({ name: 'read', gemini: { id: 'c2' } }),
    ]);
  });

  test('a model that returns no signature and no id still marks the call as its own', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      sseResponse([
        {
          candidates: [{ content: { parts: [{ functionCall: { name: 'search', args: {} } }] } }],
        },
      ])
    );

    const result = await chatGemini(agent, [{ role: 'user', content: 'find it' }]);

    expect(result.assistantContent).toEqual([
      expect.objectContaining({ type: 'tool_use', name: 'search', gemini: {} }),
    ]);
  });

  test('a plain text reply returns no turn blocks', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        sseResponse([{ candidates: [{ content: { parts: [{ text: 'hello' }] } }] }, finalEvent])
      );

    const result = await chatGemini(agent, [{ role: 'user', content: 'hi' }]);

    expect(result.reply).toBe('hello');
    expect(result.assistantContent).toBeUndefined();
  });

  test('counts thinking tokens as output and reports them', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      sseResponse([
        {
          candidates: [{ content: { parts: [{ text: 'hello' }] }, finishReason: 'STOP' }],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 12,
            thoughtsTokenCount: 45,
          },
        },
      ])
    );

    const result = await chatGemini(agent, [{ role: 'user', content: 'hi' }]);

    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 57,
      thinkingTokens: 45,
      cacheReadTokens: undefined,
    });
  });
});

describe('chatGemini sending function calls back', () => {
  test('the tool loop returns the signature and id on the part they arrived on', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      sseResponse([
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: { name: 'search', args: { q: 'a' }, id: 'c1' },
                    thoughtSignature: 'sig-A',
                  },
                  { functionCall: { name: 'read', args: { q: 'b' }, id: 'c2' } },
                ],
              },
            },
          ],
        },
        finalEvent,
      ])
    );
    const first = await chatGemini(agent, [{ role: 'user', content: 'find it' }]);
    jest.restoreAllMocks();
    const [searchCall, readCall] = first.toolCalls!;

    // What the turn loop appends after a tool turn.
    const contents = await postedContents([
      { role: 'user', content: 'find it' },
      { role: 'assistant', content: buildAssistantContentBlocks(first) },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: searchCall!.id, content: 'found a' },
          { type: 'tool_result', tool_use_id: readCall!.id, content: 'read b' },
        ],
      },
    ]);

    expect(contents[1]).toEqual({
      role: 'model',
      parts: [
        { functionCall: { name: 'search', args: { q: 'a' }, id: 'c1' }, thoughtSignature: 'sig-A' },
        { functionCall: { name: 'read', args: { q: 'b' }, id: 'c2' } },
      ],
    });
    expect(contents[2]).toEqual({
      role: 'user',
      parts: [
        { functionResponse: { name: 'search', id: 'c1', response: { content: 'found a' } } },
        { functionResponse: { name: 'read', id: 'c2', response: { content: 'read b' } } },
      ],
    });
  });

  test('a call the model made without a signature goes back with nothing added', async () => {
    const turn: AssistantTurnBlock[] = [
      { type: 'tool_use', id: 't1', name: 'search', input: { q: 'a' }, gemini: {} },
    ];

    const contents = await postedContents([
      { role: 'user', content: 'find it' },
      { role: 'assistant', content: turn },
      toolResult('t1', 'found a'),
    ]);

    expect(contents[1]!.parts).toEqual([{ functionCall: { name: 'search', args: { q: 'a' } } }]);
    expect(contents[2]!.parts).toEqual([
      { functionResponse: { name: 'search', response: { content: 'found a' } } },
    ]);
  });

  test('history without signatures gets the placeholder on the first call of each step', async () => {
    // Replayed from the database, or made by another provider: no Gemini state.
    const contents = await postedContents([
      { role: 'user', content: 'find it' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Looking.' },
          { type: 'tool_use', id: 'row-1', name: 'search', input: { q: 'a' } },
          { type: 'tool_use', id: 'row-2', name: 'read', input: { q: 'b' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'row-1', content: 'found a' },
          { type: 'tool_result', tool_use_id: 'row-2', content: 'read b' },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'row-3', name: 'search', input: { q: 'c' } }],
      },
      toolResult('row-3', 'found c'),
    ]);

    expect(contents[1]!.parts).toEqual([
      { text: 'Looking.' },
      { functionCall: { name: 'search', args: { q: 'a' } }, thoughtSignature: PLACEHOLDER },
      { functionCall: { name: 'read', args: { q: 'b' } } },
    ]);
    expect(contents[2]!.parts).toEqual([
      { functionResponse: { name: 'search', response: { content: 'found a' } } },
      { functionResponse: { name: 'read', response: { content: 'read b' } } },
    ]);
    expect(contents[3]!.parts).toEqual([
      { functionCall: { name: 'search', args: { q: 'c' } }, thoughtSignature: PLACEHOLDER },
    ]);
  });

  test('a tool result with no matching call keeps its id as the name', async () => {
    const contents = await postedContents([
      { role: 'user', content: 'find it' },
      toolResult('orphan-1', 'found a'),
    ]);

    expect(contents[1]!.parts).toEqual([
      { functionResponse: { name: 'orphan-1', response: { content: 'found a' } } },
    ]);
  });
});
