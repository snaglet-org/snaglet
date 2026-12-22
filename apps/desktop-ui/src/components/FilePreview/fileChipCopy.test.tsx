import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarkdownRenderer } from '@desktop/features/rich-markdown/renderer/MarkdownRenderer';
import { ChipEditableInput } from '@desktop/features/rich-markdown/editor/ChipEditableInput';
import { filePathToChipHref } from '@desktop/utils/nodeChip/filePath';
import { showToast } from '@desktop/utils/toast';

const api = vi.hoisted(() => ({ getContentByPath: vi.fn() }));
vi.mock('@desktop/utils/toast', () => ({ showToast: vi.fn() }));
vi.mock('@desktop/utils/api', async (original) => ({
  ...(await original<typeof import('@desktop/utils/api')>()),
  filesApi: api,
}));
vi.mock('@desktop/features/rich-markdown/renderer/useWorkspaceAncestors', () => ({
  useWorkspaceAncestors: () => [],
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
});
const file = 'a #100% complete.txt';
const selected = 'selected/11111111-1111-4111-8111-111111111111';
const path = `/project/${file}`;
const markdown = (ref: string) => `[Entirely different label](${filePathToChipHref(ref)})`;
function clipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}
it.each([
  [path, path],
  [`C:\\Projects\\${file}`, `C:\\Projects\\${file}`],
  [selected, path],
])('copies %s as plain text on both surfaces', async (ref, expected) => {
  const writeText = clipboard();
  const invoke = vi.fn(async (cmd) => {
    if (cmd === 'one_off_file_path') return expected;
    if (cmd === 'read_one_off_file')
      return { path: expected, name: file, sizeBytes: 1, content: 'x', reason: null };
    throw Error(cmd);
  });
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  api.getContentByPath.mockResolvedValue({
    relativePath: file,
    sizeBytes: 1,
    content: 'x',
    previewable: true,
  });
  render(<MarkdownRenderer content={markdown(ref)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy path' }));
  await screen.findByRole('button', { name: 'Copied' });
  expect(writeText.mock.calls).toEqual([[expected]]);
  expect(api.getContentByPath).not.toHaveBeenCalled();
  expect(invoke.mock.calls).toEqual(
    ref === selected ? [['one_off_file_path', { id: selected.slice(9) }, undefined]] : []
  );
  fireEvent.click(screen.getByText('Entirely different label'));
  const dialog = within(await screen.findByRole('dialog'));
  const heading = await dialog.findByRole('heading', { name: file });
  expect(heading.nextElementSibling).toHaveTextContent(expected);
  const scroller = heading.parentElement!;
  expect(scroller).toHaveAttribute('tabindex', '0');
  const copy = dialog.getByRole('button', { name: 'Copy path' });
  expect(scroller).not.toContainElement(copy);
  expect(scroller).not.toContainElement(dialog.getByRole('button', { name: 'Close preview' }));
  fireEvent.click(copy);
  await dialog.findByTitle('Path copied!');
  expect(writeText.mock.calls).toEqual([[expected], [expected]]);
});
it('copies the decoded path from an editable chip without changing its markdown', async () => {
  const writeText = clipboard();
  const onChange = vi.fn();
  render(
    <ChipEditableInput
      value={markdown(path)}
      onChange={onChange}
      allowInlineParse
      enableNodeMentions={false}
    />
  );
  fireEvent.mouseDown(await screen.findByRole('button', { name: 'Copy path' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(path));
  expect(onChange).not.toHaveBeenCalled();
});
it('never substitutes the label or internal ID for an unavailable file', async () => {
  const writeText = clipboard();
  const invoke = vi.fn().mockRejectedValue('Unknown file reference');
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  render(<MarkdownRenderer content={markdown(selected)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy path' }));
  fireEvent.click(screen.getByText('Entirely different label'));
  await screen.findByText('This file is unavailable.');
  expect(screen.queryByTitle('Path copied!')).not.toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).queryByTitle('Copy path')).not.toBeInTheDocument();
  expect(writeText).not.toHaveBeenCalled();
  expect(api.getContentByPath).not.toHaveBeenCalled();
});

it('reports blocked clipboard access without showing a copied state', async () => {
  const writeText = clipboard();
  writeText.mockRejectedValue(new DOMException('Access denied', 'NotAllowedError'));
  render(<MarkdownRenderer content={markdown(path)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy path' }));
  await waitFor(() => expect(showToast).toHaveBeenCalledWith('Could not copy to the clipboard.'));
  expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
});

it('copies the same message path before and after opening its preview, without copying an internal ID', async () => {
  const writeText = clipboard();
  const invoke = vi.fn(async (cmd) => {
    if (cmd === 'approve_one_off_file') return { id: selected.slice(9), name: file };
    if (cmd === 'read_one_off_file')
      return { path, name: file, sizeBytes: 7, content: 'allowed', reason: null };
    throw Error(cmd);
  });
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  api.getContentByPath.mockResolvedValue({
    relativePath: file,
    reason: 'missing',
    previewable: false,
    content: null,
  });
  render(<MarkdownRenderer messageKey="thread:fixture" content={markdown(path)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy path' }));
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Entirely different label'));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText('allowed');
  fireEvent.click(dialog.getByRole('button', { name: 'Copy path' }));
  expect(writeText.mock.calls).toEqual([[path], [path]]);
  const scope = { chipKey: expect.any(String), expectedPath: path };
  expect(invoke.mock.calls).toEqual([
    ['approve_one_off_file', scope, undefined],
    ['read_one_off_file', { ...scope, id: selected.slice(9) }, undefined],
  ]);
});

it('distinguishes file and folder chips by icon even when both have the same label', async () => {
  const value = '[item](file:/project/item) [item](folder:/project/item)';
  const { container } = render(
    <>
      <MarkdownRenderer content={value} />
      <ChipEditableInput
        value={value}
        onChange={vi.fn()}
        allowInlineParse
        enableNodeMentions={false}
      />
    </>
  );
  await waitFor(() => {
    const files = container.querySelectorAll('.md-chip-file > svg');
    const folders = container.querySelectorAll('.md-chip-folder > svg');
    expect(files).toHaveLength(2);
    expect(folders).toHaveLength(2);
    expect(files[0]?.innerHTML).not.toBe(folders[0]?.innerHTML);
  });
});
