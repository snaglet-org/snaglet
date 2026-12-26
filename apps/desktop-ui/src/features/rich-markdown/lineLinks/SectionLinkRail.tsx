import { useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { CopyToClipboardButton } from '@desktop/components/CopyToClipboardButton';
import { elementPxScale } from '@desktop/utils/cssZoom';
import { showToast } from '@desktop/utils/toast';
import { outlineEntries, type OutlineEntry } from '../outline/docOutline';
import { headingLinkMarkdown, LinkIcon } from './CopyLineLinkButton';
import { trackLineHover } from './trackLineHover';
import { markdownBlockLines, textblocks } from './lineMap';
import styles from './SectionLinkRail.module.scss';

interface BlockLine {
  line: number;
  element: HTMLElement;
  marker: boolean;
}

interface LineNumber {
  line: number;
  center: number;
}

function firstRowCenter(element: HTMLElement, top: number, height: number) {
  const lineHeight = parseFloat(getComputedStyle(element).lineHeight) || 20;
  return top + Math.min(height, lineHeight) / 2;
}

interface Marker extends OutlineEntry {
  heading: HTMLElement;
  center: number;
  preview: { top: number; left: number; width: number; height: number } | null;
}

function sectionEnd(heading: HTMLElement) {
  // Only siblings belong to this outline. Embedded docs have their own headings.
  let last: Element = heading;
  let hasBody = false;
  for (let el = heading.nextElementSibling; el; el = el.nextElementSibling) {
    if (el.matches('h1, h2, h3, h4, h5, h6')) {
      if (el.tagName <= heading.tagName) break;
    } else if (
      el.matches('p:has(> br.ProseMirror-trailingBreak:only-child)') &&
      !el.textContent?.trim()
    ) {
      continue;
    } else {
      hasBody = true;
    }
    last = el;
  }
  return hasBody ? last : null;
}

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
  showLineNumbers,
}: SectionLinkRailProps) {
  const track = useRef<HTMLDivElement>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [numbers, setNumbers] = useState<LineNumber[]>([]);
  const [hoveredLine, setHoveredLine] = useState<number | null>(null);
  const [hovered, setHovered] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const active = markers.find((m) => m.heading === (hovered ?? focused));

  useLayoutEffect(() => {
    const dom = editor.view.dom;
    const layer = track.current;
    if (!layer) return;
    const syncScroll = () => {
      layer.style.transform = `translateY(${-dom.scrollTop}px)`;
    };
    const entries = new Map(outlineEntries(markdown).map((entry) => [entry.line, entry]));
    const lines = markdownBlockLines(markdown);
    let stopHover: (() => void) | undefined;
    const measure = () => {
      if (editor.isDestroyed) return;
      const blocks = textblocks(editor.state.doc);
      const origin = dom.getBoundingClientRect();
      const scale = elementPxScale(dom);
      const next: Marker[] = [];
      const rows: BlockLine[] = [];
      const pinned: LineNumber[] = [];
      let previousLine = 0;
      for (const [i, block] of blocks.entries()) {
        const line = lines[i]?.start;
        // Table cells share one source line.
        if (!line || line === previousLine) continue;
        previousLine = line;
        const element = editor.view.nodeDOM(block.pos);
        if (!(element instanceof HTMLElement)) continue;
        const entry =
          block.node.type.name === 'heading' && element.parentElement === dom
            ? entries.get(line)
            : undefined;
        if (!showLineNumbers) rows.push({ line, element, marker: !!entry });
        if (!entry && !showLineNumbers) continue;
        const start = element.getBoundingClientRect();
        const top = (start.top - origin.top) / scale + dom.scrollTop;
        const center = firstRowCenter(element, top, start.height / scale);
        if (!entry) {
          pinned.push({ line, center });
          continue;
        }
        const heading = element;
        const last = sectionEnd(heading);
        next.push({
          ...entry,
          heading,
          center,
          preview: last && {
            top,
            left: (start.left - origin.left) / scale,
            width: start.width / scale,
            height: (last.getBoundingClientRect().bottom - start.top) / scale,
          },
        });
      }
      stopHover?.();
      setNumbers(pinned);
      if (!showLineNumbers) {
        stopHover = trackLineHover(
          dom,
          rows.length,
          (i) => rows[i]!.element,
          (i) => {
            const row = rows[i];
            setHoveredLine(row?.marker ? row.line : null);
            if (!row || row.marker) {
              setNumbers([]);
              return;
            }
            const rect = row.element.getBoundingClientRect();
            const top = (rect.top - dom.getBoundingClientRect().top) / scale + dom.scrollTop;
            setNumbers([
              { line: row.line, center: firstRowCenter(row.element, top, rect.height / scale) },
            ]);
          }
        );
      }
      setMarkers(next);
      syncScroll();
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    resize?.observe(dom);
    // Images and embedded blocks can move a heading without resizing the editor.
    for (const child of dom.children) resize?.observe(child);
    schedule();
    editor.on('update', schedule);
    dom.addEventListener('scroll', syncScroll);
    return () => {
      cancelAnimationFrame(frame);
      stopHover?.();
      resize?.disconnect();
      editor.off('update', schedule);
      dom.removeEventListener('scroll', syncScroll);
    };
  }, [editor, markdown, showLineNumbers]);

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
