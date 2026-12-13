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
   * `false` when the block sits in an editable surface. The header then
   * calls `preventDefault` on mousedown, so a press on the label or Copy
   * keeps the editor's focus and selection and never reaches ProseMirror.
   * In either mode the header is `contentEditable={false}` and carries
   * `data-code-block-header`, so a host editor can recognize presses on it
   * when it isn't editable.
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
