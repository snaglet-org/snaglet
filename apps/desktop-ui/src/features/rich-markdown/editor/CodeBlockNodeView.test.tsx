import { useEffect, useRef, type FC } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

// The diagram renderer has its own tests; here it is a probe for the source
// the node view hands it.
vi.mock('@desktop/features/rich-markdown/renderer/mermaid/MermaidDiagram', () => ({
  MermaidDiagram: ({ source }: { source: string }) => (
    <div data-testid="mermaid-diagram" data-source={source} />
  ),
}));

import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { buildChipEditableExtensions, createSubmitExtension } from './chipEditableInput.extensions';
import { createChipEditorProps } from './chipEditableInput.editorProps';
import { docToRichMarkdown, richMarkdownToDoc } from './richMarkdown';

/**
 * The rich editor's code blocks use the shared CodeBlock frame: a language
 * label and Copy above the editable code. The header is outside the document,
 * so it never changes the selection or the markdown.
 */

beforeAll(() => {
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

function richExtensions() {
  const ref = <T,>(value: T) => ({ current: value });
  return buildChipEditableExtensions({
    submitExtension: createSubmitExtension({
      onSubmitRef: ref<(() => void) | undefined>(undefined),
      multilineRef: ref(true),
      submitOnEnterRef: ref(false),
      richBlocksRef: ref(true),
      mentionStateRef: ref(null),
      slashStateRef: ref(null),
    }),
    richBlocks: true,
    dropcursorConfig: { width: 2, color: false, class: 'snaglet-dropcursor' },
    multiline: true,
    allowInlineParse: true,
  });
}

/** Mount an editor with the rich extension set and load `markdown` the way
 *  ChipEditableInput does (richMarkdownToDoc → setContent, no emitUpdate). */
function mountEditor(markdown: string, { editable = true } = {}): Promise<Editor> {
  return new Promise((resolve) => {
    const Harness: FC = () => {
      const editor = useEditor({
        extensions: richExtensions(),
        content: '',
        editable,
        editorProps: createChipEditorProps({
          richBlocks: true,
          multiline: true,
          slashStateRef: { current: null },
          mentionStateRef: { current: null },
          slashMenuRef: { current: null },
          mentionSearchRef: { current: null },
          setMentionState: () => {},
          setSlashState: () => {},
        }),
      });
      const loaded = useRef(false);
      useEffect(() => {
        if (!editor || loaded.current) return;
        loaded.current = true;
        editor.commands.setContent(
          richMarkdownToDoc(markdown, editor.schema, { parseBareIds: true }),
          { emitUpdate: false }
        );
        resolve(editor);
      }, [editor]);
      return <EditorContent editor={editor} />;
    };
    render(<Harness />);
  });
}

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;
const CODE = 'const answer = 42;\n\tconsole.log(answer);  ';
const headers = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-code-block-header]'));

/** Like `querySelector`, but fails the test instead of returning null. */
function query<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`No element matches ${selector}`);
  return found;
}

function firstNodeText(editor: Editor): string {
  const first = editor.state.doc.firstChild;
  if (!first) throw new Error('The doc is empty');
  return first.textContent;
}

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}

