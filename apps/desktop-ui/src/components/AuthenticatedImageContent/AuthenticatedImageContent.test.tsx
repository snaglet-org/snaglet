import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthenticatedImageContent } from './AuthenticatedImageContent';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
});

describe('AuthenticatedImageContent', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['mock'], { type: 'image/png' }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;
    let created = 0;
    global.URL.createObjectURL = vi.fn(() => `blob:mock-${created++}`);
    global.URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches full-resolution /content by default', async () => {
    render(<AuthenticatedImageContent imageId="image-123" alt="Full image" />);

    const img = await screen.findByRole('img', { name: 'Full image' });
    expect(img).toHaveAttribute('src', 'blob:mock-0');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/images/image-123/content',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('fetches /thumbnail when thumbnail prop is true', async () => {
    render(<AuthenticatedImageContent imageId="image-123" alt="Thumb image" thumbnail />);

    const img = await screen.findByRole('img', { name: 'Thumb image' });
    expect(img).toHaveAttribute('src', 'blob:mock-0');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/images/image-123/thumbnail',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('supports explicit variant prop overriding thumbnail', async () => {
    render(
      <AuthenticatedImageContent
        imageId="image-123"
        alt="Explicit content"
        thumbnail
        variant="content"
      />
    );

    await screen.findByRole('img', { name: 'Explicit content' });
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/images/image-123/content',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('supports custom children render function with thumbnail variant', async () => {
    render(
      <AuthenticatedImageContent imageId="image-123" variant="thumbnail">
        {(blobUrl) => <span data-testid="custom-url">{blobUrl}</span>}
      </AuthenticatedImageContent>
    );

    await waitFor(() => {
      expect(screen.getByTestId('custom-url')).toHaveTextContent('blob:mock-0');
    });
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/images/image-123/thumbnail',
      expect.objectContaining({ method: 'GET' })
    );
  });
});
