/**
 * A memory outlives the thread it came from (#284), against the real
 * database and the thread routes:
 *
 *   - archiving a thread leaves its memories active; restoring it changes
 *     nothing for them;
 *   - deleting a thread keeps its memories (row, node and embeddings) with
 *     `source_thread_id` NULL, and recall still finds them;
 *   - `deleteMemories=true` on delete and `clearMemories=true` on clear still
 *     delete them.
 *
 * Each test builds its own agent, threads and memories.
 */

import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import express, { Router } from 'express';
import request from 'supertest';

jest.mock('@server/services/WebSocketService', () => ({
  wsService: { sendToClient: jest.fn(), broadcastToChannel: jest.fn(), registerHandler: jest.fn() },
  addChannelObserver: jest.fn(),
}));

import { getDb } from '@snaglet/db';
import { Agents } from '@snaglet/db/tables/agents';
import { Memories } from '@snaglet/db/tables/memories';
import { Threads } from '@snaglet/db/tables/threads';
import { registerThreadCrudRoutes } from '@server/domains/threads/handlers/threadCrud';
import { errorHandler } from '@server/middleware';
import { archiveItem, restoreItem } from '@server/services/archive/ArchiveService';

const AGENT = 'test-agent-memories-outlive';
const PROVIDER = 'provider-2841111111111-aaaaaaaaa';
const EMBEDDING_MODEL = 'model-2841111111111-aaaaaaaaa';

const threadsRouter = Router();
registerThreadCrudRoutes(threadsRouter);
const app = express().use(express.json()).use('/api/threads', threadsRouter).use(errorHandler);

async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  return (await getDb().query<T>(text, params)).rows;
}

function vector(): string {
  const values = new Array<number>(768).fill(0);
  values[3] = 1;
  return `[${values.join(',')}]`;
}

let serial = 0;
const nextId = (kind: string) => `${kind}-284${String(++serial).padStart(10, '0')}-aaaaaaaaa`;

/** A thread with one embedded memory, whose text carries `word`. */
async function threadWithMemory(word: string): Promise<{ threadId: string; memoryId: string }> {
  const threadId = nextId('thread');
  await Threads.create({ id: threadId, title: `Thread ${word}` });
  const memoryId = nextId('memory');
  await Memories.create({
    id: memoryId,
    agentId: AGENT,
    key: `fact-${word}`,
    content: `The ${word} report goes out on Fridays.`,
    sourceThreadId: threadId,
  });
  await sql(
    `INSERT INTO public.embeddings (id, node_id, model_id, vector, content_hash)
     VALUES ($1, $2, $3, $4::vector, 'test-hash')`,
    [`embedding-${memoryId}`, memoryId, EMBEDDING_MODEL, vector()]
  );
  return { threadId, memoryId };
}

interface MemoryState {
  row: boolean;
  source_thread_id: string | null;
  node: boolean;
  archived: boolean | null;
  embeddings: number;
}

async function memoryState(memoryId: string): Promise<MemoryState> {
  const [state] = await sql<MemoryState>(
    `SELECT EXISTS (SELECT 1 FROM public.memories WHERE id = $1)               AS row,
            (SELECT source_thread_id FROM public.memories WHERE id = $1)       AS source_thread_id,
            EXISTS (SELECT 1 FROM public.nodes WHERE id = $1)                  AS node,
            (SELECT archived FROM public.nodes WHERE id = $1)                  AS archived,
            (SELECT count(*)::int FROM public.embeddings WHERE node_id = $1)   AS embeddings`,
    [memoryId]
  );
  return state!;
}

const GONE: MemoryState = {
  row: false,
  source_thread_id: null,
  node: false,
  archived: null,
  embeddings: 0,
};

beforeAll(async () => {
  await sql(
    `INSERT INTO public.providers (id, name, type) VALUES ($1, 'Test Provider 284', 'runtime')`,
    [PROVIDER]
  );
  await sql(
    `INSERT INTO public.models (id, provider_id, model_id, display_name, type, dimensions)
     VALUES ($1, $2, 'test-embedding-model-284', 'Test Embedding Model 284', 'embedding', 768)`,
    [EMBEDDING_MODEL, PROVIDER]
  );
  await Agents.create({ id: AGENT, name: 'Test Agent 284' });
});

describe('a memory outlives its thread', () => {
  it('archiving a thread leaves its memories active; restoring it changes nothing', async () => {
    const { threadId, memoryId } = await threadWithMemory('zqxarchiveqzx');

    await archiveItem(threadId);
    expect(await memoryState(memoryId)).toEqual({
      row: true,
      source_thread_id: threadId,
      node: true,
      archived: false,
      embeddings: 1,
    });

    await restoreItem(threadId);
    expect(await memoryState(memoryId)).toMatchObject({ archived: false, embeddings: 1 });
  });

  it('a memory archived on its own stays archived when its thread is restored', async () => {
    const { threadId, memoryId } = await threadWithMemory('zqxownarchiveqzx');
    await archiveItem(memoryId);
    await archiveItem(threadId);

    await restoreItem(threadId);
    expect(await memoryState(memoryId)).toMatchObject({ archived: true });
  });

  it('deleting a thread keeps its memories, with no source thread, and recall finds them', async () => {
    const { threadId, memoryId } = await threadWithMemory('zqxdeleteqzx');

    await request(app).delete(`/api/threads/${threadId}`).expect(200);

    expect(await sql(`SELECT 1 FROM public.nodes WHERE id = $1`, [threadId])).toEqual([]);
    expect(await memoryState(memoryId)).toEqual({
      row: true,
      source_thread_id: null,
      node: true,
      archived: false,
      embeddings: 1,
    });
    const recalled = await Memories.hybridSearch(null, 'zqxdeleteqzx', AGENT, { limit: 5 });
    expect(recalled.map((memory) => memory.id)).toEqual([memoryId]);
  });

  it('deleteMemories=true deletes them with the thread', async () => {
    const { threadId, memoryId } = await threadWithMemory('zqxdeletealsoqzx');

    await request(app).delete(`/api/threads/${threadId}?deleteMemories=true`).expect(200);

    expect(await memoryState(memoryId)).toEqual(GONE);
  });

  it('clear keeps them; clearMemories=true deletes them', async () => {
    const kept = await threadWithMemory('zqxclearkeepqzx');
    await request(app).post(`/api/threads/${kept.threadId}/clear`).expect(200);
    expect(await memoryState(kept.memoryId)).toMatchObject({
      row: true,
      source_thread_id: kept.threadId,
      embeddings: 1,
    });

    const cleared = await threadWithMemory('zqxclearalsoqzx');
    await request(app)
      .post(`/api/threads/${cleared.threadId}/clear?clearMemories=true`)
      .expect(200);
    expect(await memoryState(cleared.memoryId)).toEqual(GONE);
  });
});
