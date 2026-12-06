import { beforeAll, describe, expect, it } from '@jest/globals';
import { getDb, Threads } from '@snaglet/db';
import { Agents } from '@snaglet/db/tables/agents';
import { AgentActivityLog } from '@snaglet/db/tables/agent_activity_log';
import { Runs } from '@snaglet/db/tables/runs';

const agentId = 'agent-activity-summary-test';
const threadId = 'thread-activity-summary-test';
const runId = 'run-activity-summary-test';
const startedAt = '2026-01-01T00:00:00.000Z';
const finishedAt = '2026-01-01T00:00:05.000Z';
const payload = 'x'.repeat(1024 * 1024);

describe('activity summaries in PostgreSQL', () => {
  beforeAll(async () => {
    await Agents.create({ id: agentId, name: 'Test Agent' });
    await Threads.create({ id: threadId, title: 'Test thread' });
    await Runs.create({
      id: runId,
      threadId,
      agentId,
      providerId: 'openai',
      model: 'test-model',
      status: 'completed',
      startedAt,
    });
    await getDb().query('UPDATE runs SET finished_at = $2 WHERE id = $1', [runId, finishedAt]);
    await AgentActivityLog.logActivity({
      agentId,
      runId,
      actionType: 'thinking',
      triggerType: 'manual',
      content: payload,
    });
    await AgentActivityLog.logActivity({
      agentId,
      runId,
      actionType: 'tool_call',
      triggerType: 'manual',
      tool: 'test_tool',
      toolInput: { payload },
      toolOutput: { output: payload, error: 'failed' },
    });
  });

  it('returns summary metadata without hydrating prose or JSON payloads', async () => {
    const rows = await AgentActivityLog.listThreadActivity({ threadId, summary: true });
    expect(rows).toHaveLength(2);
    const thinking = rows.find((row) => row.actionType === 'thinking');
    const tool = rows.find((row) => row.actionType === 'tool_call');
    expect(thinking?.content).toBe('1');
    expect(tool?.toolInput).toBeNull();
    expect(tool?.toolOutput).toEqual({ error: true });
    expect(JSON.stringify(rows).length).toBeLessThan(4000);
  });

  it('includes run lifecycle fields with full steps fetched by run', async () => {
    const rows = await AgentActivityLog.getByRunId(runId, 100, { threadId });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      runStatus: 'completed',
      threadId,
    });
    expect(new Date(rows[0].runStartedAt).toISOString()).toBe(startedAt);
    expect(new Date(rows[0].runFinishedAt ?? '').toISOString()).toBe(finishedAt);
    expect(rows.find((row) => row.actionType === 'thinking')?.content).toBe(payload);
  });

  it('limits each requested run independently so a busy run cannot hide another disclosure', async () => {
    const otherRun = 'run-activity-summary-other';
    await Runs.create({
      id: otherRun,
      threadId,
      agentId,
      providerId: 'openai',
      model: 'test-model',
      status: 'completed',
      startedAt,
    });
    await AgentActivityLog.logActivity({
      agentId,
      runId: otherRun,
      actionType: 'thinking',
      triggerType: 'manual',
      content: 'other thought',
    });
    const rows = await AgentActivityLog.listThreadActivity({
      threadId,
      runIds: [runId, otherRun],
      summary: true,
      limit: 1,
    });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.runId))).toEqual(new Set([runId, otherRun]));
  });

  it.each([false, 0, '', null])(
    'does not mark a falsy JSON error %s as a failure',
    async (error) => {
      const row = await AgentActivityLog.logActivity({
        agentId,
        runId,
        actionType: 'tool_call',
        triggerType: 'manual',
        tool: 'test_tool',
        toolOutput: { error },
      });
      const rows = await AgentActivityLog.listThreadActivity({ threadId, summary: true });
      expect(rows.find((summary) => summary.id === row.id)?.toolOutput).toBeNull();
    }
  );

  it('scopes summaries to the requested loaded runs and thread', async () => {
    expect(
      await AgentActivityLog.listThreadActivity({ threadId, runIds: ['run-other'], summary: true })
    ).toEqual([]);
    expect(await AgentActivityLog.getByRunId(runId, 100, { threadId: 'thread-other' })).toEqual([]);
  });
});
