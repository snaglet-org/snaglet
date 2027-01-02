/**
 * Recalled memories at the provider boundary. Drives the real
 * `prepareModelAttemptContext` and inspects `agentMessages`, the array that
 * becomes the provider request: a recalled memory the replayed history already
 * shows stays out of the turn-context tail, the header goes with the last one,
 * a memory whose earlier appearance is gone from the payload finally sent comes
 * back, and only the tail ever changes. Only DB-bound collaborators are mocked.
 */

const replayMessagesMock = jest.fn();

jest.mock('@server/services/vision/VisionThreadService', () => ({
  visionThreadService: { accessDeltaFor: () => null, accessCandidateFrom: () => null },
}));
jest.mock('@snaglet/db/tables/threads', () => ({ Threads: { findById: jest.fn() } }));
jest.mock('@snaglet/db/tables/models', () => ({ Models: { findByProviderAndModelId: jest.fn() } }));
jest.mock('@server/services/AgentToolResolver', () => ({
  resolveAgentTools: jest.fn(),
  resolveAgentToolsForExecution: jest.fn(),
  selectAdvertisedAgentTools: () => [],
}));
jest.mock('@server/services/contextWindow/budget', () => ({
  resolveContextBudget: async () => ({ maxInputTokens: 100_000, cacheTtl: '1h' }),
}));
jest.mock('@server/services/contextWindow/compression', () => ({
  findCurrentRunBoundary: (messages: unknown[]) => messages.length,
}));
jest.mock('@server/services/settings', () => ({
  settingsService: { read: async () => 12 },
}));
jest.mock('@server/services/settings/categories/budget', () => ({ budgetSettings: {} }));
jest.mock('@server/services/settings/categories/tool', () => ({
  toolSettings: { maxIterations: {} },
}));
jest.mock('@server/services/SocketService/handlers/chatPhases/replayLoader', () => ({
  buildReplayPayload: async () => ({ messages: replayMessagesMock(), watermark: null }),
}));
jest.mock('@server/services/SocketService/handlers/chatPhases/buildPriorRunHint', () => ({
  buildPriorRunHint: async () => null,
}));
jest.mock('@server/services/SystemPromptComposer/expandPromptIncludes', () => ({
  expandPromptIncludes: async (s: string) => s,
}));
jest.mock('@server/services/ToolService/ToolFormatService', () => ({
  measureAnthropicToolCatalog: () => ({ toolCount: 0, serializedBytes: 0, estimatedTokens: 0 }),
}));
jest.mock('@server/services/SocketService/voiceSession/voiceSessionRegistry', () => ({
  isThreadVoiceActive: () => false,
}));

import { prepareModelAttemptContext } from '@server/services/SocketService/handlers/chatPhases/contextAssembly';
import { buildTurnContextMessage } from '@server/services/SystemPromptComposer/composeTurnContextTail';
import {
  MEMORY_RECALL_HEADER,
  renderMemoryRecallSegment,
  type RecalledMemory,
} from '@server/services/summary/memoryRecallSegment';

const THREAD_ID = 'thread-recall-1';
const AGENT_ID = 'test-agent-a';
const COORDINATES = '**Your current coordinates:**\n- Thread: `demo`';

const handoff: RecalledMemory = {
  id: 'memory-1111111111111-aaaaaaaaa',
  content: 'Hand finished pull requests to the reviewer.',
  line: '· Hand finished pull requests to the reviewer. (id: memory-1111111111111-aaaaaaaaa, Test Agent, 3d ago)',
};
const checks: RecalledMemory = {
  id: 'memory-2222222222222-bbbbbbbbb',
  content: 'Run the checks before pushing.',
  line: '· Run the checks before pushing. (id: memory-2222222222222-bbbbbbbbb, Test Agent, today)',
};

/** An earlier finished run as replay sends it: its tail with the ephemeral flag cleared. */
function earlierRun(memories: RecalledMemory[]) {
  const tail = buildTurnContextMessage([COORDINATES, renderMemoryRecallSegment(memories)]);
  return [
    { role: 'user', content: 'how do we hand off pull requests?' },
    { ...tail, ephemeral: false },
    { role: 'assistant', content: 'To the reviewer.' },
  ];
}

