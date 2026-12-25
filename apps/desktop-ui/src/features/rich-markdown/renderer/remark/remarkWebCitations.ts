import type { Link, PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { citationLabel, sourceKey } from '@desktop/utils/api/webSearch';
import { visit } from 'unist-util-visit';
import type { WebCitation } from '@snaglet/shared/types/webSearch';
import { safeWebUrl } from '@snaglet/shared/utils/webSearch';

function cite(link: Link, citation: WebCitation): Link {
  link.data = {
    ...link.data,
    hProperties: { ...link.data?.hProperties, 'data-web-citation': true },
  };
  link.title = citation.title || citation.url;
  return link;
}

function citationLink(citation: WebCitation): Link {
  return cite(
    {
      type: 'link',
      url: citation.url,
      children: [{ type: 'text', value: citationLabel(citation) }],
    },
    citation
  );
}

function insertLinks(nodes: PhrasingContent[], citations: WebCitation[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (const node of nodes) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined || !citations.length || citations[0].end > end) {
      out.push(node);
      continue;
    }
    if (node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete') {
      node.children = insertLinks(
        node.children,
        citations.filter((c) => c.end <= end)
      );
      out.push(node);
      while (citations.length && citations[0].end <= end) citations.shift();
      continue;
    }
    // A decoded escape or entity can make source offsets differ from the rendered text.
    const text = node.type === 'text' && end - start === node.value.length ? node.value : undefined;
    if (text === undefined) out.push(node);
    let cursor = 0;
    while (citations.length && citations[0].end <= end) {
      const [citation] = citations.splice(0, 1);
      const offset = Math.max(0, citation.end - start);
      if (text && offset > cursor) out.push({ type: 'text', value: text.slice(cursor, offset) });
      out.push(citationLink(citation));
      cursor = offset;
    }
    if (text && cursor < text.length) out.push({ type: 'text', value: text.slice(cursor) });
  }
  return [...out, ...citations.map(citationLink)];
}

const remarkWebCitations: Plugin<[WebCitation[]], Root> = (citations) => (tree) => {
  const remaining = new Set(citations.filter((c) => safeWebUrl(c.url)));
  // Responses often cites the whole parenthesized Markdown link.
  visit(tree, 'link', (node) => {
    if (!node.position) return;
    for (const c of remaining) {
      if (
        c.start < (node.position.end.offset ?? 0) &&
        c.end > (node.position.start.offset ?? 0) &&
        safeWebUrl(node.url) &&
        sourceKey(node.url) === sourceKey(c.url)
      ) {
        cite(node, c);
        remaining.delete(c);
      }
    }
  });
  visit(tree, (node) => {
    if (node.type !== 'paragraph' && node.type !== 'heading' && node.type !== 'tableCell') return;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const here = [...remaining].filter((c) => c.end > start && c.end <= end);
    if (!here.length) return;
    for (const citation of here) remaining.delete(citation);
    node.children = insertLinks(node.children, here);
  });
  if (remaining.size)
    tree.children.push({ type: 'paragraph', children: [...remaining].map(citationLink) });
};

export default remarkWebCitations;
