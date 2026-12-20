import { useEffect, useRef } from 'react';
import { externalUrl, launchExternalUrl } from '@desktop/utils/externalLinks';
import styles from './MessageRow.module.scss';

/** What a Search Suggestions block may hold: Google's markup and styles, never script. */
const UNSAFE = /<\s*(?:script|iframe|object|embed|link|meta|base|form)\b|\son\w+\s*=|javascript:/i;
const SCHEME_QUERY = /@media\s*\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi;

/**
 * Google ships a light and a dark version, chosen by the operating system's
 * setting. Snaglet's theme can differ from it, so the version for the app's
 * scheme always applies and the other never does. Google's styles are kept
 * as sent; only which of its two blocks applies changes.
 */
export function forColorScheme(html: string, scheme: 'light' | 'dark'): string {
  return html.replace(SCHEME_QUERY, (_query, which: string) =>
    which.toLowerCase() === scheme ? '@media all' : '@media not all'
  );
}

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
 * (https://ai.google.dev/gemini-api/terms#grounding-with-google-search). So
 * Google's HTML renders as sent, inside a shadow root: its stylesheet can't
 * reach the app and the app's can't reach it. It follows the app's light or
 * dark theme, and each suggestion opens Google in the system browser, like
 * every web link. Markup that could run code is not shown.
 */
export function SearchSuggestions({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);
  const unsafe = UNSAFE.test(html);

  useEffect(() => {
    const node = host.current;
    if (!node || unsafe) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: 'open' });
    const render = () => {
      root.innerHTML = forColorScheme(html, appColorScheme());
    };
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
      root.innerHTML = '';
    };
  }, [html, unsafe]);

  if (unsafe) return null;
  return (
    <div
      ref={host}
      className={styles.searchSuggestions}
      role="group"
      aria-label="Google Search Suggestions"
    />
  );
}
