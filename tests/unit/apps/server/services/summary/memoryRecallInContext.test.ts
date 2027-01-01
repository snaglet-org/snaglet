/**
 * memoryRecallInContext — a recalled memory is left out only when the turn's
 * payload already shows its whole current text as a memory: in an earlier
 * turn's recall block, a `memory` tool exchange, or a `search` memory hit.
 * Tool results are produced by the real handlers so a format change fails here.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ProviderMessage } from '@server/services/ProviderChatService/types';

const recall = jest.fn<(input: unknown) => Promise<unknown[]>>();
const store = jest.fn<(input: unknown) => Promise<unknown>>();
const edit = jest.fn<(input: unknown) => Promise<unknown>>();
const listKeyed = jest.fn<(owner: unknown) => Promise<unknown[]>>();

jest.mock('@server/services/MemoryService', () => ({
  memoryService: {
    recall: (...args: unknown[]) => recall(...(args as [unknown])),
    store: (...args: unknown[]) => store(...(args as [unknown])),
    edit: (...args: unknown[]) => edit(...(args as [unknown])),
    listKeyed: (...args: unknown[]) => listKeyed(...(args as [unknown])),
  },
}));
jest.mock('@server/services/ToolService/ToolValidation', () => ({
  resolveMemoryOwner: async () => ({ agentId: 'test-agent-a' }),
}));

import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';
import { renderHit } from '@server/services/ToolService/handlers/search/workspaceSearch/formatters';
import { agentFacingToolOutput } from '@server/services/ToolService/lib/untrustedContent';
import {
  buildTurnContextMessage,
  TURN_CONTEXT_HEADER,
} from '@server/services/SystemPromptComposer/composeTurnContextTail';
import { dropRecalledMemoriesInPayload } from '@server/services/summary/memoryRecallInContext';
import {
  renderMemoryLine,
  renderMemoryRecallSegment,
  type RecalledMemory,
} from '@server/services/summary/memoryRecallSegment';

const ID = 'memory-1111111111111-aaaaaaaaa';
const KEY = 'workflow.pull-requests.handoff';
const CONTENT = 'Hand finished pull requests to the reviewer.\nUse the review thread.';
const NOW = Date.parse('2026-01-10T00:00:00.000Z');

function row(overrides: { id?: string; key?: string | null; content?: string } = {}) {
  return {
    id: ID,
    agentId: 'test-agent-a',
    memberId: null,
    key: KEY,
    content: CONTENT,
    sourceThreadId: null,
    verified: true,
    status: 'active' as const,
    createdAt: '2026-01-07T00:00:00.000Z',
    updatedAt: '2026-01-07T00:00:00.000Z',
    combinedScore: 0.8123,
    vectorScore: 0.8,
    keywordScore: 0,
    ...overrides,
  };
}

function recalled(
  overrides: { id?: string; key?: string | null; content?: string } = {},
  nowMs = NOW
): RecalledMemory {
  const memory = row(overrides);
  return {
    id: memory.id,
    content: memory.content,
    line: renderMemoryLine(memory, 'Test Agent', nowMs),
  };
}

/** A finished run's turn-context tail as replay sends it: the ephemeral flag cleared. */
function earlierTail(memories: RecalledMemory[]): ProviderMessage {
  const tail = buildTurnContextMessage(['coordinates', renderMemoryRecallSegment(memories)]);
  if (!tail) throw new Error('expected a tail');
  return { ...tail, ephemeral: false };
}

/** One tool call and its result, run through the real `memory` tool. */
async function memoryExchange(input: Record<string, unknown>): Promise<ProviderMessage[]> {
  const output = await memoryTool(input, {}, { agentId: 'test-agent-a', threadId: 'thread-1' });
  return toolExchange('memory', input, agentFacingToolOutput(String(output), false));
}

function toolExchange(
  name: string,
  input: Record<string, unknown>,
  result: string,
  isError = false
): ProviderMessage[] {
  return [
    { role: 'assistant', content: [{ type: 'tool_use', id: 'call-1', name, input }] },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'call-1',
          content: result,
          ...(isError ? { is_error: true } : {}),
        },
      ],
    },
  ];
}

