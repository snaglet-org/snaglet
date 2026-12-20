/**
 * The safe subset of Google's Search Suggestions HTML, as nodes to render.
 *
 * The HTML is stored in message metadata and rendered in the main window, so
 * it is parsed (never assigned with `innerHTML`) and rebuilt from an
 * allowlist: the elements and attributes Google sends, nothing else. A
 * disallowed element goes with everything inside it. Links must be https,
 * checked after parsing, so an entity-encoded scheme can't slip by. Styles
 * keep Google's look but may not escape the strip: a stylesheet with escapes,
 * comments, `url()`, `image-set()`, `:host`, `@import` or other at-rules than
 * its color-scheme queries is dropped, and `fixed`/`sticky` positioning
 * becomes `absolute`.
 * Removing handlers and scripts changes nothing a user sees, which is what
 * Google's terms protect.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const HTML_ELEMENTS: Record<string, readonly string[]> = {
  div: ['class'],
  span: ['class'],
  a: ['class', 'href'],
};
const SVG_ELEMENTS: Record<string, readonly string[]> = {
  svg: ['class', 'viewBox', 'width', 'height', 'fill'],
  g: ['class', 'fill'],
  path: ['class', 'd', 'fill', 'fill-rule', 'clip-rule'],
  circle: ['class', 'cx', 'cy', 'r', 'fill'],
};

const SCHEME_QUERY = /@media\s*\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi;

/**
 * Google ships a light and a dark version, chosen by the operating system's
 * setting. Snaglet's theme can differ from it, so the version for the app's
 * scheme always applies and the other never does.
 */
function forColorScheme(css: string, scheme: 'light' | 'dark'): string {
  return css.replace(SCHEME_QUERY, (_query, which: string) =>
    which.toLowerCase() === scheme ? '@media all' : '@media not all'
  );
}

/** Google's stylesheet if it stays inside the strip, else nothing. */
function safeSuggestionsCss(css: string): string | undefined {
  // `image-set()` loads a remote image without `url()`; `:host` styles the strip's own box.
  if (/[\\]|\/\*|url\s*\(|image-set\s*\(|:host|expression\s*\(|binding|behavior/i.test(css)) return;
  // Only Google's color-scheme queries; no @import, @font-face or the like.
  const atRules = css.match(/@[a-z-]+[^{;]*/gi) ?? [];
  if (
    atRules.some(
      (rule) =>
        !/^@media\s*\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)\s*$/i.test(rule.trim())
    )
  )
    return;
  return css.replace(/position\s*:\s*(fixed|sticky)/gi, 'position: absolute');
}

function safeHref(value: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return;
  }
}

function rebuild(source: Node, doc: Document, styles: string[]): Node | undefined {
  if (source.nodeType === Node.TEXT_NODE) return doc.createTextNode(source.textContent ?? '');
  if (source.nodeType !== Node.ELEMENT_NODE) return;
  const element = source as Element;
  const name = element.localName;
  if (name === 'style') {
    styles.push(element.textContent ?? '');
    return;
  }
  const isSvg = element.namespaceURI === SVG_NS;
  const allowed = isSvg ? SVG_ELEMENTS[name] : HTML_ELEMENTS[name];
  if (!allowed) return;
  const clean = isSvg ? doc.createElementNS(SVG_NS, name) : doc.createElement(name);
  for (const attribute of allowed) {
    const value = element.getAttribute(attribute);
    if (value === null) continue;
    if (attribute === 'href') {
      const href = safeHref(value);
      if (href) clean.setAttribute('href', href);
    } else {
      clean.setAttribute(attribute, value);
    }
  }
  for (const child of Array.from(element.childNodes)) {
    const kept = rebuild(child, doc, styles);
    if (kept) clean.appendChild(kept);
  }
  return clean;
}

/** Google's suggestions rebuilt from the allowlist, styled for `scheme`. */
export function searchSuggestionsNodes(
  html: string,
  scheme: 'light' | 'dark',
  doc: Document = document
): Node[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const styles: string[] = [];
  // A leading <style> is parsed into <head>.
  const nodes = [...Array.from(parsed.head.childNodes), ...Array.from(parsed.body.childNodes)]
    .map((node) => rebuild(node, doc, styles))
    .filter((node): node is Node => node !== undefined);
  const css = styles
    .map(safeSuggestionsCss)
    .filter((sheet): sheet is string => sheet !== undefined)
    .map((sheet) => forColorScheme(sheet, scheme))
    .join('\n');
  if (!css) return nodes;
  const style = doc.createElement('style');
  style.textContent = css;
  return [style, ...nodes];
}
