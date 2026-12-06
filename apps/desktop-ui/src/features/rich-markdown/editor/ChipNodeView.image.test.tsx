import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

vi.mock('@desktop/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@desktop/utils/api')>();
  return { ...actual, agentsApi: { ...actual.agentsApi, list: vi.fn(async () => []) } };
});
vi.mock('@desktop/features/rich-markdown/preview/WikiLinkPreviewModal', () => ({
  WikiLinkPreviewModal: ({ kind, id }: { kind: string; id: string }) => (
    <div role="dialog" aria-label={`preview ${kind} ${id}`} />
  ),
}));

import { ChipEditableInput } from './ChipEditableInput';

const IMAGE_ID = 'image-1111111111111-aaaaaaaaa';

beforeAll(() => {
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
});

describe('editor image chips', () => {
  const fetchImage = vi.fn();
  beforeEach(() => {
    fetchImage.mockReset().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['image'], { type: 'image/webp' }),
    });
    vi.stubGlobal('fetch', fetchImage);
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: vi.fn(() => 'blob:editor-image'),
        revokeObjectURL: vi.fn(),
      })
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fetches an authenticated thumbnail and opens the original image preview on click', async () => {
    render(
      <ChipEditableInput
        value={`[Sample image](${IMAGE_ID})`}
        onChange={vi.fn()}
        ariaLabel="Notes"
      />
    );
    const image = await screen.findByRole('img', { name: 'Sample image' });
    expect(image).toHaveAttribute('src', 'blob:editor-image');
    await waitFor(() =>
      expect(fetchImage).toHaveBeenCalledWith(
        `/api/images/${IMAGE_ID}/thumbnail`,
        expect.objectContaining({ method: 'GET' })
      )
    );
    expect(fetchImage.mock.calls.some(([url]) => String(url).endsWith('/content'))).toBe(false);
    fireEvent.click(image);
    expect(
      await screen.findByRole('dialog', { name: `preview image ${IMAGE_ID}` })
    ).toBeInTheDocument();
  });
});
