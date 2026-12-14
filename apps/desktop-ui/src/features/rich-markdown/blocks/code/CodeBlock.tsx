import type { MouseEvent, ReactNode } from 'react';
import { CodeCopyButton } from './CodeCopyButton';
import styles from './CodeBlock.module.scss';

interface CodeBlockProps {
  /** The exact text Copy writes to the clipboard. */
  source: string;
  language?: string;
  /** The displayed code: a `<pre>` in the renderer, the editable content in the editor. */
  children: ReactNode;
  /**
   * `false` makes the header call `preventDefault` on mousedown, so a press
   * on the label or Copy keeps the focus and selection of the surface around
   * it. In either mode the header is `contentEditable={false}` and carries
   * `data-code-block-header`, so a host editor can recognize presses on it.
   * The rich editor leaves this at the default and decides at press time
   * (CodeBlockNodeView), since its editability can change after the block
   * renders.
   */
  readOnly?: boolean;
}

const keepEditorFocus = (event: MouseEvent) => event.preventDefault();

export function CodeBlock({ source, language, children, readOnly = true }: CodeBlockProps) {
  return (
    <div className={styles.codeBlock}>
      <div
        className={styles.codeHeader}
        contentEditable={false}
        data-code-block-header=""
        onMouseDown={readOnly ? undefined : keepEditorFocus}
      >
        <span className={styles.codeLanguage}>{language || 'Plain text'}</span>
        <CodeCopyButton source={source} variant="header" />
      </div>
      {children}
    </div>
  );
}
