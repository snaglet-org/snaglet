/**
 * Blur closes the mention and slash menus after a short delay. The editor can
 * be destroyed inside that delay (its pane closes, or a test ends), and the
 * delayed close must then do nothing: it used to set React state after the
 * test environment was torn down, which failed the whole suite with
 * "window is not defined".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '@tiptap/pm/view';
import { createChipEditorProps } from './chipEditableInput.editorProps';

function setup() {
  const setMentionState = vi.fn();
  const setSlashState = vi.fn();
  const editorProps = createChipEditorProps({
    richBlocks: false,
    multiline: true,
    slashStateRef: { current: null },
    mentionStateRef: { current: null },
    slashMenuRef: { current: null },
    mentionSearchRef: { current: null },
    setMentionState,
    setSlashState,
  });
  const blur = (view: EditorView) =>
    editorProps.handleDOMEvents?.blur?.call(editorProps, view, new FocusEvent('blur'));
  return { blur, setMentionState, setSlashState };
}

describe('chip editor blur', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes the mention and slash menus shortly after blur', () => {
    const { blur, setMentionState, setSlashState } = setup();
    blur({ isDestroyed: false } as unknown as EditorView);
    expect(setMentionState).not.toHaveBeenCalled();
    vi.advanceTimersByTime(120);
    expect(setMentionState).toHaveBeenCalledWith(null);
    expect(setSlashState).toHaveBeenCalledWith(null);
  });

  it('does nothing when the editor was destroyed before the delay ran out', () => {
    const { blur, setMentionState, setSlashState } = setup();
    const view = { isDestroyed: false } as { isDestroyed: boolean };
    blur(view as unknown as EditorView);
    view.isDestroyed = true;
    vi.advanceTimersByTime(120);
    expect(setMentionState).not.toHaveBeenCalled();
    expect(setSlashState).not.toHaveBeenCalled();
  });
});
