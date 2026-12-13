import type { FC } from 'react';
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { CodeBlock } from '@desktop/features/rich-markdown/blocks/code';
import { isMermaidBlock } from '@desktop/features/rich-markdown/renderer/isMermaidBlock';
import { MermaidDiagram } from '@desktop/features/rich-markdown/renderer/MermaidDiagram';

/**
 * React NodeView for the rich editor's `codeBlock`. The code keeps
 * StarterKit's `<pre><code class="language-…">` shape inside the shared
 * `CodeBlock` frame, whose header (language label and Copy) sits outside the
 * editable content and never writes to the document. Copy writes the node's
 * current text. For a Mermaid block (`isMermaidBlock`) the framed source sits
 * in a disclosure and the diagram renders below it in a
 * `contentEditable={false}` region, so the caret can't enter it and
 * ProseMirror ignores its DOM.
 */
export const CodeBlockNodeView: FC<NodeViewProps> = ({ node, editor, extension }) => {
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : null;
  const source = node.textContent;
  const options = extension.options as {
    languageClassPrefix?: string | null;
    HTMLAttributes?: Record<string, unknown>;
  };
  const prefix = options.languageClassPrefix ?? 'language-';
  const preview = isMermaidBlock(language, source);

  const code = (
    <CodeBlock source={source} language={language ?? undefined} readOnly={!editor.isEditable}>
      <pre {...(options.HTMLAttributes ?? {})}>
        <NodeViewContent<'code'>
          as="code"
          className={language ? `${prefix}${language}` : undefined}
        />
      </pre>
    </CodeBlock>
  );

  return (
    <NodeViewWrapper as="div" data-code-block="" data-language={language ?? undefined}>
      {preview ? (
        <details>
          <summary contentEditable={false}>Edit diagram source</summary>
          {code}
        </details>
      ) : (
        code
      )}
      {preview && (
        <div contentEditable={false} data-mermaid-preview="" aria-label="Diagram preview">
          <MermaidDiagram source={source} showSource={false} />
        </div>
      )}
    </NodeViewWrapper>
  );
};