const kept = (memories: RecalledMemory[], messages: ProviderMessage[]): string[] =>
  dropRecalledMemoriesInPayload(memories, messages).map((memory) => memory.id);

beforeEach(() => {
  jest.clearAllMocks();
  listKeyed.mockResolvedValue([]);
});

describe('an earlier recall still in the history', () => {
  it('leaves the memory out, whatever its age label was then', () => {
    const earlier = recalled({}, NOW - 2 * 86_400_000);
    expect(earlier.line).not.toBe(recalled().line);
    expect(kept([recalled()], [earlierTail([earlier])])).toEqual([]);
  });

  it('leaves the memory out when its project name has parentheses', () => {
    const inProject = (nowMs: number) => ({
      ...recalled(),
      line: renderMemoryLine(row(), 'Test Agent', nowMs, 'Site (old)'),
    });
    const earlier = earlierTail([inProject(NOW - 2 * 86_400_000)]);
    expect(kept([inProject(NOW)], [earlier])).toEqual([]);
  });

  it('sends a memory again when the same text was shown for another project', () => {
    const inProject = (name: string | null) => ({
      ...recalled(),
      line: renderMemoryLine(row(), 'Test Agent', NOW, name),
    });
    const earlier = earlierTail([inProject('Site A')]);
    expect(kept([inProject('Site B')], [earlier])).toEqual([ID]);
    expect(kept([inProject(null)], [earlier])).toEqual([ID]);
  });

  it('sends the other recalled memories', () => {
    const other = recalled({ id: 'memory-2222222222222-bbbbbbbbb', content: 'Run checks first.' });
    expect(kept([recalled(), other], [earlierTail([recalled()])])).toEqual([other.id]);
  });

  it('sends an edited memory again, also when the new text starts the old one', () => {
    const before = recalled({ content: `${CONTENT} Then post the link.` });
    expect(kept([recalled()], [earlierTail([before])])).toEqual([ID]);
    expect(kept([before], [earlierTail([recalled()])])).toEqual([ID]);
  });

  it('tells apart two memories with the same text', () => {
    const twin = recalled({ id: 'memory-2222222222222-bbbbbbbbb' });
    expect(kept([recalled(), twin], [earlierTail([recalled()])])).toEqual([twin.id]);
  });

  it('leaves out a fact about the person, which has no id, until it is edited', () => {
    const fact = (content: string, nowMs: number): RecalledMemory => {
      const memory = { ...row({ content }), agentId: null, memberId: 'member-1' };
      return { id: ID, content, line: renderMemoryLine(memory, 'about Test Person', nowMs) };
    };
    const earlier = fact(CONTENT, NOW - 2 * 86_400_000);
    expect(earlier.line).not.toContain(ID);
    expect(kept([fact(CONTENT, NOW)], [earlierTail([earlier])])).toEqual([]);
    expect(kept([fact(`${CONTENT} More.`, NOW)], [earlierTail([earlier])])).toEqual([ID]);
  });

  it('ignores the tail of the turn being sent', () => {
    const own = buildTurnContextMessage([renderMemoryRecallSegment([recalled()])]);
    if (!own) throw new Error('expected a tail');
    expect(kept([recalled()], [own])).toEqual([ID]);
  });
});

