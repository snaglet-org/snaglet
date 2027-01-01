/**
 * A memory that reads nearly the same as an existing one is returned, never
 * overwritten, against the real database and pgvector. Embeddings are
 * stubbed so each text gets a known vector: the two "flight" texts are over
 * the 0.95 similarity line, the "editor" text is far from both.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const FLIGHT_A = 'Flight to Lisbon is May 3.';
const FLIGHT_B = 'Flight to Lisbon is May 10.';
const EDITOR = 'Prefers tabs over spaces.';

function vec(head: number[]): number[] {
  return [...head, ...new Array<number>(768 - head.length).fill(0)];
}
const VECTORS = new Map<string, number[]>([
  [FLIGHT_A, vec([1, 0.1, 0])],
  [FLIGHT_B, vec([1, 0.12, 0])],
  [EDITOR, vec([0, 0, 1])],
]);
const EMBEDDING_MODEL = 'model-5555555555555-memneardup';

jest.mock('@server/services/EmbeddingService', () => ({
  generateDocumentEmbedding: jest.fn(async (text: string) => ({
    embedding: VECTORS.get(text) ?? null,
    model: 'stub',
    provider: 'stub',
    cached: false,
    contentHash: null,
    modelRowId: VECTORS.has(text) ? EMBEDDING_MODEL : null,
  })),
  generateQueryEmbedding: jest.fn(async () => ({
    embedding: null,
    model: '',
    provider: '',
    cached: false,
    contentHash: null,
    modelRowId: null,
  })),
  syncMessageEmbedding: jest.fn(async () => undefined),
}));

import { getDb, Agents, Containers, Memories, Threads } from '@snaglet/db';
import { errorHandler } from '@server/middleware';
import memoryRoutes from '@server/domains/memories/memories.routes';
import memoryTool from '@server/services/ToolService/tools/workspace/memory/memory/tool';
import { memoryService } from '@server/services/MemoryService';

const PREFIX = 'mem-near-dup';
const AGENT_ID = `agent-${PREFIX}`;
const PROVIDER = 'provider-5555555555555-memneardup';
const PROJECT_A = 'container-5555555555555-memneardA';
const PROJECT_B = 'container-5555555555555-memneardB';
const T_A = 'thread-5555555555555-memneardA';
const T_B = 'thread-5555555555555-memneardB';
const ctx = { agentId: AGENT_ID };
const previousLocalIntelligence = process.env.SNAGLET_LOCAL_INTELLIGENCE;

async function run(input: Record<string, unknown>): Promise<string> {
  return String(await memoryTool(input, {}, ctx));
}

async function mine() {
  const { rows } = await getDb().query<{
    id: string;
    key: string;
    content: string;
    verified: boolean;
    status: string;
  }>(
    `SELECT id, memory_key AS key, content, verified, status FROM public.memories
      WHERE agent_id = $1 ORDER BY memory_key`,
    [AGENT_ID]
  );
  return rows;
}

async function first() {
  const [memory] = await mine();
  if (!memory) throw new Error('expected a saved memory');
  return memory;
}

describe('near-duplicate memories are returned, not overwritten', () => {
  beforeAll(async () => {
    process.env.SNAGLET_LOCAL_INTELLIGENCE = 'true';
    await getDb().query(
      `INSERT INTO public.providers (id, name, type) VALUES ($1, 'Near-dup test provider', 'runtime')`,
      [PROVIDER]
    );
    await getDb().query(
      `INSERT INTO public.models (id, provider_id, model_id, display_name, type, dimensions)
       VALUES ($1, $2, 'near-dup-embedding', 'Near-dup embedding', 'embedding', 768)`,
      [EMBEDDING_MODEL, PROVIDER]
    );
    await Agents.create({ id: AGENT_ID, name: `${PREFIX} agent` });
    await Containers.create({ id: PROJECT_A, name: `${PREFIX} A`, category: 'project' });
    await Containers.create({ id: PROJECT_B, name: `${PREFIX} B`, category: 'project' });
    await Threads.create({ id: T_A, title: 'in A', projectId: PROJECT_A });
    await Threads.create({ id: T_B, title: 'in B', projectId: PROJECT_B });
  });

  beforeEach(async () => {
    await getDb().query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await memoryService.store({ agentId: AGENT_ID, key: 'trip.flight', content: FLIGHT_A });
  });

  afterAll(async () => {
    if (previousLocalIntelligence === undefined) delete process.env.SNAGLET_LOCAL_INTELLIGENCE;
    else process.env.SNAGLET_LOCAL_INTELLIGENCE = previousLocalIntelligence;
    const pool = getDb();
    await pool.query(
      `DELETE FROM public.nodes WHERE id IN (SELECT id FROM public.memories WHERE agent_id = $1)`,
      [AGENT_ID]
    );
    await pool.query(`DELETE FROM public.agents WHERE id = $1`, [AGENT_ID]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [[T_A, T_B]]);
    await pool.query(`DELETE FROM public.nodes WHERE id = ANY($1::text[])`, [
      [PROJECT_A, PROJECT_B],
    ]);
    await pool.query(`DELETE FROM public.models WHERE id = $1`, [EMBEDDING_MODEL]);
    await pool.query(`DELETE FROM public.providers WHERE id = $1`, [PROVIDER]);
  });

  it('create returns the similar memory and writes nothing', async () => {
    const before = await mine();
    const out = await run({ op: 'create', key: 'trip.flight-2', content: FLIGHT_B });

    expect(out).toContain('Not saved: a similar memory already exists');
    expect(out).toContain(`'trip.flight', id ${before[0]?.id}`);
    expect(out).toContain(FLIGHT_A);
    expect(out).toContain('force: true');
    expect(await mine()).toEqual(before);
  });

  it('a different memory is saved as usual', async () => {
    const out = await run({ op: 'create', key: 'user.editor', content: EDITOR });
    expect(out).toContain("Memory stored: 'user.editor'");
    expect((await mine()).map((m) => m.key)).toEqual(['trip.flight', 'user.editor']);
  });

  it('force: true saves the new one separately', async () => {
    const out = await run({ op: 'create', key: 'trip.flight-2', content: FLIGHT_B, force: true });
    expect(out).toContain("Memory stored: 'trip.flight-2'");
    expect((await mine()).map((m) => [m.key, m.content])).toEqual([
      ['trip.flight', FLIGHT_A],
      ['trip.flight-2', FLIGHT_B],
    ]);
  });

  it('append and overwrite work on the returned id', async () => {
    const existing = await first();
    await run({ op: 'update', memory_id: existing.id, mode: 'append', content: 'Return May 10.' });
    expect((await mine())[0]?.content).toBe(`${FLIGHT_A}\nReturn May 10.`);
    await run({ op: 'update', memory_id: existing.id, mode: 'overwrite', content: FLIGHT_B });
    expect(await mine()).toEqual([
      expect.objectContaining({ key: 'trip.flight', content: FLIGHT_B }),
    ]);
  });

  it('reports a global key conflict before a semantic match', async () => {
    const before = await first();
    const out = await run({ op: 'create', key: 'trip.flight', content: FLIGHT_B });
    expect(out).toContain(
      `Not saved: a memory with the key 'trip.flight' already exists global (whole workspace) (id ${before.id}):`
    );
    expect(out).toContain(FLIGHT_A);
    expect(await mine()).toEqual([before]);
  });

  it('extraction skips a near match and leaves its content, key and verified flag alone', async () => {
    const before = await mine();
    expect(before[0]?.verified).toBe(true);

    const outcome = await memoryService.store({
      agentId: AGENT_ID,
      key: 'understanding.trip',
      content: FLIGHT_B,
      verified: false,
      status: 'active',
    });

    expect(outcome.status).toBe('similar');
    expect(await mine()).toEqual(before);
  });

  describe('only memories the new one would be recalled beside count', () => {
    const inThread = (threadId: string, input: Record<string, unknown>) =>
      memoryTool(input, {}, { agentId: AGENT_ID, threadId }).then(String);

    beforeEach(async () => {
      const existing = await first();
      await Memories.update(existing.id, { projectId: PROJECT_A });
    });

    it("a near match in another project saves normally and isn't shown", async () => {
      const out = await inThread(T_B, { op: 'create', key: 'trip.flight-b', content: FLIGHT_B });

      expect(out).toContain("Memory stored: 'trip.flight-b'");
      expect(out).not.toContain(FLIGHT_A);
      expect((await mine()).map((m) => [m.key, m.content])).toEqual([
        ['trip.flight', FLIGHT_A],
        ['trip.flight-b', FLIGHT_B],
      ]);
    });

    it('a near match in the same project is returned', async () => {
      const out = await inThread(T_A, { op: 'create', key: 'trip.flight-2', content: FLIGHT_B });
      expect(out).toContain('Not saved: a similar memory already exists');
    });

    it('a workspace-wide near match is returned in any project', async () => {
      const existing = await first();
      await Memories.update(existing.id, { projectId: null });
      const out = await inThread(T_B, { op: 'create', key: 'trip.flight-2', content: FLIGHT_B });
      expect(out).toContain('Not saved: a similar memory already exists');
    });

    it("a workspace-wide save saves normally beside a project's near match", async () => {
      const out = await inThread(T_B, {
        op: 'create',
        key: 'trip.flight-2',
        content: FLIGHT_B,
        project_id: null,
      });
      expect(out).toContain("Memory stored: 'trip.flight-2'");
      expect(out).not.toContain(FLIGHT_A);
    });

    it('a workspace-wide save is matched by a workspace-wide memory', async () => {
      const existing = await first();
      await Memories.update(existing.id, { projectId: null });
      const out = await inThread(T_B, {
        op: 'create',
        key: 'trip.flight-2',
        content: FLIGHT_B,
        project_id: null,
      });
      expect(out).toContain('Not saved: a similar memory already exists');
    });
  });

  it('a proposed memory is never the match', async () => {
    const existing = await first();
    await Memories.update(existing.id, { status: 'proposed' });

    const out = await run({ op: 'create', key: 'trip.flight-2', content: FLIGHT_B });

    expect(out).toContain("Memory stored: 'trip.flight-2'");
    expect((await mine()).map((m) => [m.key, m.status])).toEqual([
      ['trip.flight', 'proposed'],
      ['trip.flight-2', 'active'],
    ]);
  });

  describe('POST /api/memories', () => {
    const app = express();
    app.use(express.json());
    app.use('/api/memories', memoryRoutes);
    app.use(errorHandler);

    it('returns a key conflict with 200 and keeps both memories after a forced 201', async () => {
      const before = await first();
      const body = { agentId: AGENT_ID, key: 'TRIP.FLIGHT', content: FLIGHT_B, threadId: T_B };
      const conflict = await request(app).post('/api/memories').send(body).expect(200);
      expect(conflict.body.data).toMatchObject({
        status: 'key_conflict',
        existing: {
          id: before.id,
          key: before.key,
          content: before.content,
          projectId: null,
          projectRemoved: false,
        },
      });
      expect(await mine()).toEqual([before]);
      const forced = await request(app)
        .post('/api/memories')
        .send({ ...body, force: true })
        .expect(201);
      expect(forced.body.data).toMatchObject({ status: 'saved', projectId: PROJECT_B });
      expect(forced.body.data.id).not.toBe(before.id);
      expect(await mine()).toHaveLength(2);
      expect(await mine()).toContainEqual(before);
    });

    it('returns the match with 200 and writes nothing; force creates with 201', async () => {
      const before = await mine();
      const similar = await request(app)
        .post('/api/memories')
        .send({ agentId: AGENT_ID, key: 'trip.flight-2', content: FLIGHT_B });
      expect(similar.status).toBe(200);
      expect(similar.body.data).toMatchObject({
        status: 'similar',
        existing: { id: before[0]?.id, key: 'trip.flight', content: FLIGHT_A },
      });
      expect(await mine()).toEqual(before);

      const forced = await request(app)
        .post('/api/memories')
        .send({ agentId: AGENT_ID, key: 'trip.flight-2', content: FLIGHT_B, force: true });
      expect(forced.status).toBe(201);
      expect(forced.body.data).toMatchObject({ status: 'saved', key: 'trip.flight-2' });
      expect(await mine()).toHaveLength(2);
    });
  });
});
