import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarkdownRenderer } from './MarkdownRenderer';

vi.mock('./useWorkspaceAncestors', () => ({ useWorkspaceAncestors: () => [] }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['/samples/clip.mp4', '/samples/clip.mp4', 'clip.mp4'],
  ['file:/samples/clip.mp4', '/samples/clip.mp4', 'clip.mp4'],
  ['"/samples/first take.txt"', '/samples/first take.txt', 'first take.txt'],
  ['[Read this](</samples/first take.md>)', '/samples/first take.md', 'Read this'],
  ['[Listen](file:/samples/first%20%C2%B7%20take.mp3)', '/samples/first · take.mp3', 'Listen'],
  [String.raw`\[Plain text\](file:/samples/example.txt)`, '/samples/example.txt', 'Plain text'],
  [
    String.raw`\[Markdown [note.md](http://note.md)\](file:/samples/example.md)`,
    '/samples/example.md',
    'Markdown note.md',
  ],
  ['/samples/[note.md](http://note.md)', '/samples/note.md', 'note.md'],
  [String.raw`C:\samples\note.md`, String.raw`C:\samples\note.md`, 'note.md'],
  ['[Watch](file:D:/samples/clip.mp4)', 'D:/samples/clip.mp4', 'Watch'],
  ['[Listen](C:/samples/track.mp3)', 'C:/samples/track.mp3', 'Listen'],
])('renders %s as one chip without reading or granting access', (source, path, label) => {
  const fetch = vi.fn(),
    invoke = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const { container } = render(
    <MarkdownRenderer messageKey="sample:message" content={`See ${source}.`} />
  );
  const [chip] = container.querySelectorAll('a');
  expect(container.querySelectorAll('a')).toHaveLength(1);
  expect(chip).toHaveClass('md-chip-file');
  expect(chip).toHaveAttribute('data-node-id', path);
  expect(chip.querySelector('.md-chip-title')).toHaveTextContent(label);
  expect(fetch).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});

it.each([
  ['file:///samples/clip.mp4', 'file:///samples/clip.mp4', 'file:///samples/clip.mp4'],
  [
    '[Listen](file:///samples/first%20take.mp3#part)',
    'file:///samples/first%20take.mp3#part',
    'Listen',
  ],
  ['[Watch](file:///D:/samples/clip.mp4)', 'file:///D:/samples/clip.mp4', 'Watch'],
  [
    'file:///samples/[note.md](http://note.md)',
    'file:///samples/note.md',
    'file:///samples/note.md',
  ],
  [
    String.raw`\[Markdown [note.md](http://note.md)\](file:///samples/example.md)`,
    'file:///samples/example.md',
    'Markdown note.md',
  ],
])('preserves %s as one browser link through desktop click', async (source, href, label) => {
  const invoke = vi.fn().mockResolvedValue(undefined),
    fetch = vi.fn();
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  vi.stubGlobal('fetch', fetch);
  const { container } = render(
    <MarkdownRenderer messageKey="sample:message" content={`See ${source}.`} />
  );
  const [link] = container.querySelectorAll('a');
  expect(container.querySelectorAll('a')).toHaveLength(1);
  expect(link).not.toHaveClass('md-chip');
  expect(link).toHaveAttribute('href', href);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveTextContent(label);
  expect(invoke).not.toHaveBeenCalled();
  expect(fireEvent.click(link)).toBe(false);
  await waitFor(() =>
    expect(invoke.mock.calls.map(([command, args]) => [command, args])).toEqual([
      ['open_browser_file_url', { url: href }],
    ])
  );
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps browser-mode file URLs on anchors only', () => {
  const href = 'file:///samples/note.md';
  const { container } = render(
    <MarkdownRenderer
      messageKey="sample:message"
      content={`[Read](${href}) ![image](${href}) [remote](file:///%2fhost/share)`}
    />
  );
  expect(container.querySelector('a')).toHaveAttribute('href', href);
  expect(container.querySelector('a')).toHaveAttribute('rel', 'noopener');
  expect(container.querySelectorAll('[href^="file:"], [src^="file:"]')).toHaveLength(1);
});

it('leaves code, web links, authorities and ordinary text alone', () => {
  const content = [
    '```',
    '/samples/[note.md](http://note.md)',
    '```',
    '`/samples/track.mp3` [**/samples/note.md**](https://example.org/read)',
    '[note.md](http://note.md) https://example.org/samples/clip.mp4',
    'file://remote/samples/note.md [remote](file:///%2Fremote/sample.txt)',
    '//remote/clip.mp4 folder/clip.mp4 /samples/first take.mp3',
  ].join('\n');
  const { container, rerender } = render(
    <MarkdownRenderer messageKey="sample:message" content={content} />
  );
  expect(container.querySelector('.md-chip')).toBeNull();
  expect(container.querySelector('pre')).toHaveTextContent('/samples/[note.md](http://note.md)');
  expect(container.querySelectorAll('a[href^="http"]')).toHaveLength(3);
  rerender(<MarkdownRenderer content="Outside chat: /samples/note.md" />);
  expect(container.querySelector('a')).toBeNull();
});
