import { describe, it, expect } from '@jest/globals';
import { readSSEJsonEvents } from '@server/services/ProviderChatService/providers/shared/sse';

/**
 * SSE allows CRLF line endings, and Gemini's `streamGenerateContent?alt=sse`
 * uses them. A reader that splits events on "\n\n" alone sees one unparseable
 * blob and yields nothing, so the reply comes back empty.
 */
function streamOf(parts: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of parts) controller.enqueue(enc.encode(p));
      controller.close();
    },
  });
}

async function collect(parts: string[]): Promise<unknown[]> {
  const events: unknown[] = [];
  for await (const ev of readSSEJsonEvents(streamOf(parts))) events.push(ev);
  return events;
}

describe('readSSEJsonEvents line endings', () => {
  it('reads events separated by CRLF blank lines', async () => {
    expect(await collect(['data: {"n":1}\r\n\r\ndata: {"n":2}\r\n\r\n'])).toEqual([
      { n: 1 },
      { n: 2 },
    ]);
  });

  it('reads a CRLF boundary split across two reads', async () => {
    expect(await collect(['data: {"n":1}\r', '\n\r', '\ndata: {"n":2}\r\n\r\n'])).toEqual([
      { n: 1 },
      { n: 2 },
    ]);
  });

  it('still reads LF-separated events', async () => {
    expect(await collect(['data: {"n":1}\n\ndata: {"n":2}\n\n'])).toEqual([{ n: 1 }, { n: 2 }]);
  });
});
