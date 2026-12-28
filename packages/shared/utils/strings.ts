/**
 * String utilities used by both frontend and backend
 */

/** Convert a snake_case string to camelCase. */
export function snakeToCamel(s: string): string {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

/** Convert a display name like "Workspace Create Doc" to snake_case ("workspace_create_doc"). */
export function toSnakeCase(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/**
 * Slugify an agent display name into its id (the `agents` primary key):
 * lowercase, non-alphanumeric runs → single '-', trim leading/trailing '-'.
 * e.g. "Bob" → "bob", "My Agent" → "my-agent". Do not change it: existing
 * agent ids were derived with this exact algorithm. Returns '' for names with no
 * usable characters (callers must reject an empty slug).
 */
export function slugifyAgentName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Returns true if the candidate parses as an http: or https: URL. */
export function isHttpUrl(candidate: string): boolean {
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Generate a unique ID with an optional prefix. */
export function generateId(prefix = 'id'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

/** Collapse runs of whitespace into single spaces and trim. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Capitalize the first character of a string; leave the rest unchanged.
 * Returns the input unchanged if empty or falsy.
 * @example capitalize('hello world') // → 'Hello world'
 * @example capitalize('fooBar') // → 'FooBar'
 */
export function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Truncate text to `maxLen` characters, breaking at the last word boundary.
 * Normalizes whitespace first. Returns empty string for nullish input.
 */
export function snippet(text: string | null | undefined, maxLen = 220): string {
  if (!text) return '';
  const clean = normalizeWhitespace(text);
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

/** Format a pgvector-style literal from a numeric array: `[0.1,0.2,…]`. */
export function vectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

/** Join the `text` field of each block with blank-line separators. */
export function flattenTextBlocks(blocks: ReadonlyArray<{ text: string }>): string {
  return blocks.map((b) => b.text).join('\n\n');
}

/** Escape special regex characters in a string for use in RegExp constructor. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Escape a string for safe use inside a Markdown `[label](href)` link label:
 * collapses CR/LF runs into a single space, then escapes `[`, `]`, and `\`.
 */
export function escapeMarkdownLinkLabel(label: string): string {
  return label.replace(/[\r\n]+/g, ' ').replace(/[[\]\\]/g, '\\$&');
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** `plural(1, 'row')` → `"1 row"`; `plural(2, 'entry', 'entries')` → `"2 entries"`. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Extract the first character of a name as an uppercase initial, with fallback. */
export function getInitial(name: string, fallback = '?'): string {
  return (name.trim()[0] ?? fallback).toUpperCase();
}

/**
 * Escape a string for safe inclusion in XML/SVG content.
 * Handles the 5 XML predefined nodes.
 */
export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
