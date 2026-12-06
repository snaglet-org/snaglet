/**
 * linkForm — canonical "ready to paste" markdown link string builder.
 */

import { linkForm } from '@server/services/ToolService/lib/linkForm';

describe('linkForm', () => {
  it('emits the bare-id form for a doc- prefixed id', () => {
    expect(linkForm('doc', 'doc-1111111111111-hoznartwp', 'My Doc')).toBe(
      '[My Doc](doc-1111111111111-hoznartwp)'
    );
  });

  it('emits the scheme-prefixed form for a bare-UUID doc id', () => {
    expect(linkForm('doc', '9494d9d0-ae25-4509-a8f6-fb86ae2ba238', 'My Doc')).toBe(
      '[My Doc](doc:9494d9d0-ae25-4509-a8f6-fb86ae2ba238)'
    );
  });

  it('emits a prefixed image id with its fallback title', () => {
    expect(linkForm('image', 'image-1111111111111-hoznartwp', null)).toBe(
      '[Untitled image](image-1111111111111-hoznartwp)'
    );
  });

  it('falls back to the type default title for a doc id with no title', () => {
    expect(linkForm('doc', 'doc-1111111111111-hoznartwp', null)).toBe(
      '[Untitled Doc](doc-1111111111111-hoznartwp)'
    );
  });
});
