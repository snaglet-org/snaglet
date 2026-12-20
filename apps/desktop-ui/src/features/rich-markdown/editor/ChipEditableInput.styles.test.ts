import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(
  resolve(process.cwd(), 'src/features/rich-markdown/editor/ChipEditableInput.module.scss'),
  'utf8'
);

/** The stylesheet without comments, so only real selectors are checked. */
const rules = styles.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('ChipEditableInput placeholder styles', () => {
  it("targets Tiptap's unhashed empty-editor class so placeholders render", () => {
    // CSS modules rename every local class; Tiptap adds `is-editor-empty`
    // itself, so a bare `.is-editor-empty` selector would never match.
    expect(rules).toMatch(
      /p:global\(\.is-editor-empty\):first-child::before\s*\{[^}]*content: attr\(data-placeholder\)/
    );
    expect(rules.replace(/:global\(\.is-editor-empty\)/g, '')).not.toContain('.is-editor-empty');
  });
});

describe('table control styles', () => {
  /** The last rule for a selector follows any shared declarations. */
  const block = (selector: string) => {
    const at = rules.lastIndexOf(`${selector} {`);
    expect(at).toBeGreaterThanOrEqual(0);
    return rules.slice(at, rules.indexOf('}', at));
  };

  it('reserves a right-aligned row for Expand and × above the scrolling table', () => {
    const frame = block(':global(.tableFrame)');
    expect(frame).toContain('display: grid;');
    expect(frame).toContain('grid-template-columns: 1fr auto;');
    expect(frame).toContain('max-width: 100%;');

    const wrapper = block(':global(.tableWrapper)');
    expect(wrapper).toContain('grid-row: 2;');
    expect(wrapper).toContain('grid-column: 1 / -1;');
    expect(wrapper).toContain('overflow-x: auto;');

    const expand = block(':global(.tableBar)');
    expect(expand).toContain('grid-column: 1;');
    expect(expand).toContain('justify-self: end;');
    expect(block(':global(.tableDelete)')).toContain('grid-column: 2;');
  });

  it('keeps the controls in flow while hidden so showing them cannot move the table', () => {
    const shared = block(':global(.tableDelete),\n  :global(.tableBar)');
    expect(shared).toContain('grid-row: 1;');
    expect(shared).toContain('opacity: 0;');
    expect(shared).toContain('pointer-events: none;');
    expect(shared).not.toMatch(/position: absolute|display: none/);
  });
});