describe('code block header in the rich editor', () => {
  it('shows the language label and Copy above the editable code, outside the editable content', async () => {
    await mountEditor(fence('ts', CODE));
    await waitFor(() => expect(headers()).toHaveLength(1));
    const header = headers()[0];

    expect(within(header).getByText('ts')).toBeVisible();
    expect(within(header).getByRole('button', { name: 'Copy code' })).toBeVisible();
    expect(header).toHaveAttribute('contenteditable', 'false');
    const code = query(document, 'pre > code.language-ts');
    expect(code.closest('[contenteditable="true"]')).not.toBeNull();
    expect(header.contains(code)).toBe(false);
  });

  it('labels a fence without a language as plain text', async () => {
    await mountEditor(fence('', 'just some text'));
    await waitFor(() => expect(headers()).toHaveLength(1));
    expect(within(headers()[0]).getByText('Plain text')).toBeVisible();
  });

  it('copies the node text without moving the selection or changing the doc', async () => {
    const writeText = stubClipboard();
    const markdown = `${fence('ts', CODE)}\n\nAfter.`;
    const editor = await mountEditor(markdown);
    await waitFor(() => expect(headers()).toHaveLength(1));
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    const before = editor.state.selection.toJSON();
    // jsdom has no layout: report the press as landing inside the code block.
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 2, inside: 0 });

    const copy = within(headers()[0]).getByRole('button', { name: 'Copy code' });
    let notPrevented = true;
    await act(async () => {
      notPrevented = fireEvent.mouseDown(copy, { button: 0, detail: 1, clientX: 10, clientY: 10 });
      fireEvent.mouseUp(copy, { button: 0, detail: 1, clientX: 10, clientY: 10 });
      fireEvent.click(copy, { button: 0, detail: 1, clientX: 10, clientY: 10 });
    });

    expect(notPrevented).toBe(false);
    expect(writeText).toHaveBeenCalledWith(firstNodeText(editor));
    expect(writeText).toHaveBeenCalledWith(CODE);
    expect(editor.state.selection.toJSON()).toEqual(before);
    expect(docToRichMarkdown(editor)).toBe(markdown);
  });

  it('keeps ProseMirror out of presses on the header, so they never select or drag the block', async () => {
    const editor = await mountEditor(`${fence('ts', CODE)}\n\nAfter.`);
    await waitFor(() => expect(headers()).toHaveLength(1));
    act(() => {
      editor.commands.setNodeSelection(0);
    });
    const before = editor.state.selection.toJSON();
    // ProseMirror's own press handling starts by locating the press; a press
    // it leaves alone never asks. jsdom has no layout, so report a hit inside
    // the code block for any press that does ask.
    const locate = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 2, inside: 0 });

    const header = headers()[0];
    for (const target of [
      within(header).getByText('ts'),
      within(header).getByRole('button', { name: 'Copy code' }),
    ]) {
      act(() => {
        fireEvent.mouseDown(target, { button: 0, detail: 1, clientX: 10, clientY: 10 });
        fireEvent.mouseUp(target, { button: 0, detail: 1, clientX: 10, clientY: 10 });
      });
    }
    expect(locate).not.toHaveBeenCalled();
    expect(editor.state.selection.toJSON()).toEqual(before);

    // The same press on the code itself does reach ProseMirror.
    act(() => {
      fireEvent.mouseDown(query(document, 'pre > code'), { button: 0, detail: 1 });
    });
    expect(locate).toHaveBeenCalled();
  });

  it('copies the code as edited, not as loaded', async () => {
    const writeText = stubClipboard();
    const editor = await mountEditor(fence('ts', 'const a = 1;'));
    await waitFor(() => expect(headers()).toHaveLength(1));
    act(() => {
      const end = firstNodeText(editor).length + 1;
      editor
        .chain()
        .setTextSelection(end)
        .insertContent({ type: 'text', text: '\nconst b = 2;' })
        .run();
    });

    await act(async () => {
      fireEvent.click(within(headers()[0]).getByRole('button', { name: 'Copy code' }));
    });
    expect(writeText).toHaveBeenCalledWith('const a = 1;\nconst b = 2;');
  });

  it('shows the header in a read-only editor, and Copy still works', async () => {
    const writeText = stubClipboard();
    const editor = await mountEditor(fence('py', 'print("hi")'), { editable: false });
    await waitFor(() => expect(headers()).toHaveLength(1));

    expect(editor.isEditable).toBe(false);
    expect(within(headers()[0]).getByText('py')).toBeVisible();
    await act(async () => {
      fireEvent.click(within(headers()[0]).getByRole('button', { name: 'Copy code' }));
    });
    expect(writeText).toHaveBeenCalledWith('print("hi")');
  });

  it('keeps ProseMirror out of header presses in a read-only editor too', async () => {
    const editor = await mountEditor(fence('py', 'print("hi")'), { editable: false });
    await waitFor(() => expect(headers()).toHaveLength(1));
    const locate = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 2, inside: 0 });

    const label = within(headers()[0]).getByText('py');
    act(() => {
      fireEvent.mouseDown(label, { button: 0, detail: 1, clientX: 10, clientY: 10 });
      fireEvent.mouseUp(label, { button: 0, detail: 1, clientX: 10, clientY: 10 });
    });
    expect(locate).not.toHaveBeenCalled();
  });

  it('keeps the caret on a header press once a read-only editor becomes editable', async () => {
    // The composer mounts disabled until it is ready, then calls setEditable
    // without re-rendering existing blocks.
    const editor = await mountEditor(fence('py', 'print("hi")'), { editable: false });
    await waitFor(() => expect(headers()).toHaveLength(1));
    const copy = within(headers()[0]).getByRole('button', { name: 'Copy code' });
    expect(fireEvent.mouseDown(copy, { button: 0, detail: 1 })).toBe(true);

    act(() => {
      editor.setEditable(true, false);
    });
    expect(fireEvent.mouseDown(copy, { button: 0, detail: 1 })).toBe(false);
  });

  it('keeps the Mermaid source disclosure and diagram preview, with the header on the source', async () => {
    const flow = 'graph TD\n  A --> B';
    await mountEditor(fence('mermaid', flow));
    await waitFor(() => expect(screen.queryAllByTestId('mermaid-diagram')).toHaveLength(1));

    const details = screen.getByText('Edit diagram source').closest('details');
    if (!details) throw new Error('No source disclosure');
    expect(details.querySelector('[data-code-block-header]')).not.toBeNull();
    expect(query(details, 'pre > code.language-mermaid')).toHaveTextContent('A --> B');
    const preview = screen.getByTestId('mermaid-diagram').closest('[data-mermaid-preview]');
    if (!preview) throw new Error('No diagram preview');
    expect(preview).toHaveAttribute('contenteditable', 'false');
    expect(preview.querySelector('[data-code-block-header]')).toBeNull();
  });
});

describe('code block header keeps the markdown byte-for-byte', () => {
  const cases: Array<[string, string]> = [
    ['labeled fence', fence('ts', CODE)],
    ['unlabeled fence', fence('', 'just some text')],
    ['fence between prose', `# Title\n\nBefore.\n\n${fence('sh', 'echo "x"')}\n\nAfter.`],
    ['two fences', `${fence('js', 'a();')}\n\n${fence('css', '.x { color: red; }')}`],
  ];

  it.each(cases)('%s: mounting then serializing does not rewrite the source', async (_name, md) => {
    const editor = await mountEditor(md);
    await waitFor(() => expect(headers().length).toBeGreaterThan(0));
    expect(docToRichMarkdown(editor)).toBe(md);
  });
});
