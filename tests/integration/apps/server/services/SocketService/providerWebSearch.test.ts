import { expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { registerMessageRoutes } from '@server/domains/threads/handlers/messageHandlers';
import {
  Agents,
  AgentActivityLog,
  Messages,
  Runs,
  Subagents,
  ThreadParticipants,
  Threads,
} from '@snaglet/db';
import type { SnagletAgent } from '@server/services/AgentService';
import type { WebSearchAction } from '@snaglet/shared/types/webSearch';
import {
  createSearchActivity,
  resolveWebSearchMode,
  visibleWebSearch,
} from '@server/services/SocketService/handlers/chatPhases/webSearch';
import { wsService } from '@server/services/WebSocketService';
import { persistUtterance } from '@server/services/SocketService/handlers/chatPhases/utteranceMessages';

jest.mock('@server/realtime/surfaces/threads', () => ({ emitThreadMessageUpdated: jest.fn() }));
jest.mock('@server/services/WebSocketService', () => ({
  wsService: { broadcastToChannel: jest.fn() },
}));
jest.mock('@server/services/embedding/EmbeddingService', () => ({
  syncMessageEmbedding: async () => undefined,
}));
jest.mock('@server/services/HookService', () => ({ hooks: { emit: jest.fn() } }));

const runtime = (id: string) =>
  ({ id, modelId: 'gpt-6.1-sol', provider: 'codex', webSearchMode: 'live' }) as SnagletAgent;
async function join(agentId: string, threadId: string) {
  await Threads.create({ id: threadId, title: threadId });
  await ThreadParticipants.addParticipant({ agentId, threadId });
}

it('applies the agent setting to every thread before the next request', async () => {
  const agent = runtime('agent-grants');
  await Agents.create({ id: agent.id, name: 'Grants', webSearchMode: 'off' });
  await join(agent.id, 'thread-first');
  await Agents.update(agent.id, { webSearchMode: 'cached' });
  await join(agent.id, 'thread-second');
  const modes = () =>
    Promise.all(['thread-first', 'thread-second'].map((id) => resolveWebSearchMode(agent, id)));
  expect(await modes()).toEqual(['cached', 'cached']);
  await Agents.update(agent.id, { webSearchMode: 'live' });
  expect(await modes()).toEqual(['live', 'live']);
  await Agents.update(agent.id, { webSearchMode: 'off' });
  expect(await modes()).toEqual(['off', 'off']);
  await Agents.update(agent.id, { webSearchMode: 'live' });
  expect(await modes()).toEqual(['live', 'live']);
});

it('gives Anthropic live search only, and never in place of a cached setting', async () => {
  const agent = {
    id: 'agent-anthropic',
    modelId: 'claude-sonnet-4-6',
    provider: 'anthropic',
    webSearchMode: 'live',
  } as SnagletAgent;
  await Agents.create({ id: agent.id, name: 'Claude', webSearchMode: 'live' });
  await join(agent.id, 'thread-claude');
  const mode = (overrides?: Partial<SnagletAgent>) =>
    resolveWebSearchMode({ ...agent, ...overrides }, 'thread-claude');

  expect(await mode()).toBe('live');
  expect(await mode({ webSearchMode: 'cached' })).toBe('off');
  expect(await mode({ modelId: 'claude-3-5-sonnet-20241022' })).toBe('off');
  await Agents.update(agent.id, { webSearchMode: 'cached' });
  expect(await mode()).toBe('off');
});

it('rechecks agent and thread policies, membership, model, and required approval', async () => {
  const agent = runtime('agent-access');
  const threadId = 'thread-policy';
  await Agents.create({ id: agent.id, name: 'Policy', webSearchMode: 'live' });
  await join(agent.id, threadId);
  const mode = () => resolveWebSearchMode(agent, threadId);
  expect(await mode()).toBe('live');
  expect(await resolveWebSearchMode({ ...agent, provider: 'copilot' }, threadId)).toBe('off');
  expect(await resolveWebSearchMode({ ...agent, modelId: 'unknown' }, threadId)).toBe('off');
  expect(await resolveWebSearchMode({ ...agent, parentAgentId: 'other' }, threadId)).toBe('off');
  await Agents.update(agent.id, { toolAccessMode: 'allow_list', toolAccessAllowList: [] });
  expect(await mode()).toBe('off');
  await Agents.update(agent.id, { toolAccessAllowList: ['web_search(example.org)'] });
  expect(await mode()).toBe('off');
  await Agents.update(agent.id, { toolAccessAllowList: ['web_search'] });
  expect(await mode()).toBe('live');
  await Threads.update(threadId, {
    toolAccessMode: 'deny_list',
    toolAccessDenyList: ['web_search'],
  });
  expect(await mode()).toBe('off');
  await Threads.update(threadId, { toolAccessDenyList: [] });
  expect(await mode()).toBe('live');
  await ThreadParticipants.updateOverrides(threadId, agent.id, {
    toolAccessMode: 'deny_list',
    toolAccessDenyList: ['SEARCH WEB'],
  });
  expect(await mode()).toBe('off');
  await ThreadParticipants.updateOverrides(threadId, agent.id, {
    toolAccessDenyList: [],
    toolOverrides: { web_search: { requiresConfirmation: true } },
  });
  expect(await mode()).toBe('off');
  await ThreadParticipants.updateOverrides(threadId, agent.id, { toolOverrides: null });
  expect(await mode()).toBe('live');
  await ThreadParticipants.removeParticipant(threadId, agent.id);
  expect(await mode()).toBe('off');
});

it('limits a helper to the parent thread grant and its own tool permissions', async () => {
  const parentAgentId = 'agent-parent';
  const parentThreadId = 'thread-parent';
  const threadId = 'thread-helper';
  const agentId = 'agent-helper';
  await Agents.create({ id: parentAgentId, name: 'Parent' });
  await join(parentAgentId, parentThreadId);
  const helper = await Agents.create({
    id: agentId,
    name: 'Helper',
    parentAgentId,
    role: 'subagent',
  });
  await Threads.create({ id: threadId, title: 'Helper', parentThreadId });
  await ThreadParticipants.addParticipant({ agentId, threadId });
  await Subagents.create({
    parentThreadId,
    orchestratorAgentId: parentAgentId,
    agentId,
    threadId,
    startedByRunId: null,
    name: 'Helper',
    providerId: 'codex',
    modelId: 'gpt-6.1-sol',
  });
  const agent = { ...runtime(agentId), parentAgentId, webSearchMode: helper.webSearchMode };
  const mode = () => resolveWebSearchMode(agent, threadId);
  expect(await mode()).toBe('live');
  await Agents.update(parentAgentId, { webSearchMode: 'cached' });
  expect(await mode()).toBe('cached');
  await Agents.update(agentId, { toolAccessMode: 'deny_list', toolAccessDenyList: ['web_search'] });
  expect(await mode()).toBe('off');
  await Agents.update(agentId, { toolAccessDenyList: [] });
  expect(await mode()).toBe('cached');
  await Agents.update(parentAgentId, { webSearchMode: 'off' });
  expect(await mode()).toBe('off');
});

it('persists one hosted action and restores inline citations separately from provider state', async () => {
  const agentId = 'agent-activity';
  const threadId = 'thread-activity';
  const runId = 'run-search';
  await Agents.create({ id: agentId, name: 'Activity' });
  await join(agentId, threadId);
  await Runs.create({ id: runId, threadId, agentId, providerId: 'codex', model: 'gpt-6.1-sol' });
  const activity = createSearchActivity({ agentId, threadId, runId, sessionId: 'session' });
  const action: WebSearchAction = {
    id: 'ws_1',
    type: 'search',
    status: 'completed',
    queries: ['example'],
  };
  activity.onWebSearch({ ...action, status: 'in_progress' });
  activity.onWebSearch(action);
  activity.onWebSearch(action);
  await activity.flush();
  const logs = await AgentActivityLog.getByRunId(runId);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ actionType: 'browse_web', toolOutput: action });
  const raw = '  Title [PASS]';
  const citation = { start: 2, end: 7, title: 'Title', url: 'https://example.org/' };
  const webSearch = visibleWebSearch({ actions: [action], citations: [citation] }, raw, 'Title');
  const id = await persistUtterance({
    threadId,
    threadName: 'T',
    agentId,
    runId,
    content: 'Title',
    previewMessage: (s) => s,
    logLabel: 'test',
    webSearch,
  });
  const [message] = await Messages.listForThreadRead(threadId, { limit: 10 });
  expect(message.id).toBe(id);
  expect(message.webSearch).toEqual({
    actions: [action],
    citations: [{ ...citation, start: 0, end: 5 }],
  });
  expect(wsService.broadcastToChannel).toHaveBeenCalledWith(
    threadId,
    expect.objectContaining({
      type: 'socket:chat:message_created',
      payload: expect.objectContaining({ webSearch: message.webSearch }),
    })
  );
});

it('keeps citations on checkbox toggles and clears stale ranges on edits', async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerMessageRoutes(router);
  app.use(router);
  const agentId = 'agent-edit';
  const threadId = 'thread-edit';
  await Agents.create({ id: agentId, name: 'Editor' });
  await join(agentId, threadId);
  const action: WebSearchAction = { id: 'ws_edit', type: 'search', status: 'completed' };
  const citation = { url: 'https://example.org/', title: 'Source', start: 6, end: 10 };
  const { id } = await Messages.create({
    id: 'message-edit',
    threadId,
    agentId,
    role: 'assistant',
    content: '- [ ] Fact',
    metadata: { label: 'keep' },
    webSearch: { actions: [action], citations: [citation] },
  });
  const edit = (content: string) =>
    request(app)
      .patch('/' + threadId + '/messages/' + id)
      .send({ content })
      .expect(200);
  await edit('- [x] Fact');
  expect((await Messages.findById(id))?.webSearch?.citations).toEqual([citation]);
  await edit('Different claim');
  expect(await Messages.findById(id)).toMatchObject({
    metadata: { label: 'keep' },
    webSearch: { actions: [action], citations: [] },
  });
});
