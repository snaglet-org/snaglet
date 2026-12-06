/**
 * End-to-end image thumbnail route against the real database and a temporary
 * blob store: uploading a large raster image via POST /api/images produces a
 * resized WebP thumbnail from GET /api/images/:id/thumbnail with immutable
 * cache headers, SVG uploads are served safely as-is, and
 * GET /api/images/:id/content continues serving the original full-res bytes.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import sharp from 'sharp';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { getDb } from '@snaglet/db';
import imagesRouter from '@server/domains/images/images.routes';
import { errorHandler } from '@server/middleware';
import { jsonBody } from '@server/middleware/jsonBody';

const createdImageIds: string[] = [];
let blobDir = '';
const previousDir = process.env.SNAGLET_IMAGES_DIR;

function app() {
  const instance = express();
  instance.use(jsonBody);
  instance.use('/api/images', imagesRouter);
  instance.use(errorHandler);
  return instance;
}

describe('Image thumbnail route integration', () => {
  beforeEach(async () => {
    blobDir = await mkdtemp(join(tmpdir(), 'snaglet-image-thumb-'));
    process.env.SNAGLET_IMAGES_DIR = blobDir;
  });

  afterEach(async () => {
    const db = getDb();
    for (const id of createdImageIds.splice(0)) {
      await db.query('DELETE FROM public.nodes WHERE id = $1', [id]);
    }
    if (previousDir === undefined) {
      delete process.env.SNAGLET_IMAGES_DIR;
    } else {
      process.env.SNAGLET_IMAGES_DIR = previousDir;
    }
    if (blobDir) {
      await rm(blobDir, { recursive: true, force: true });
      blobDir = '';
    }
  });

  it('serves resized WebP thumbnail while keeping full-resolution /content intact', async () => {
    const largePng = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();

    const server = app();
    const upload = await request(server)
      .post('/api/images')
      .send({
        name: 'large-diagram.png',
        dataUrl: `data:image/png;base64,${largePng.toString('base64')}`,
      })
      .expect(201);

    const imageId = (upload.body.data as { id: string }).id;
    createdImageIds.push(imageId);

    const thumbRes = await request(server).get(`/api/images/${imageId}/thumbnail`).expect(200);
    expect(thumbRes.headers['content-type']).toBe('image/webp');
    expect(thumbRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const thumbBody = Buffer.isBuffer(thumbRes.body) ? thumbRes.body : Buffer.from(thumbRes.body);
    const thumbMeta = await sharp(thumbBody).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(thumbMeta.width).toBe(800);
    expect(thumbMeta.height).toBe(600);

    const contentRes = await request(server).get(`/api/images/${imageId}/content`).expect(200);
    expect(contentRes.headers['content-type']).toBe('image/png');
    expect(contentRes.body).toEqual(largePng);
  });

  it('serves uploaded SVG safely as-is from /thumbnail', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>'
    );
    const server = app();
    const upload = await request(server)
      .post('/api/images')
      .send({
        name: 'icon.svg',
        dataUrl: `data:image/svg+xml;base64,${svg.toString('base64')}`,
      })
      .expect(201);

    const imageId = (upload.body.data as { id: string }).id;
    createdImageIds.push(imageId);

    const thumbRes = await request(server).get(`/api/images/${imageId}/thumbnail`).expect(200);
    expect(thumbRes.headers['content-type']).toContain('image/svg+xml');
    expect(thumbRes.headers['x-content-type-options']).toBe('nosniff');
    expect(thumbRes.headers['content-security-policy']).toContain('sandbox');
    const thumbBody = Buffer.isBuffer(thumbRes.body)
      ? thumbRes.body
      : Buffer.from(thumbRes.text ?? '', 'utf8');
    expect(thumbBody).toEqual(svg);
  });
});