async function attempt(recalledMemories: RecalledMemory[] | undefined) {
  return prepareModelAttemptContext({
    deps: {
      session: { threadId: THREAD_ID },
      threadId: THREAD_ID,
      participantAgentIds: [AGENT_ID],
      agentNameMap: new Map([[AGENT_ID, 'Test Agent']]),
      dispatchMode: 'direct',
    },
    agent: { id: AGENT_ID, name: 'Test Agent' },
    runtimeAgent: { id: AGENT_ID, name: 'Test Agent' },
    agentTools: [],
    executionTools: [],
    toolAccess: { mode: 'all', allowList: null, denyList: null },
    turnContextData: COORDINATES,
    recalledMemories,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

const tailOf = (messages: unknown[]): string => {
  const tail = (messages as Array<{ content: unknown; ephemeral?: boolean }>).find(
    (message) => message.ephemeral
  );
  return typeof tail?.content === 'string' ? tail.content : '';
};

describe('recalled memories at the provider boundary', () => {
  beforeEach(() => {
    replayMessagesMock.mockReset();
  });

  it('sends every recalled memory when the history shows none of them', async () => {
    replayMessagesMock.mockReturnValue([{ role: 'user', content: 'what next?' }]);
    const ctx = await attempt([handoff, checks]);
    expect(tailOf(ctx.agentMessages)).toContain(
      [MEMORY_RECALL_HEADER, handoff.line, checks.line].join('\n')
    );
  });

  it('leaves out a memory an earlier turn in the history already recalled', async () => {
    const history = [...earlierRun([handoff]), { role: 'user', content: 'what next?' }];
    replayMessagesMock.mockReturnValue(history);
    const ctx = await attempt([handoff, checks]);
    const tail = tailOf(ctx.agentMessages);
    expect(tail).toContain([MEMORY_RECALL_HEADER, checks.line].join('\n'));
    expect(tail).not.toContain(handoff.line);
    // Only the tail is new: the replayed prefix is sent as it was.
    expect(ctx.agentMessages.slice(0, history.length)).toEqual(history);
  });

  it('drops the header when every recalled memory is already in the history', async () => {
    replayMessagesMock.mockReturnValue(earlierRun([handoff, checks]));
    const ctx = await attempt([handoff, checks]);
    const tail = tailOf(ctx.agentMessages);
    expect(tail).toContain(COORDINATES);
    expect(tail).not.toContain(MEMORY_RECALL_HEADER);
  });

  it('adds no block when nothing was recalled', async () => {
    replayMessagesMock.mockReturnValue(earlierRun([handoff]));
    const ctx = await attempt(undefined);
    expect(tailOf(ctx.agentMessages)).not.toContain(MEMORY_RECALL_HEADER);
  });

  it('sends a memory again once a history fold removed its earlier appearance', async () => {
    const earlier = earlierRun([handoff]);
    replayMessagesMock.mockReturnValue([...earlier, { role: 'user', content: 'what next?' }]);
    const ctx = await attempt([handoff]);
    expect(tailOf(ctx.agentMessages)).not.toContain(handoff.line);

    ctx.refreshRecalledMemories(ctx.agentMessages);
    expect(tailOf(ctx.agentMessages)).not.toContain(handoff.line);

    const summary = { role: 'user', content: 'Summary of earlier turns.' };
    ctx.agentMessages.splice(0, earlier.length, summary as never);
    const before = [...ctx.agentMessages];
    ctx.refreshRecalledMemories(ctx.agentMessages);

    expect(tailOf(ctx.agentMessages)).toContain([MEMORY_RECALL_HEADER, handoff.line].join('\n'));
    const tailAt = ctx.agentMessages.findIndex((message) => 'ephemeral' in message);
    expect(ctx.agentMessages.filter((_, index) => index !== tailAt)).toEqual(
      before.filter((_, index) => index !== tailAt)
    );
  });

  it('sends a memory again when only the sent copy lost its earlier appearance', async () => {
    const earlier = earlierRun([handoff]);
    replayMessagesMock.mockReturnValue([...earlier, { role: 'user', content: 'what next?' }]);
    const ctx = await attempt([handoff]);
    const summary = { role: 'user', content: 'Summary of earlier turns.' };
    const sent = [summary, ...ctx.agentMessages.slice(earlier.length)] as typeof ctx.agentMessages;

    ctx.refreshRecalledMemories(sent);

    const block = [MEMORY_RECALL_HEADER, handoff.line].join('\n');
    expect(tailOf(sent)).toContain(block);
    expect(tailOf(ctx.agentMessages)).toContain(block);
  });
});
