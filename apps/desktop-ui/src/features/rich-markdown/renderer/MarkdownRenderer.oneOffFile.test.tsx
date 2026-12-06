import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarkdownRenderer } from './MarkdownRenderer';

vi.mock('./useWorkspaceAncestors', () => ({ useWorkspaceAncestors: () => [] }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMissingPreview(path: string, name: string) {
  const fetch = vi.fn(async (_url: string) =>
    Response.json({
      success: true,
      data: {
        id: path,
        relativePath: name,
        sizeBytes: 0,
        content: null,
        previewable: false,
        reason: 'missing',
      },
    })
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function openMessageChip(name: string, content: string | null) {
  const path = `/outside/projects/${name}`;
  const fetch = stubMissingPreview(path, name);
  const id = '7448e576-c184-46d8-8670-da8157052c21';
  const invoke = vi
    .fn()
    .mockResolvedValueOnce(content === null ? null : { id, name })
    .mockResolvedValueOnce({ name, sizeBytes: content?.length, content, reason: null });
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  render(
    <MarkdownRenderer
      messageKey="thread:message"
      content={`Patty sent [one-off test file](file:${path})`}
    />
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('one-off test file'));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(content === null ? 1 : 2));
  const scope = { expectedPath: path, chipKey: expect.any(String) };
  expect(invoke.mock.calls.map(([cmd, args]) => [cmd, args])).toEqual([
    ['approve_one_off_file', scope],
    ...(content === null ? [] : [['read_one_off_file', { id, ...scope }]]),
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  return screen.getByRole('dialog');
}
it('opens one native request on click; cancellation reads no content and adds no permission button', async () => {
  const dialog = await openMessageChip('canceled.txt', null);
  expect(await within(dialog).findByText('This file is unavailable.')).toBeVisible();
  expect(within(dialog).getAllByRole('button')).toEqual([
    within(dialog).getByRole('button', { name: 'Copy path' }),
    within(dialog).getByRole('button', { name: 'Close preview' }),
  ]);
});
it('renders the approved text literally', async () => {
  const content = '# Literal <img src="sibling.png">';
  const dialog = await openMessageChip('notes.txt', content);
  expect(await within(dialog).findByText(content)).toHaveProperty('tagName', 'PRE');
  expect(dialog.querySelector('img')).toBeNull();
});
it('renders a Patty-sent .md heading and list without opening sibling links or loading images', async () => {
  const dialog = await openMessageChip(
    'notes.md',
    '# Notes\n\n- [Neighbor](sibling.txt)\n- ![Picture](sibling.png)'
  );
  expect(await within(dialog).findByRole('heading', { level: 1, name: 'Notes' })).toBeVisible();
  expect(
    within(dialog)
      .getAllByRole('listitem')
      .map((li) => li.textContent)
  ).toEqual(['Neighbor', 'Picture']);
  expect(dialog.querySelector('pre,a,img')).toBeNull();
});

it('does not follow a changed message path without another click', async () => {
  const fetch = stubMissingPreview('/outside/first.txt', 'first.txt');
  const invoke = vi.fn().mockResolvedValue(null);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const message = (name: string) => (
    <MarkdownRenderer messageKey="thread:edit" content={`[preview](file:/outside/${name}.txt)`} />
  );
  const view = render(message('first'));
  fireEvent.click(screen.getByText('preview'));
  await screen.findByText('This file is unavailable.');
  view.rerender(message('second'));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledTimes(1);
});
