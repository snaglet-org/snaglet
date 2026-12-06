import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FilePreviewModal } from './FilePreviewModal';
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('shows unavailable without a picker or path fallback for a stale opaque link', async () => {
  const id = '7448e576-c184-46d8-8670-da8157052c21';
  const invoke = vi.fn().mockRejectedValue('This file is unavailable.');
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<FilePreviewModal path={'selected/' + id} onClose={() => {}} />);
  expect(await screen.findByText('This file is unavailable.')).toBeVisible();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Close preview' })).toBeVisible();
  expect(invoke.mock.calls.map(([cmd, args]) => [cmd, args])).toEqual([
    ['read_one_off_file', { id }],
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it('zooms and fits an approved one-off raster inside the file dialog', async () => {
  const id = '7448e576-c184-46d8-8670-da8157052c21';
  const path = '/pictures/selected.png';
  const invoke = vi
    .fn()
    .mockResolvedValueOnce({
      path,
      name: 'selected.png',
      sizeBytes: 8,
      content: null,
      reason: 'binary',
    })
    .mockResolvedValueOnce(new ArrayBuffer(8));
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const revoke = vi.fn();
  class BlobURL extends URL {
    static createObjectURL = () => 'blob:approved';
    static revokeObjectURL = revoke;
  }
  vi.stubGlobal('URL', BlobURL);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const { unmount } = render(<FilePreviewModal path={'selected/' + id} onClose={() => {}} />);
  const img = await screen.findByAltText('selected.png');
  Object.defineProperties(img, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
  fireEvent.load(img);
  expect(img).toHaveAttribute('src', 'blob:approved');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByText(path)).toBeVisible();
  const fit = screen.getByRole('button', { name: 'Fit image to view' });
  expect(fit).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  expect(fit).toBeEnabled();
  fireEvent.click(fit);
  expect(fit).toBeDisabled();
  expect(invoke.mock.calls.map(([cmd, args]) => [cmd, args])).toEqual([
    ['read_one_off_file', { id }],
    ['read_one_off_raw', { id }],
  ]);
  expect(fetch).not.toHaveBeenCalled();
  unmount();
  expect(revoke).toHaveBeenCalledWith('blob:approved');
});
