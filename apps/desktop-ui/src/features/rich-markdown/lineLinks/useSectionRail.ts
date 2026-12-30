import { useLayoutEffect, useState, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { elementPxScale } from '@desktop/utils/cssZoom';
import { outlineEntries, type OutlineEntry } from '../outline/docOutline';
import { markdownBlockLines, textblocks } from './lineMap';
import { trackLineHover } from './trackLineHover';

interface Row {
  line: number;
  element: HTMLElement;
  entry?: OutlineEntry;
}

interface RailLayout {
  markers: Marker[];
  numbers: LineNumber[];
  hoveredLine?: number;
}

interface LineNumber {
  line: number;
  center: number;
}

interface Marker extends OutlineEntry {
  heading: HTMLElement;
  center: number;
  preview: { top: number; left: number; width: number; height: number } | null;
}

function sectionEnd(heading: HTMLElement) {
  // Embedded documents have their own headings, so walk only siblings.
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

function railRows(editor: Editor, markdown: string): Row[] {
  const entries = new Map(outlineEntries(markdown).map((entry) => [entry.line, entry]));
  const lines = markdownBlockLines(markdown);
  const rows: Row[] = [];
  for (const [i, block] of textblocks(editor.state.doc).entries()) {
    const line = lines[i]?.start;
    // All cells in a Markdown table row share one source line.
    if (!line || line === rows[rows.length - 1]?.line) continue;
    const element = editor.view.nodeDOM(block.pos);
    if (!(element instanceof HTMLElement)) continue;
    const entry =
      block.node.type.name === 'heading' && element.parentElement === editor.view.dom
        ? entries.get(line)
        : undefined;
    rows.push({ line, element: element.closest('tr') ?? element, entry });
  }
  return rows;
}

function measureRow(row: Row, origin: DOMRect, scrollTop: number, scale: number) {
  const rect = row.element.getBoundingClientRect();
  const top = (rect.top - origin.top) / scale + scrollTop;
  const lineHeight = parseFloat(getComputedStyle(row.element).lineHeight) || 20;
  const center = top + Math.min(rect.height / scale, lineHeight) / 2;
  return { rect, top, center };
}

function measureRail(dom: HTMLElement, rows: Row[], pinned: boolean, hovered: Row | null) {
  const origin = dom.getBoundingClientRect();
  const scale = elementPxScale(dom);
  const markers: Marker[] = [];
  const numbers: LineNumber[] = [];
  for (const row of rows) {
    const { line, element, entry } = row;
    if (!entry && !pinned && row !== hovered) continue;
    const { rect, top, center } = measureRow(row, origin, dom.scrollTop, scale);
    if (!entry) {
      numbers.push({ line, center });
      continue;
    }
    const last = sectionEnd(element);
    markers.push({
      ...entry,
      heading: element,
      center,
      preview: last && {
        top,
        left: (rect.left - origin.left) / scale,
        width: rect.width / scale,
        height: (last.getBoundingClientRect().bottom - rect.top) / scale,
      },
    });
  }
  return { markers, numbers, hoveredLine: hovered?.line };
}

export function useSectionRail(
  editor: Editor,
  markdown: string,
  pinned: boolean,
  track: RefObject<HTMLDivElement | null>
) {
  const [layout, setLayout] = useState<RailLayout>({ markers: [], numbers: [] });

  useLayoutEffect(() => {
    const dom = editor.view.dom;
    const layer = track.current;
    if (!layer) return;
    const syncScroll = () => {
      layer.style.transform = `translateY(${-dom.scrollTop}px)`;
    };
    let rows: Row[] | undefined;
    let hovered: Row | null = null;
    let stopHover: (() => void) | undefined;
    let frame = 0;
    const onHover = (index: number) => {
      hovered = rows?.[index] ?? null;
      const hoveredLine = hovered?.line;
      const numbers: LineNumber[] = [];
      if (hovered && !hovered.entry) {
        const { center } = measureRow(
          hovered,
          dom.getBoundingClientRect(),
          dom.scrollTop,
          elementPxScale(dom)
        );
        numbers.push({ line: hovered.line, center });
      }
      setLayout((previous) => ({ ...previous, numbers, hoveredLine }));
    };
    const measure = () => {
      if (editor.isDestroyed) return;
      if (!rows) {
        stopHover?.();
        rows = railRows(editor, markdown);
        if (!pinned) {
          stopHover = trackLineHover(dom, rows.length, (i) => rows?.[i]?.element, onHover);
        }
      }
      setLayout(measureRail(dom, rows, pinned, hovered));
      syncScroll();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const refresh = () => {
      rows = undefined;
      schedule();
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    resize?.observe(dom);
    // Images and embedded blocks can move a heading without resizing the editor.
    for (const child of dom.children) resize?.observe(child);
    schedule();
    editor.on('update', refresh);
    dom.addEventListener('scroll', syncScroll);
    return () => {
      cancelAnimationFrame(frame);
      stopHover?.();
      resize?.disconnect();
      editor.off('update', refresh);
      dom.removeEventListener('scroll', syncScroll);
    };
  }, [editor, markdown, pinned, track]);

  return layout;
}
