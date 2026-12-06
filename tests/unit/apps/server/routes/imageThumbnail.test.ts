import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const findMetaById = jest.fn<(id: string) => Promise<unknown>>();
const findImageById = jest.fn<(id: string) => Promise<unknown>>();
const loggerWarn = jest.fn();

const mockSharp = { calls: 0, shouldFail: false };
jest.mock('sharp', () => {
  const real = jest.requireActual<(input?: unknown, options?: unknown) => unknown>('sharp');
  const wrapped = (input?: unknown, options?: unknown) => {
    mockSharp.calls += 1;
    if (mockSharp.shouldFail) {
      throw new Error('decode failed');
    }
    return real(input, options);
  };
  return Object.assign(wrapped, { cache: jest.fn() });
});

jest.mock('@snaglet/db/tables/images', () => ({
  Images: {
    findImageById: (id: string) => findImageById(id),
    listImages: jest.fn(),
    findMetaById: (id: string) => findMetaById(id),
    createImage: jest.fn(),
    rename: jest.fn(),
    moveTo: jest.fn(),
    updateMetadata: jest.fn(),
  },
}));
jest.mock('@snaglet/db/tables/threads', () => ({ Threads: { findById: jest.fn() } }));
jest.mock('@server/realtime/surfaces/tree', () => ({
  emitTreeNodeCreated: jest.fn(),
  emitTreeNodeUpdated: jest.fn(),
  snapshotFromImage: jest.fn(),
}));
jest.mock('@server/realtime/actorContext', () => ({ getCurrentActor: () => null }));
jest.mock('@server/config/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: (...args: unknown[]) => loggerWarn(...args),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import sharp from 'sharp';
import imagesRouter from '@server/domains/images/images.routes';
import { errorHandler } from '@server/middleware';

function app() {
  const instance = express();
  instance.use('/api/images', imagesRouter);
  instance.use(errorHandler);
  return instance;
}

function makeRow(over: Record<string, unknown> = {}) {
  return {
    id: 'image-1111111111111-aaaaaaaaa',
    containerId: null,
    name: 'sample.png',
    description: null,
    tags: [],
    mimeType: 'image/png',
    data: Buffer.alloc(0),
    storageKey: null,
    sizeBytes: 0,
    sortOrder: 0,
    createdAt: '2026-08-04T00:00:00.000Z',
    updatedAt: '2026-08-04T00:00:00.000Z',
    ...over,
  };
}

function mockRow(row: ReturnType<typeof makeRow> | null) {
  findImageById.mockResolvedValue(row);
  findMetaById.mockResolvedValue(row);
}

describe('GET /api/images/:id/thumbnail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSharp.calls = 0;
    mockSharp.shouldFail = false;
  });

  it('returns 404 when the image does not exist', async () => {
    mockRow(null);

    const res = await request(app()).get('/api/images/image-missing/thumbnail');

    expect(res.status).toBe(404);
    expect(mockSharp.calls).toBe(0);
  });

  it('resizes large raster images down to max 800px WebP with immutable cache headers', async () => {
    const largePng = await sharp({
      create: {
        width: 2400,
        height: 1200,
        channels: 4,
        background: { r: 30, g: 90, b: 150, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();

    mockRow(
      makeRow({
        id: 'image-1111111111111-largepng1',
        mimeType: 'image/png',
        data: largePng,
        sizeBytes: largePng.length,
      })
    );

    const res = await request(app()).get('/api/images/image-1111111111111-largepng1/thumbnail');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    const body = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body);
    const meta = await sharp(body).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(800);
    expect(meta.height).toBe(400);
    expect(meta.hasAlpha).toBe(true);
  });

  it('does not enlarge small raster images', async () => {
    const smallJpeg = await sharp({
      create: { width: 240, height: 120, channels: 3, background: '#336699' },
    })
      .jpeg()
      .toBuffer();

    mockRow(
      makeRow({
        id: 'image-1111111111111-smalljpg1',
        mimeType: 'image/jpeg',
        data: smallJpeg,
        sizeBytes: smallJpeg.length,
      })
    );

    const res = await request(app()).get('/api/images/image-1111111111111-smalljpg1/thumbnail');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    const body = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body);
    const meta = await sharp(body).metadata();
    expect(meta.width).toBe(240);
    expect(meta.height).toBe(120);
  });

  it('reuses cached bytes after metadata edits without reading the source', async () => {
    const wide = await sharp({
      create: { width: 1600, height: 800, channels: 3, background: '#224466' },
    })
      .png()
      .toBuffer();
    mockSharp.calls = 0;

    const row = makeRow({
      id: 'image-1111111111111-cached001',
      mimeType: 'image/png',
      data: wide,
      sizeBytes: wide.length,
    });
    mockRow(row);

    const first = await request(app()).get('/api/images/image-1111111111111-cached001/thumbnail');
    expect(first.status).toBe(200);
    expect(mockSharp.calls).toBe(1);

    mockSharp.calls = 0;
    const second = await request(app()).get('/api/images/image-1111111111111-cached001/thumbnail');
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(mockSharp.calls).toBe(0);

    // Metadata edits do not change the immutable image bytes.
    mockRow({
      ...row,
      updatedAt: '2026-08-05T00:00:00.000Z',
    });
    const refreshed = await request(app()).get(
      '/api/images/image-1111111111111-cached001/thumbnail'
    );
    expect(refreshed.status).toBe(200);
    expect(mockSharp.calls).toBe(0);
    expect(findImageById).toHaveBeenCalledTimes(1);
  });

  it('serves image/svg+xml safely as-is without invoking sharp', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
    );
    mockRow(
      makeRow({
        id: 'image-1111111111111-svgfile01',
        mimeType: 'image/svg+xml',
        data: svg,
        sizeBytes: svg.length,
      })
    );

    const res = await request(app()).get('/api/images/image-1111111111111-svgfile01/thumbnail');

    expect(res.status).toBe(200);
    expect(mockSharp.calls).toBe(0);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
    const body = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text ?? '', 'utf8');
    expect(body).toEqual(svg);
  });

  it('rejects failed conversions without caching or serving the source', async () => {
    const raw = Buffer.from('not-a-valid-png');
    mockSharp.shouldFail = true;
    mockRow(
      makeRow({
        id: 'image-1111111111111-corrupt01',
        mimeType: 'image/png',
        data: raw,
        sizeBytes: raw.length,
      })
    );

    const res = await request(app()).get('/api/images/image-1111111111111-corrupt01/thumbnail');

    expect(res.status).toBe(422);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(loggerWarn).toHaveBeenCalled();
    await request(app()).get('/api/images/image-1111111111111-corrupt01/thumbnail').expect(422);
    expect(findImageById).toHaveBeenCalledTimes(2);
  });

  it('rejects oversized decode dimensions instead of sending the full image to the renderer', async () => {
    const data = await sharp({
      create: { width: 10, height: 10, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    data.writeUInt32BE(20000, 16);
    data.writeUInt32BE(20000, 20);
    mockRow(makeRow({ id: 'image-1111111111111-pixellimit', data, sizeBytes: data.length }));
    const res = await request(app()).get('/api/images/image-1111111111111-pixellimit/thumbnail');
    expect(res.status).toBe(422);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('coalesces concurrent misses before loading image bytes', async () => {
    const data = await sharp({
      create: { width: 20, height: 10, channels: 3, background: '#334455' },
    })
      .png()
      .toBuffer();
    const row = makeRow({ id: 'image-1111111111111-coalesced', data, sizeBytes: data.length });
    findMetaById.mockResolvedValue(row);
    findImageById.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return row;
    });
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => request(app()).get(`/api/images/${row.id}/thumbnail`))
    );
    expect(responses.every((res) => res.status === 200)).toBe(true);
    expect(findImageById).toHaveBeenCalledTimes(1);
  });

  it('loads source bytes only after acquiring one of two slots', async () => {
    let active = 0;
    let maxActive = 0;
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    findMetaById.mockImplementation(async (id) =>
      makeRow({ id, mimeType: 'image/svg+xml', sizeBytes: svg.length })
    );
    findImageById.mockImplementation(async (id) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return makeRow({ id, mimeType: 'image/svg+xml', data: svg, sizeBytes: svg.length });
    });
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app()).get(`/api/images/image-burst-${i}/thumbnail`)
      )
    );
    expect(responses.every((res) => res.status === 200)).toBe(true);
    expect(maxActive).toBe(2);
  });

  it('returns a noncacheable error for a missing blob and retries later', async () => {
    mockRow(makeRow({ id: 'image-1111111111111-emptyblob' }));
    const res = await request(app()).get('/api/images/image-1111111111111-emptyblob/thumbnail');
    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
    await request(app()).get('/api/images/image-1111111111111-emptyblob/thumbnail').expect(404);
    expect(findImageById).toHaveBeenCalledTimes(2);
  });

  it('sandboxes SVG MIME types with parameters', async () => {
    mockRow(
      makeRow({
        id: 'image-1111111111111-svgparams',
        mimeType: 'image/svg+xml; charset=utf-8',
        data: Buffer.from('<svg/>'),
      })
    );
    const res = await request(app()).get('/api/images/image-1111111111111-svgparams/thumbnail');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain('sandbox');
  });

  it.each(['gif', 'webp'] as const)('preserves animation in %s thumbnails', async (format) => {
    const frames = Buffer.alloc(20 * 40 * 4, 255);
    frames.fill(80, 20 * 20 * 4);
    const data = await sharp(frames, {
      raw: { width: 20, height: 40, channels: 4, pageHeight: 20 },
    })
      .toFormat(format, { loop: 0, delay: [100, 200] })
      .toBuffer();
    mockRow(
      makeRow({
        id: `image-animation-${format}`,
        mimeType: `image/${format}`,
        data,
        sizeBytes: data.length,
      })
    );
    const res = await request(app()).get(`/api/images/image-animation-${format}/thumbnail`);
    expect(res.status).toBe(200);
    const metadata = await sharp(res.body, { animated: true }).metadata();
    expect(metadata.pages).toBe(2);
    expect(metadata.delay).toEqual([100, 200]);
  });

  it('keeps GET /api/images/:id/content returning full-resolution bytes unchanged', async () => {
    const fullRes = await sharp({
      create: { width: 1600, height: 1000, channels: 3, background: '#aa5500' },
    })
      .png()
      .toBuffer();
    mockSharp.calls = 0;

    mockRow(
      makeRow({
        id: 'image-1111111111111-fullres01',
        mimeType: 'image/png',
        data: fullRes,
        sizeBytes: fullRes.length,
      })
    );

    const res = await request(app()).get('/api/images/image-1111111111111-fullres01/content');

    expect(res.status).toBe(200);
    expect(mockSharp.calls).toBe(0);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.body).toEqual(fullRes);
  });
});
