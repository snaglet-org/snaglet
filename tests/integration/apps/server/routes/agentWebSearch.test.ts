import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { Agents, getDb } from '@snaglet/db';
import agentsRouter from '@server/domains/agents/agents.routes';
import { errorHandler } from '@server/middleware';
import createAgent from '@server/services/ToolService/handlers/agents/createAgent';
import updateAgent from '@server/services/ToolService/handlers/agents/updateAgent';

jest.mock('@server/services/ToolService/lib/guardedTools', () => ({
  withGuardedConfirmationDefaults: async () => ({}),
}));

const app = express();
app.use(express.json());
app.use('/api/agents', agentsRouter);
app.use(errorHandler);

describe('Agent web search permissions', () => {
  it('persists opt-in and revocation across reads without changing another agent', async () => {
    const first = await request(app).post('/api/agents').send({ name: 'Test Agent A' }).expect(201);
    const second = await request(app)
      .post('/api/agents')
      .send({ name: 'Test Agent B', webSearchMode: 'cached' })
      .expect(201);
    expect(first.body.data.webSearchMode).toBe('off');
    expect(second.body.data.webSearchMode).toBe('cached');
    for (const webSearchMode of ['live', 'off']) {
      await request(app).patch('/api/agents/test-agent-a').send({ webSearchMode }).expect(200);
      await request(app).patch('/api/agents/test-agent-a').send({ role: 'Reviewer' }).expect(200);
      const read = await request(app).get('/api/agents/test-agent-a').expect(200);
      expect(read.body.data.webSearchMode).toBe(webSearchMode);
      expect((await Agents.findById('test-agent-b'))?.webSearchMode).toBe('cached');
    }
  });

  it('defaults a helper to Off even with a Live parent and rejects invalid database values', async () => {
    await Agents.create({ id: 'test-parent', name: 'Test Parent', webSearchMode: 'live' });
    const helper = await Agents.create({
      id: 'test-helper',
      name: 'Test Helper',
      parentAgentId: 'test-parent',
    });
    expect(helper.webSearchMode).toBe('off');
    await expect(
      getDb().query("UPDATE public.agents SET web_search_mode = 'invalid' WHERE id = $1", [
        helper.id,
      ])
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('prevents agent tools from granting search access at creation or on update', async () => {
    const grant = { web_search_mode: 'live', webSearchMode: 'live' };
    await createAgent({ name: 'Test Agent C', role: 'Reviewer', ...grant }, {}, undefined);
    expect((await Agents.findById('test-agent-c'))?.webSearchMode).toBe('off');
    await updateAgent({ agent_id: 'test-agent-c', role: 'Editor', ...grant }, {}, undefined);
    expect(await Agents.findById('test-agent-c')).toMatchObject({
      role: 'Editor',
      webSearchMode: 'off',
    });
  });
});
