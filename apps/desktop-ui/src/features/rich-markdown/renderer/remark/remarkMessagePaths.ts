/** Render-only recognition for chat. Work on phrasing nodes, not the Markdown
 * string: fences, code, image destinations and real link labels are opaque. */
import type { Root, RootContent } from 'mdast';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import {
  filePathToChipHref,
  isBrowserFileHref,
  parseFilePathChipHref,
} from '@desktop/utils/nodeChip/filePath';

const absolute = /^(?:\/(?![\\/])|[a-z]:[\\/])/i;
function localPath(value: string, destination: boolean) {
  // Bare OS paths are literal (a '%' can be part of the name); link
  // destinations and file: URLs decode exactly once.
  if (!value.startsWith('file:') && !absolute.test(value)) return null;
  const path = value.startsWith('file:')
    ? parseFilePathChipHref(value)
    : destination
      ? parseFilePathChipHref(`file:${value}`)
      : value;
  return path && absolute.test(path) ? path : null;
}

// The composer can serialize a filename as [report.md](http://report.md).
// Only that exact identity is eligible, and only consumed *inside* a match.
function runText(node: RootContent): string | undefined {
  if (node.type === 'text') return node.value;
  if (node.type === 'link' && node.children.length === 1 && node.children[0].type === 'text') {
    const label = node.children[0].value;
    if (/^[\w.-]+\.md$/i.test(label) && node.url === `http://${label}`) return label;
  }
}

// Valid Markdown links have already parsed. The first alternative recovers
// the literal [label](destination) left by the composer's escaped brackets.
const paths =
  /\[([^\[\]\n]+)\]\(([^()\s]+)\)|(?<![^\s(])(?:"([^"\n]+)"|'([^'\n]+)'|((?:file:\/|\/(?![\\/])|[a-z]:[\\/])[^\s<>"'`()\[\]]+))/gi;

function replaceRun(nodes: RootContent[]): RootContent[] {
  const pieces = nodes.map((node) => runText(node)!);
  const value = pieces.join('');
  const out: RootContent[] = [];
  let index = 0,
    start = 0,
    cursor = 0;
  // Preserve original links outside matches; never synthesize an anchor in
  // another anchor. Source positions keep file references bound to their chip.
  function advance(end: number, copy: boolean) {
    while (cursor < end) {
      const next = start + pieces[index].length;
      const stop = Math.min(end, next);
      if (copy)
        out.push(
          cursor === start && stop === next
            ? nodes[index]
            : { type: 'text', value: value.slice(cursor, stop) }
        );
      cursor = stop;
      if (cursor === next) {
        start = next;
        index++;
      }
    }
  }
  for (const m of value.matchAll(paths)) {
    const raw = m[2] ?? m[3] ?? m[4] ?? m[5].replace(/[.,;:!?]+$/, '');
    const path = localPath(raw, !!m[2]);
    const browser = isBrowserFileHref(raw);
    if (!browser && (!path || (m[5] && !raw.startsWith('file:') && !/\.[\w-]+$/u.test(path))))
      continue;
    advance(m.index, true);
    const pos = nodes[index].position;
    const point = pos && {
      ...pos.start,
      column: pos.start.column + cursor - start,
      offset: (pos.start.offset ?? 0) + cursor - start,
    };
    out.push({
      type: 'link',
      url: path ? filePathToChipHref(path) : raw,
      children: [{ type: 'text', value: m[1] ?? path?.split(/[\\/]/).pop() ?? raw }],
      position: point && { start: point, end: point },
    });
    advance(m.index + (m[5] ? raw.length : m[0].length), false);
  }
  advance(value.length, true);
  return out;
}

const remarkMessagePaths: Plugin<[], Root> = () => (tree) => {
  visit(tree, (node) => {
    if (node.type === 'link' || node.type === 'definition') {
      const path = localPath(node.url, true);
      if (path) node.url = filePathToChipHref(path);
      return SKIP;
    }
    if (node.type === 'linkReference' || !('children' in node)) return;
    const children = node.children as RootContent[];
    for (let i = 0; i < children.length; ) {
      if (runText(children[i]) === undefined) {
        i++;
        continue;
      }
      let end = i + 1;
      while (end < children.length && runText(children[end]) !== undefined) end++;
      const replacement = replaceRun(children.slice(i, end));
      children.splice(i, end - i, ...replacement);
      i += replacement.length;
    }
  });
};
export default remarkMessagePaths;
