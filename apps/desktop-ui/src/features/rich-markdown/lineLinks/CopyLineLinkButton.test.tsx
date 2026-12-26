import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceEditor } from '../workspace-editor/WorkspaceEditor';
import { headingLinkMarkdown, lineLinkMarkdown } from './CopyLineLinkButton';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

vi.mock('@desktop/features/rich-markdown/editor', () => ({
  ChipEditableInput: () => <div data-testid="mock-rich-editor" />,
}));

afterEach(() => {
  vi.restoreAllMocks();
});

const DOC = 'doc-1111111111111-aaaaaaaaa';
const MD = '# Scraping\n\nFirecrawl handles the crawl\nand returns markdown.';

describe('copy line link', () => {
  it('formats a heading chip with the heading text', () => {
    expect(
      headingLinkMarkdown(DOC, 'Penny', 'Rate limits', {
        heading: { slug: 'rate-limits', level: 3 },
      })
    ).toBe(`[Penny › Rate limits](${DOC}#h3=rate-limits)`);
  });

  it('formats a chip with the title and line label', () => {
    expect(lineLinkMarkdown(DOC, 'Penny', { startLine: 3, endLine: 4 })).toBe(
      `[Penny › L3–4](${DOC}#L3-L4)`
    );
  });

  it('selecting text in source mode floats a button that copies its line link', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(
      <WorkspaceEditor
        kind="doc-body"
        savedValue={MD}
        onSave={vi.fn()}
        sourceMode
        lineLinks={{ docId: DOC, docTitle: 'Penny' }}
      />
    );
    const ta = screen.getByTestId('workspace-editor-source-textarea') as HTMLTextAreaElement;
    expect(screen.queryByTestId('copy-line-link')).toBeNull();

    const start = MD.indexOf('handles');
    act(() => {
      ta.focus();
      ta.setSelectionRange(start, start + 'handles the crawl'.length);
    });
    fireEvent.keyUp(ta, { key: 'Shift' });

    const button = await screen.findByTestId('copy-line-link');
    expect(button).toHaveAccessibleName(/^Copy link to /);
    expect(screen.getByText('L3')).toBeInTheDocument();
    expect(button.textContent).toBe('');
    await user.click(button);
    expect(button).toHaveAttribute('title', 'Link copied');
    expect(button.textContent).toBe('');
    expect(writeText).toHaveBeenCalledWith(`[Penny › L3:11–3:27](${DOC}#L3:11-L3:27)`);

    ta.setSelectionRange(start, MD.length);
    fireEvent.keyUp(ta, { key: 'Shift' });
    expect(await screen.findByTestId('copy-line-link')).toHaveAttribute(
      'title',
      expect.stringMatching(/^Copy link to /)
    );
  });

  it('keeps raw line numbers out of the draft and shows the selected range', async () => {
    render(
      <WorkspaceEditor
        kind="doc-body"
        savedValue={MD}
        onSave={vi.fn()}
        sourceMode
        lineLinks={{ docId: DOC, docTitle: 'Penny' }}
      />
    );
    const area = screen.getByTestId('workspace-editor-source-textarea') as HTMLTextAreaElement;
    const backdrop = screen.getByTestId('workspace-editor-source-highlight');
    const lines = backdrop.querySelectorAll('[data-line-number]');
    expect(Array.from(lines, (el) => el.getAttribute('data-line-number'))).toEqual([
      '1',
      '2',
      '3',
      '4',
    ]);
    lines.forEach((el, i) => {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 20, 400, 20));
    });
    fireEvent.mouseMove(area, { clientY: 25 });
    expect(lines[1]).toHaveAttribute('data-hovered');
    fireEvent.scroll(area);
    expect(lines[1]).not.toHaveAttribute('data-hovered');
    expect(backdrop.textContent).toBe(MD);
    expect(area.value).toBe(MD);
    act(() => {
      area.focus();
      area.setSelectionRange(MD.indexOf('handles'), MD.length);
    });
    fireEvent.keyUp(area, { key: 'Shift' });
    expect(await screen.findByText('L3–4')).toBeInTheDocument();
  });

  it('leaves copy controls and numbers out of editors without line links', () => {
    render(<WorkspaceEditor kind="doc-body" savedValue={MD} onSave={vi.fn()} sourceMode />);
    const ta = screen.getByTestId('workspace-editor-source-textarea') as HTMLTextAreaElement;
    act(() => {
      ta.focus();
      ta.setSelectionRange(0, 5);
    });
    fireEvent.keyUp(ta, { key: 'Shift' });
    expect(screen.queryByTestId('copy-line-link')).toBeNull();
    expect(
      screen.getByTestId('workspace-editor-source-highlight').querySelector('[data-line-number]')
    ).toBeNull();
  });
});