describe('a memory the agent read through a tool call', () => {
  it('leaves out a memory a memory search returned', async () => {
    recall.mockResolvedValue([row({ id: 'memory-2222222222222-bbbbbbbbb', key: 'other' }), row()]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled()], history)).toEqual([]);
  });

  it('leaves out a memory a search returned labeled as from a removed project', async () => {
    recall.mockResolvedValue([{ ...row(), projectRemovedAt: '2026-01-02T00:00:00.000Z' }]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(JSON.stringify(history)).toContain('from a removed project');
    expect(kept([recalled()], history)).toEqual([]);
  });

  it('leaves out a memory a search returned labeled with its removed project’s name', async () => {
    recall.mockResolvedValue([
      {
        ...row(),
        projectId: null,
        projectRemovedAt: '2026-01-02T00:00:00.000Z',
        projectName: 'Travel (old) ) \n   x',
      },
    ]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(JSON.stringify(history)).toContain('from removed project Travel (old) ) x (deleted)');
    expect(kept([recalled()], history)).toEqual([]);
  });

  it('sends a memory edited since the search, also when the new text starts the old one', async () => {
    recall.mockResolvedValue([row({ content: `${CONTENT} Then post the link.` })]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled()], history)).toEqual([ID]);
  });

  it('sends a memory cut back to its first paragraph since the search or update', async () => {
    const longer = `${CONTENT}\n\nThen post the link.`;
    recall.mockResolvedValue([row({ content: longer }), row({ id: 'memory-2', key: 'other' })]);
    const searched = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled()], searched)).toEqual([ID]);
    expect(kept([recalled({ content: longer })], searched)).toEqual([]);

    edit.mockResolvedValue({ status: 'updated', id: ID, key: KEY, content: longer });
    const updated = await memoryExchange({
      op: 'update',
      key: KEY,
      mode: 'overwrite',
      content: longer,
    });
    expect(kept([recalled()], updated)).toEqual([ID]);
    expect(kept([recalled({ content: longer })], updated)).toEqual([]);
  });

  it('leaves out a memory that browse showed in full, and sends one it only previewed', async () => {
    const long = row({
      id: 'memory-2222222222222-bbbbbbbbb',
      key: 'workflow.pull-requests.notes',
      content: 'x'.repeat(250),
    });
    listKeyed.mockResolvedValue([row(), long]);
    const history = await memoryExchange({ op: 'browse', path: 'workflow.pull-requests' });
    expect(kept([recalled(), recalled(long)], history)).toEqual([long.id]);
  });

  it('recognizes a browsed shared key only for the IDs shown', async () => {
    const other = row({ id: 'memory-2222222222222-bbbbbbbbb' });
    const unseen = row({ id: 'memory-3333333333333-ccccccccc' });
    listKeyed.mockResolvedValue([row(), other]);
    const history = await memoryExchange({ op: 'browse', path: KEY });
    expect(kept([recalled(), recalled(other), recalled(unseen)], history)).toEqual([unseen.id]);
  });

  it('leaves out a searched memory with no key, and one renamed since', async () => {
    const keyless = row({ id: 'memory-2222222222222-bbbbbbbbb', key: null, content: 'No key.' });
    recall.mockResolvedValue([keyless, row({ key: 'an.older.key' })]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled(keyless), recalled()], history)).toEqual([]);
  });

  it('sends a searched memory whose key and text belong to another id', async () => {
    recall.mockResolvedValue([row({ id: 'memory-2222222222222-bbbbbbbbb' })]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled()], history)).toEqual([ID]);
  });

  it('sends a searched memory cut back to the text before a numbered list', async () => {
    recall.mockResolvedValue([row({ content: `${CONTENT}\n\n1. [ ] Post the link.` })]);
    const history = await memoryExchange({ op: 'search', query: 'pull requests' });
    expect(kept([recalled()], history)).toEqual([ID]);
  });

  it('is not misled by an id written inside a memory’s own text', async () => {
    const forged = row({ content: `${CONTENT} (id: ${ID}, score: 0.900)` });
    recall.mockResolvedValue([forged]);
    listKeyed.mockResolvedValue([forged]);
    const searched = await memoryExchange({ op: 'search', query: 'pull requests' });
    const browsed = await memoryExchange({ op: 'browse', path: KEY });
    for (const history of [searched, browsed, [earlierTail([recalled(forged)])]]) {
      expect(kept([recalled()], history)).toEqual([ID]);
      expect(kept([recalled(forged)], history)).toEqual([]);
    }
  });

  it('sends a browsed memory edited since, and leaves out one renamed since', async () => {
    listKeyed.mockResolvedValue([row({ key: 'an.older.key' })]);
    const history = await memoryExchange({ op: 'browse', path: 'an.older' });
    expect(kept([recalled()], history)).toEqual([]);
    expect(kept([recalled({ content: `${CONTENT} More.` })], history)).toEqual([ID]);
    expect(kept([recalled({ content: 'Hand finished pull requests' })], history)).toEqual([ID]);
  });

  it('leaves out a memory hit of the search tool that shows the whole memory', () => {
    const hit = {
      kind: 'memory' as const,
      id: ID,
      key: KEY,
      content: CONTENT,
      agentId: 'test-agent-a',
      sourceThreadId: null,
      updatedAt: '2026-01-07T00:00:00.000Z',
    };
    const result = `1 result(s) for "pull requests":\n\n${renderHit(hit, new Map())}`;
    const history = toolExchange('search', { query: 'pull requests' }, result);
    expect(kept([recalled()], history)).toEqual([]);
    expect(kept([recalled({ content: `${CONTENT} More.` })], history)).toEqual([ID]);
  });

  it('does not count a failed call or a result replay trimmed', async () => {
    recall.mockResolvedValue([row()]);
    const [call] = await memoryExchange({ op: 'search', query: 'pull requests' });
    const failed = toolExchange('memory', { op: 'search', query: 'q' }, CONTENT, true);
    const trimmed: ProviderMessage[] = [
      call,
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'call-1', content: '[…replay trimmed…]' }],
      },
    ];
    expect(kept([recalled()], failed)).toEqual([ID]);
    expect(kept([recalled()], trimmed)).toEqual([ID]);
  });
});

