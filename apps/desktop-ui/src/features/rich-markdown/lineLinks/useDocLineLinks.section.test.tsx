import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { installEditorDomShims } from '../editor/richEditor.testHarness';
import { WorkspaceEditor } from '../workspace-editor/WorkspaceEditor';

vi.mock('@desktop/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@desktop/utils/api')>();
  return { ...actual, agentsApi: { ...actual.agentsApi, list: vi.fn(async () => []) } };
});

beforeAll(installEditorDomShims);
afterEach(() => {
  vi.restoreAllMocks();
});

const docId = 'doc-1111111111111-aaaaaaaaa';

async function mount(
  markdown = '## Notes\n\nFirst.\n\n### Details\n\nNested.\n\n## Notes\n\nLast.',
  showLineNumbers = false
) {
  const onSave = vi.fn();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const parent = this.parentElement;
    const index = parent?.classList.contains('ProseMirror')
      ? Array.from(parent.children).indexOf(this)
      : -1;
    return new DOMRect(0, (index + 1) * 30, 400, 20);
  });
  render(
    <WorkspaceEditor
      kind="doc-body"
      savedValue={markdown}
      onSave={onSave}
      lineLinks={{ docId, docTitle: 'Plan', showLineNumbers }}
    />
  );
  const body = await screen.findByRole('textbox', { name: 'Doc body' });
  const headings = await screen.findAllByRole('heading', { name: 'Notes' });
  const markers = await screen.findAllByTestId('copy-heading-link');
  return { headings, markers, body, onSave };
}

it('shows one marker per heading and leaves the text quiet while reading', async () => {
  const { headings, markers, body } = await mount();
  expect(markers).toHaveLength(3);
  expect(markers.every((marker) => !body.contains(marker))).toBe(true);
  fireEvent.mouseMove(headings[0]);
  expect(screen.queryByTestId('section-preview')).toBeNull();
  expect(markers[0]).toHaveStyle({ top: '40px' });
  expect(markers[1]).toHaveStyle({ top: '100px' });
  body.scrollTop = 50;
  fireEvent.scroll(body);
  expect(markers[0].parentElement).toHaveStyle({ transform: 'translateY(-50px)' });
});

it('shows the source line of a wrapped paragraph only while hovering it', async () => {
  const { body, onSave } = await mount();
  const paragraph = screen.getByText('First.');
  vi.spyOn(paragraph, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 400, 28));
  expect(screen.queryByText('3')).toBeNull();
  fireEvent.mouseMove(paragraph, { clientY: 86 });
  const number = screen.getByText('3');
  expect(number).toHaveStyle({ top: '70px' });
  expect(body.contains(number)).toBe(false);
  fireEvent.mouseMove(body, { clientY: 89 });
  expect(screen.queryByText('3')).toBeNull();
  fireEvent.mouseMove(paragraph, { clientY: 65 });
  fireEvent.mouseLeave(body);
  expect(screen.queryByText('3')).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

it('keeps source numbers visible across blank lines and preserves section previews', async () => {
  const { markers, onSave } = await mount(undefined, true);
  expect(markers.map((marker) => marker.textContent)).toEqual(['1', '5', '9']);
  for (const line of ['3', '7', '11']) expect(screen.getByText(line)).toBeInTheDocument();
  expect(screen.queryByText('2')).toBeNull();
  fireEvent.mouseEnter(markers[1]);
  expect(screen.getByTestId('section-preview')).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
});

it('numbers a document without headings', async () => {
  render(
    <WorkspaceEditor
      kind="doc-body"
      savedValue={'Hello.\n\nWorld.'}
      onSave={vi.fn()}
      lineLinks={{ docId, docTitle: 'Plan', showLineNumbers: true }}
    />
  );
  expect(await screen.findByText('3')).toBeInTheDocument();
  expect(screen.queryByTestId('copy-heading-link')).toBeNull();
});

it('keeps consecutive and final standalone headings linkable without a frame', async () => {
  const { markers } = await mount('## Notes\n\n## Notes');
  expect(markers).toHaveLength(2);
  for (const marker of markers) {
    fireEvent.mouseEnter(marker);
    expect(marker).toHaveAccessibleName('Copy link to Notes');
    expect(screen.queryByTestId('section-preview')).toBeNull();
    fireEvent.mouseLeave(marker);
  }
});

it('previews the full section on hover and the nested section on focus', async () => {
  const { markers, body, onSave } = await mount();
  fireEvent.mouseEnter(markers[0]);
  const frame = screen.getByTestId('section-preview');
  expect(frame).toHaveStyle({ top: '30px', height: '110px' });
  expect(body.contains(frame)).toBe(false);
  fireEvent.mouseLeave(markers[0]);
  expect(screen.queryByTestId('section-preview')).toBeNull();
  fireEvent.focus(markers[1]);
  expect(screen.getByTestId('section-preview')).toHaveStyle({ top: '90px', height: '50px' });
  fireEvent.blur(markers[1]);
  expect(screen.queryByTestId('section-preview')).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

it('copies the repeated heading’s own link and confirms it on its marker', async () => {
  const { markers } = await mount();
  const writeText = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    fireEvent.click(markers[2]);
    expect(await screen.findByTitle('Link copied')).toBe(markers[2]);
    expect(writeText).toHaveBeenCalledWith(`[Plan › Notes](${docId}#h=notes-1)`);
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
