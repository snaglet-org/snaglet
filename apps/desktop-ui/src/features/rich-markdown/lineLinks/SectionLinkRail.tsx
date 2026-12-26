import { useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { CopyToClipboardButton } from '@desktop/components';
import { showToast } from '@desktop/utils/toast';
import { headingLinkMarkdown, LinkIcon } from './CopyLineLinkButton';
import { useSectionRail } from './useSectionRail';
import styles from './SectionLinkRail.module.scss';

interface SectionLinkRailProps {
  editor: Editor;
  markdown: string;
  docId: string;
  docTitle: string;
  showLineNumbers?: boolean;
}

export function SectionLinkRail({
  editor,
  markdown,
  docId,
  docTitle,
  showLineNumbers = false,
}: SectionLinkRailProps) {
  const track = useRef<HTMLDivElement>(null);
  const { markers, numbers, hoveredLine } = useSectionRail(
    editor,
    markdown,
    showLineNumbers,
    track
  );
  const [hovered, setHovered] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const active = markers.find((m) => m.heading === (hovered ?? focused));

  const first = markers[0];
  const last = markers[markers.length - 1];
  return (
    <div className={styles.viewport}>
      <div
        ref={track}
        className={styles.track}
        onWheel={(event) => {
          if (!event.ctrlKey) editor.view.dom.scrollTop += event.deltaY;
        }}
      >
        {first && last && (
          <div
            className={styles.line}
            style={{ top: first.center, height: last.center - first.center }}
          />
        )}
        {numbers.map(({ line, center }) => (
          <span key={line} className={styles.number} style={{ top: center }} aria-hidden="true">
            {line}
          </span>
        ))}
        {active?.preview && (
          <div
            key={active.line}
            className={styles.preview}
            style={active.preview}
            data-testid="section-preview"
          />
        )}
        {markers.map(({ heading, center, preview, level, text, ref, line }) => {
          const title = `${preview ? 'Copy section link' : 'Copy link'} to ${text}`;
          return (
            <CopyToClipboardButton
              key={`${ref.level ?? ''}:${ref.slug}`}
              className={styles.marker}
              style={{ top: center }}
              value={headingLinkMarkdown(docId, docTitle, text, { heading: ref })}
              idleTitle={title}
              copiedTitle="Link copied"
              aria-label={title}
              data-testid="copy-heading-link"
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHovered(heading)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => {
                setFocused(heading);
                heading.scrollIntoView?.({ block: 'nearest' });
              }}
              onBlur={() => setFocused(null)}
              onCopyError={() => showToast("Couldn't copy link")}
              idleContent={
                <>
                  {showLineNumbers || hoveredLine === line ? (
                    <span className={styles.number} aria-hidden="true">
                      {line}
                    </span>
                  ) : (
                    <span className={styles.tick} style={{ width: Math.max(6, 16 - level * 2) }} />
                  )}
                  <span className={styles.link}>
                    <LinkIcon />
                  </span>
                </>
              }
            />
          );
        })}
      </div>
    </div>
  );
}
