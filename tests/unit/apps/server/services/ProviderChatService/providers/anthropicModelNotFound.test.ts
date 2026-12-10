/**
 * A 404 `not_found_error` for the model means this credential cannot run it:
 * chatAnthropic records that on the model row (plan_blocked, source chat, row
 * left as it was) so helpers stop being offered it, and fails the turn with a
 * clear message. Transient failures (429) and other errors record nothing.
 */
jest.mock('@server/services/ProviderChatService/shared', () => {
  const actual = jest.requireActual('@server/services/ProviderChatService/shared');
  return {
    ...actual,
    pickSecret: jest.fn(async () => 'sk-ant-api03-test'),
    pickCredentialId: jest.fn(async () => null),
    logProviderPayload: jest.fn(),
  };
});
jest.mock('@server/services/ToolService', () => ({ toAnthropicTools: jest.fn(() => []) }));
jest.mock('@server/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('@server/services/ClaudeCodeAuthService/recovery', () => ({
  CLAUDE_CODE_REAUTH_MESSAGE: 'Claude Code login has expired or been revoked.',
  resolveClaudeCodeSecret: async (secret: string) => secret,
  recoverClaudeCodeToken: jest.fn(),
  isClaudeCodeTokenKnownBad: () => false,
  markClaudeCodeTokenRejected: jest.fn(),
}));
const mockFind = jest.fn();
const mockSetEntitlement = jest.fn(async () => undefined);
jest.mock('@snaglet/db/tables/models', () => ({
  Models: {
    findByProviderAndModelId: (...a: unknown[]) => mockFind(...a),
    setEntitlement: (...a: unknown[]) => mockSetEntitlement(...a),
  },
}));

import type { SnagletAgent } from '@server/services/AgentService';
import { chatAnthropic } from '@server/services/ProviderChatService/providers/anthropic';

const agent = {
  id: 'agent-1',
  name: 'Test Agent',
  provider: 'anthropic',
  modelId: 'test-model-old',
  systemPrompt: 'be helpful',
} as unknown as SnagletAgent;

function errorResponse(status: number, type: string, message: string): Response {
  return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function okStream(text: string): Response {
  const enc = new TextEncoder();
  const events = [
    { type: 'message_start', message: { usage: { input_tokens: 1 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const ev of events)
        controller.enqueue(enc.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFind.mockResolvedValue({ id: 'row-old', modelId: 'test-model-old', isActive: true });
});
afterEach(() => jest.restoreAllMocks());

describe('chatAnthropic model not found', () => {
  test('records the model as unavailable for this account and explains the failure', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(errorResponse(404, 'not_found_error', 'model: test-model-old'));

    await expect(chatAnthropic(agent, [{ role: 'user', content: 'hi' }])).rejects.toThrow(
      /`test-model-old` is not available to this Anthropic account/
    );
    expect(mockFind).toHaveBeenCalledWith('anthropic', 'test-model-old');
    // Kept as it was (active, pinnable): the verdict is for this account, not a retirement.
    expect(mockSetEntitlement).toHaveBeenCalledWith(
      'row-old',
      expect.objectContaining({
        status: 'plan_blocked',
        source: 'chat',
        reason: expect.stringContaining('not_found_error'),
      }),
      true
    );
  });

  test('records nothing for a rate limit that clears on retry', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(errorResponse(429, 'rate_limit_error', 'Too many requests'))
      .mockResolvedValueOnce(okStream('hi'));

    const result = await chatAnthropic(agent, [{ role: 'user', content: 'hi' }]);
    expect(result.reply).toBe('hi');
    expect(mockSetEntitlement).not.toHaveBeenCalled();
  });

  test('records nothing for an error that does not name the model', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(errorResponse(404, 'not_found_error', 'file not found'));

    await expect(chatAnthropic(agent, [{ role: 'user', content: 'hi' }])).rejects.toThrow(
      /file not found/
    );
    expect(mockSetEntitlement).not.toHaveBeenCalled();
  });

  test('records nothing for a request error', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(errorResponse(400, 'invalid_request_error', 'model: bad parameter'));

    await expect(chatAnthropic(agent, [{ role: 'user', content: 'hi' }])).rejects.toThrow(
      /bad parameter/
    );
    expect(mockSetEntitlement).not.toHaveBeenCalled();
  });
});