describe('a memory the agent saved in the conversation', () => {
  it('leaves out a memory it created', async () => {
    store.mockResolvedValue({
      status: 'saved',
      id: ID,
      key: KEY,
      projectId: null,
    });
    const history = await memoryExchange({ op: 'create', key: KEY, content: CONTENT });
    expect(kept([recalled()], history)).toEqual([]);
  });

  it('leaves out a memory it updated, and sends it once it changes again', async () => {
    edit.mockResolvedValue({ status: 'updated', id: ID, key: KEY, content: CONTENT });
    const history = await memoryExchange({
      op: 'update',
      key: KEY,
      mode: 'append',
      content: 'Use the review thread.',
    });
    expect(kept([recalled()], history)).toEqual([]);
    expect(kept([recalled({ content: `${CONTENT} More.` })], history)).toEqual([ID]);
    expect(kept([recalled({ content: 'Hand finished pull requests' })], history)).toEqual([ID]);
  });

  it('sends a created memory that was edited later', async () => {
    store.mockResolvedValue({
      status: 'saved',
      id: ID,
      key: KEY,
      projectId: null,
    });
    const history = await memoryExchange({ op: 'create', key: KEY, content: 'An older text.' });
    expect(kept([recalled()], history)).toEqual([ID]);
  });

  it('does not count a create that saved a different memory with the same text', async () => {
    store.mockResolvedValue({
      status: 'saved',
      id: 'memory-2222222222222-bbbbbbbbb',
      key: KEY,
      projectId: null,
    });
    const history = await memoryExchange({ op: 'create', key: KEY, content: CONTENT });
    expect(kept([recalled()], history)).toEqual([ID]);
  });
});

describe('what does not count', () => {
  it('sends a memory whose earlier appearance was compacted away', () => {
    const summary: ProviderMessage = {
      role: 'user',
      content: 'Summary of earlier turns: the agent reviewed how pull requests are handed off.',
    };
    expect(kept([recalled()], [summary])).toEqual([ID]);
  });

  it('does not treat the same words in ordinary chat as the memory', () => {
    const line = recalled().line;
    const chat: ProviderMessage[] = [
      { role: 'user', content: CONTENT },
      { role: 'user', content: `${line}\n[${KEY}] (id: ${ID}, score: 0.812)\n   ${CONTENT}` },
      { role: 'assistant', content: `(id: ${ID})\n\n${CONTENT}` },
      { role: 'assistant', content: [{ type: 'text', text: `${TURN_CONTEXT_HEADER}\n${line}` }] },
    ];
    expect(kept([recalled()], chat)).toEqual([ID]);
  });

  it('returns nothing when nothing was recalled', () => {
    expect(dropRecalledMemoriesInPayload([], [earlierTail([recalled()])])).toEqual([]);
  });
});

describe('the rendered block', () => {
  it('drops the header too when every memory is left out', () => {
    const left = dropRecalledMemoriesInPayload([recalled()], [earlierTail([recalled()])]);
    expect(renderMemoryRecallSegment(left)).toBeNull();
  });
});
