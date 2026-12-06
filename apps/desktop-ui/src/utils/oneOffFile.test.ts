import { afterEach, expect, it, vi } from 'vitest';
import { selectedRaw } from './oneOffFile';
afterEach(() => vi.unstubAllGlobals());
it('reads only the opaque ID and preserves the approved preview MIME', async () => {
  const invoke = vi.fn().mockResolvedValue(Uint8Array.of(1, 2, 3).buffer);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const res = await selectedRaw('one', new AbortController().signal, 'image/png');
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3));
  expect(invoke).toHaveBeenCalledWith('read_one_off_raw', { id: 'one' }, undefined);
});
it('reports a native size refusal, and skips an already aborted read', async () => {
  const invoke = vi.fn().mockRejectedValue('too_large');
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const controller = new AbortController();
  expect((await selectedRaw('one', controller.signal, 'video/mp4')).status).toBe(413);
  controller.abort();
  await expect(selectedRaw('one', controller.signal, 'video/mp4')).rejects.toThrow();
  expect(invoke).toHaveBeenCalledTimes(1);
});
