/**
 * linkForm — canonical "ready to paste" markdown link string for a node.
 *
 * Tools that return nodes (workspace_search, etc.) include a
 * `link_form` field on each result row. Agents copy that string
 * verbatim into content; the system extracts these markdown links into the
 * `links` graph automatically (see `services/contentRefs.ts`).
 *
 * Two output shapes, chosen based on the id format:
 *   - Prefixed id (`doc-…`, `thread-…`, etc.): `[Title](<id>)`; the prefix on
 *     the id already identifies the node type, so the scheme is omitted.
 *   - Bare UUID (still present in older content): `[Title](<scheme>:<uuid>)`.
 */

import { idPrefixAlternation, NODE_KIND } from '@snaglet/shared/constants/nodeKinds';

const OUTPUT_ID_PREFIXES = [
  NODE_KIND.THREAD_SUMMARY,
  NODE_KIND.CONTAINER,
  NODE_KIND.MESSAGE,
  NODE_KIND.MEMORY,
  NODE_KIND.THREAD,
  NODE_KIND.IMAGE,
  NODE_KIND.DOC,
] as const;

type LinkFormType = (typeof OUTPUT_ID_PREFIXES)[number];

const FALLBACK_TITLE: Partial<Record<LinkFormType, string>> = {
  doc: 'Untitled Doc',
  thread: 'Thread',
  thread_summary: 'Thread Summary',
  image: 'Untitled image',
};

const PREFIXED_NODE_ID_RE = new RegExp(`^(?:${idPrefixAlternation(OUTPUT_ID_PREFIXES)})-`);

/**
 * Build the canonical markdown link for a node. Escapes `]` and `\`
 * inside the title so a corrupted title can't break the markdown grammar.
 */
export function linkForm(type: LinkFormType, id: string, title: string | null | undefined): string {
  const text = (title ?? '').trim() || FALLBACK_TITLE[type] || 'Reference';
  const safe = text.replace(/[\]\\]/g, '\\$&');
  if (PREFIXED_NODE_ID_RE.test(id)) return `[${safe}](${id})`;
  return `[${safe}](${type}:${id})`;
}
