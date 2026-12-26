import type { FC } from 'react';
import { createPortal } from 'react-dom';
import { CopyToClipboardButton } from '@desktop/components';
import { showToast } from '@desktop/utils/toast';
import { fixedLayerScale, fixedLayerViewport, toFixedLayer } from '@desktop/utils/cssZoom';
import { escapeChipTitle } from '@desktop/utils/nodeChip';
import {
  docAnchorLabel,
  formatHeadingFragment,
  lineRefLabel,
  withLineRef,
  type DocAnchor,
  type LineRef,
} from '@snaglet/shared/utils';
import styles from './CopyLineLinkButton.module.scss';

/** Rect (viewport px) the selection occupies. */
export interface SelectionAnchor {
  top: number;
  left: number;
  right: number;
}

/** The chip markdown for a line link: `[Doc title › L12–20](doc-…#L12-L20)`. */
export function lineLinkMarkdown(docId: string, docTitle: string, lines: LineRef): string {
  const label = `${docTitle || 'Untitled doc'} › ${lineRefLabel(lines)}`;
  return `[${escapeChipTitle(label)}](${withLineRef(docId, lines)})`;
}

/** The chip markdown for a heading link: `[Doc title › Rate limits](doc-…#h=rate-limits)`. */
export function headingLinkMarkdown(
  docId: string,
  docTitle: string,
  headingText: string,
  anchor: Extract<DocAnchor, { heading: unknown }>
): string {
  const label = `${docTitle || 'Untitled doc'} › ${headingText || anchor.heading.slug}`;
  return `[${escapeChipTitle(label)}](${docId}#${formatHeadingFragment(anchor.heading)})`;
}

function selectionPlacement(anchor: SelectionAnchor) {
  const scale = fixedLayerScale();
  const size = 24 * scale;
  const gap = 5 * scale;
  const edge = size / 2 + gap;
  const center = (anchor.left + anchor.right) / 2;
  const { width } = fixedLayerViewport();
  const left = Math.min(Math.max(edge, center), width - edge);
  const above = anchor.top - size - gap;
  const top = above < gap ? anchor.top + size : above;
  return {
    style: toFixedLayer({ top, left, width: size, height: size }),
    side: center > width / 2 ? 'left' : 'right',
  };
}

export function LinkIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path
        d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.1 9.2a2.6 2.6 0 0 0 3.7 3.7l.9-.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export const CopyLineLinkButton: FC<{
  anchor: SelectionAnchor;
  docId: string;
  docTitle: string;
  lines: LineRef;
  target: DocAnchor;
  headingText?: string;
}> = ({ anchor, docId, docTitle, lines, target, headingText }) => {
  const { style, side } = selectionPlacement(anchor);
  const title = `Copy link to ${docAnchorLabel(target, lineRefLabel)}`;
  const value =
    'heading' in target
      ? headingLinkMarkdown(docId, docTitle, headingText ?? '', target)
      : lineLinkMarkdown(docId, docTitle, target.lines);
  return createPortal(
    <div className={styles.selection} style={style}>
      <span className={styles.range} data-side={side}>
        {lineRefLabel({ startLine: lines.startLine, endLine: lines.endLine })}
      </span>
      <CopyToClipboardButton
        key={value}
        value={value}
        className={styles.selectionButton}
        onMouseDown={(event) => event.preventDefault()}
        onCopyError={() => showToast("Couldn't copy link")}
        idleTitle={title}
        copiedTitle="Link copied"
        aria-label={title}
        data-testid={'heading' in target ? 'copy-heading-link' : 'copy-line-link'}
        idleContent={<LinkIcon />}
      />
    </div>,
    document.body
  );
};
