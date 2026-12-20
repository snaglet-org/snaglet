import { useEffect, useRef } from 'react';
import { externalUrl, launchExternalUrl } from '@desktop/utils/externalLinks';
import { searchSuggestionsNodes } from './searchSuggestionsHtml';
import styles from './MessageRow.module.scss';

function appColorScheme(): 'light' | 'dark' {
  const value = getComputedStyle(document.documentElement).colorScheme;
  if (/\bdark\b/.test(value) && !/\blight\b/.test(value)) return 'dark';
  if (/\blight\b/.test(value) && !/\bdark\b/.test(value)) return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Google's Search Suggestions for a Gemini reply grounded with Google Search.
 *
 * Google's terms require showing them with the reply and forbid changing them
 * (https://ai.google.dev/gemini-api/terms#grounding-with-google-search). The
 * HTML is rebuilt from an allowlist (`searchSuggestionsNodes`): what users see
 * stays Google's, and nothing in it can run. It renders in a shadow root, so
 * no styles cross between it and the app, inside a box that clips it. It
 * follows the app's light or dark theme, and each suggestion opens Google in
 * the system browser, like every web link.
 */
export function SearchSuggestions({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: 'open' });
    const render = () => root.replaceChildren(...searchSuggestionsNodes(html, appColorScheme()));
    render();
    // A theme change re-styles the root element; follow it.
    const themeChange = new MutationObserver(render);
    themeChange.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    const open = (event: Event) => {
      const anchor = event
        .composedPath()
        .find((target): target is HTMLAnchorElement => target instanceof HTMLAnchorElement);
      if (!anchor) return;
      event.preventDefault();
      const url = externalUrl(anchor.getAttribute('href') ?? '', window.location.origin);
      if (url) launchExternalUrl(url);
    };
    root.addEventListener('click', open);
    return () => {
      themeChange.disconnect();
      root.removeEventListener('click', open);
      root.replaceChildren();
    };
  }, [html]);

  return (
    <div
      ref={host}
      className={styles.searchSuggestions}
      role="group"
      aria-label="Google Search Suggestions"
    />
  );
}
