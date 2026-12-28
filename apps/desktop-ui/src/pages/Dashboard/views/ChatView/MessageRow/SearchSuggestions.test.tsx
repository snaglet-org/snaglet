import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { citationLabel, readWebSearchData, sourceLabel } from '@desktop/utils/api/webSearch';

const launch = vi.fn();
vi.mock('@desktop/utils/externalLinks', async (original) => ({
  ...(await original<typeof import('@desktop/utils/externalLinks')>()),
  launchExternalUrl: (url: string) => launch(url),
}));

import { SearchSuggestions } from './SearchSuggestions';
import { searchSuggestionsNodes } from './searchSuggestionsHtml';

/** Search Suggestions exactly as Gemini returned them on Dec 19 (gemini-3.8-flash). */
const GOOGLE =
  '<style>\n.container {\n  align-items: center;\n  border-radius: 8px;\n  display: flex;\n  font-family: Google Sans, Roboto, sans-serif;\n  font-size: 14px;\n  line-height: 20px;\n  padding: 8px 12px;\n}\n.chip {\n  display: inline-block;\n  border: solid 1px;\n  border-radius: 16px;\n  min-width: 14px;\n  padding: 5px 16px;\n  text-align: center;\n  user-select: none;\n  margin: 0 8px;\n  -webkit-tap-highlight-color: transparent;\n}\n.carousel {\n  overflow: auto;\n  scrollbar-width: none;\n  white-space: nowrap;\n  margin-right: -12px;\n}\n.headline {\n  display: flex;\n  margin-right: 4px;\n}\n.gradient-container {\n  position: relative;\n}\n.gradient {\n  position: absolute;\n  transform: translate(3px, -9px);\n  height: 36px;\n  width: 9px;\n}\n@media (prefers-color-scheme: light) {\n  .container {\n    background-color: #fafafa;\n    box-shadow: 0 0 0 1px #0000000f;\n  }\n  .headline-label {\n    color: #1f1f1f;\n  }\n  .chip {\n    background-color: #ffffff;\n    border-color: #d2d2d2;\n    color: #5e5e5e;\n    text-decoration: none;\n  }\n  .chip:hover {\n    background-color: #f2f2f2;\n  }\n  .chip:focus {\n    background-color: #f2f2f2;\n  }\n  .chip:active {\n    background-color: #d8d8d8;\n    border-color: #b6b6b6;\n  }\n  .logo-dark {\n    display: none;\n  }\n  .gradient {\n    background: linear-gradient(90deg, #fafafa 15%, #fafafa00 100%);\n  }\n}\n@media (prefers-color-scheme: dark) {\n  .container {\n    background-color: #1f1f1f;\n    box-shadow: 0 0 0 1px #ffffff26;\n  }\n  .headline-label {\n    color: #fff;\n  }\n  .chip {\n    background-color: #2c2c2c;\n    border-color: #3c4043;\n    color: #fff;\n    text-decoration: none;\n  }\n  .chip:hover {\n    background-color: #353536;\n  }\n  .chip:focus {\n    background-color: #353536;\n  }\n  .chip:active {\n    background-color: #464849;\n    border-color: #53575b;\n  }\n  .logo-light {\n    display: none;\n  }\n  .gradient {\n    background: linear-gradient(90deg, #1f1f1f 15%, #1f1f1f00 100%);\n  }\n}\n</style>\n<div class="container">\n  <div class="headline">\n    <svg class="logo-light" width="18" height="18" viewBox="9 9 35 35" fill="none" xmlns="http://www.w3.org/2000/svg">\n      <path fill-rule="evenodd" clip-rule="evenodd" d="M42.8622 27.0064C42.8622 25.7839 42.7525 24.6084 42.5487 23.4799H26.3109V30.1568H35.5897C35.1821 32.3041 33.9596 34.1222 32.1258 35.3448V39.6864H37.7213C40.9814 36.677 42.8622 32.2571 42.8622 27.0064V27.0064Z" fill="#4285F4"/>\n      <path fill-rule="evenodd" clip-rule="evenodd" d="M26.3109 43.8555C30.9659 43.8555 34.8687 42.3195 37.7213 39.6863L32.1258 35.3447C30.5898 36.3792 28.6306 37.0061 26.3109 37.0061C21.8282 37.0061 18.0195 33.9811 16.6559 29.906H10.9194V34.3573C13.7563 39.9841 19.5712 43.8555 26.3109 43.8555V43.8555Z" fill="#34A853"/>\n      <path fill-rule="evenodd" clip-rule="evenodd" d="M16.6559 29.8904C16.3111 28.8559 16.1074 27.7588 16.1074 26.6146C16.1074 25.4704 16.3111 24.3733 16.6559 23.3388V18.8875H10.9194C9.74388 21.2072 9.06992 23.8247 9.06992 26.6146C9.06992 29.4045 9.74388 32.022 10.9194 34.3417L15.3864 30.8621L16.6559 29.8904V29.8904Z" fill="#FBBC05"/>\n      <path fill-rule="evenodd" clip-rule="evenodd" d="M26.3109 16.2386C28.85 16.2386 31.107 17.1164 32.9095 18.8091L37.8466 13.8719C34.853 11.082 30.9659 9.3736 26.3109 9.3736C19.5712 9.3736 13.7563 13.245 10.9194 18.8875L16.6559 23.3388C18.0195 19.2636 21.8282 16.2386 26.3109 16.2386V16.2386Z" fill="#EA4335"/>\n    </svg>\n    <svg class="logo-dark" width="18" height="18" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">\n      <circle cx="24" cy="23" fill="#FFF" r="22"/>\n      <path d="M33.76 34.26c2.75-2.56 4.49-6.37 4.49-11.26 0-.89-.08-1.84-.29-3H24.01v5.99h8.03c-.4 2.02-1.5 3.56-3.07 4.56v.75l3.91 2.97h.88z" fill="#4285F4"/>\n      <path d="M15.58 25.77A8.845 8.845 0 0 0 24 31.86c1.92 0 3.62-.46 4.97-1.31l4.79 3.71C31.14 36.7 27.65 38 24 38c-5.93 0-11.01-3.4-13.45-8.36l.17-1.01 4.06-2.85h.8z" fill="#34A853"/>\n      <path d="M15.59 20.21a8.864 8.864 0 0 0 0 5.58l-5.03 3.86c-.98-2-1.53-4.25-1.53-6.64 0-2.39.55-4.64 1.53-6.64l1-.22 3.81 2.98.22 1.08z" fill="#FBBC05"/>\n      <path d="M24 14.14c2.11 0 4.02.75 5.52 1.98l4.36-4.36C31.22 9.43 27.81 8 24 8c-5.93 0-11.01 3.4-13.45 8.36l5.03 3.85A8.86 8.86 0 0 1 24 14.14z" fill="#EA4335"/>\n    </svg>\n    <div class="gradient-container"><div class="gradient"></div></div>\n  </div>\n  <div class="carousel">\n<a class="chip" href="https://www.google.com/search?q=S%C3%A3o+Paulo+population+current&client=app-vertex-grounding&safesearch=active">São Paulo population current</a>\n<a class="chip" href="https://www.google.com/search?q=Z%C3%BCrich+population+current&client=app-vertex-grounding&safesearch=active">Zürich population current</a>\n  </div>\n</div>';

afterEach(() => {
  launch.mockReset();
  document.documentElement.style.removeProperty('color-scheme');
});

/** What the rebuilt nodes render to, for comparing. */
function rendered(html: string, scheme: 'light' | 'dark' = 'light'): HTMLElement {
  const box = document.createElement('div');
  box.append(...searchSuggestionsNodes(html, scheme));
  return box;
}

function shadow(): ShadowRoot {
  return screen.getByRole('group', { name: 'Google Search Suggestions' }).shadowRoot!;
}

describe("Google's Search Suggestions, rebuilt from an allowlist", () => {
  it('keeps everything Google sends: logo, chips, links and styles', () => {
    const box = rendered(GOOGLE);
    expect([...box.querySelectorAll('a.chip')].map((a) => a.textContent)).toEqual([
      'São Paulo population current',
      'Zürich population current',
    ]);
    expect(box.querySelector('a.chip')?.getAttribute('href')).toMatch(
      /^https:\/\/www\.google\.com\/search\?q=S%C3%A3o\+Paulo/
    );
    expect(box.querySelectorAll('svg path').length).toBeGreaterThan(0);
    expect(box.querySelector('svg')?.getAttribute('viewBox')).toBeTruthy();
    const css = box.querySelector('style')?.textContent ?? '';
    expect(css).toContain('.chip');
    expect(css).toContain('position: absolute');
  });

  it("applies Google's block for the app's scheme, whatever the OS says", () => {
    const dark = rendered(GOOGLE, 'dark').querySelector('style')?.textContent ?? '';
    expect(dark).not.toContain('prefers-color-scheme');
    expect(dark.indexOf('@media not all')).toBeLessThan(dark.indexOf('@media all'));
    const light = rendered(GOOGLE, 'light').querySelector('style')?.textContent ?? '';
    expect(light.indexOf('@media all')).toBeLessThan(light.indexOf('@media not all'));
  });

  it('drops an event handler with no space before it, and the element it is on', () => {
    const ran = vi.fn();
    (window as unknown as { pwned: () => void }).pwned = ran;
    const box = rendered('<div class="chip">ok<img src="x"onerror="pwned()"></div>');
    expect(box.innerHTML).toBe('<div class="chip">ok</div>');
    expect(box.querySelector('[onerror]')).toBeNull();
    expect(ran).not.toHaveBeenCalled();
  });

  it('drops handlers on allowed elements', () => {
    const box = rendered(
      '<a class="chip"href="https://www.google.com/"onclick="x()"onmouseover="y()">go</a>'
    );
    expect(box.innerHTML).toBe('<a class="chip" href="https://www.google.com/">go</a>');
  });

  it('drops an entity-encoded javascript: link, checked after parsing', () => {
    const box = rendered(
      '<a class="chip" href="jav&#x61;script:alert(1)">x</a><a href="http://x.test">y</a>'
    );
    expect(box.querySelectorAll('a[href]')).toHaveLength(0);
    expect(box.textContent).toBe('xy');
  });

  it('drops a stylesheet that could escape the strip or load anything', () => {
    for (const css of [
      '.chip{background:url(https://evil.test/x)}',
      '@import "https://evil.test/a.css";',
      '@font-face{font-family:x}',
      '.chip{color:\\72 ed}',
      '/* x */ .chip{color:red}',
      '.chip{background:image-set("https://evil.test/x.png" 1x)}',
      ':host{position:absolute !important;inset:0}',
    ]) {
      expect(
        rendered(`<style>${css}</style><div class="chip">x</div>`).querySelector('style')
      ).toBeNull();
    }
  });

  it('turns fixed or sticky positioning into absolute, so it stays in the clipped strip', () => {
    const css =
      rendered(
        '<style>.chip{position:fixed;inset:0;z-index:9999}.a{position: sticky}</style><div class="chip">x</div>'
      ).querySelector('style')?.textContent ?? '';
    expect(css).not.toMatch(/fixed|sticky/);
    expect(css).toContain('position: absolute');
  });

  it('drops scripts, frames and forms with what is inside them', () => {
    const box = rendered(
      '<div class="container">a<script>pwned()</script><iframe src="https://x.test"></iframe>' +
        '<form><a href="https://www.google.com/">in form</a></form><span>b</span></div>'
    );
    expect(box.innerHTML).toBe('<div class="container">a<span>b</span></div>');
  });
});

describe('<SearchSuggestions>', () => {
  it('renders the rebuilt strip and opens a suggestion in the system browser', async () => {
    document.documentElement.style.setProperty('color-scheme', 'dark');
    render(<SearchSuggestions html={GOOGLE} />);
    await waitFor(() => expect(shadow().querySelector('a.chip')).not.toBeNull());
    expect(shadow().querySelector('style')?.textContent).not.toContain('prefers-color-scheme');
    (shadow().querySelector('a.chip') as HTMLAnchorElement).click();
    expect(launch).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/www\.google\.com\/search\?q=S%C3%A3o\+Paulo/)
    );
  });

  it('never puts a handler into the document', async () => {
    render(<SearchSuggestions html={'<div class="chip">ok<img src="x"onerror="pwned()"></div>'} />);
    await waitFor(() => expect(shadow().textContent).toBe('ok'));
    expect(shadow().querySelector('img, [onerror]')).toBeNull();
  });
});

describe('reading Gemini search data', () => {
  it('keeps the suggestions, even on a reply with no citations', () => {
    expect(
      readWebSearchData({ actions: [], citations: [], searchSuggestions: GOOGLE }, 'reply')
    ).toEqual({ actions: [], citations: [], searchSuggestions: GOOGLE });
  });

  it("labels a Google redirect citation with the site's name, not Google's host", () => {
    const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
    expect(citationLabel({ url: redirect, title: 'macrotrends.net' })).toBe('macrotrends.net');
    expect(citationLabel({ url: redirect, title: 'Example News' })).toBe('Example News');
    expect(citationLabel({ url: redirect, title: '' })).toBe('vertexaisearch.cloud.google.com');
    expect(citationLabel({ url: 'https://example.com/a', title: 'Example Site' })).toBe(
      'example.com'
    );
  });

  it('lists a Google redirect source by its place, and any other source by its link', () => {
    const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
    expect(sourceLabel(redirect, 2)).toBe('Source 2 (via Google)');
    expect(sourceLabel('https://example.com/a', 2)).toBe('https://example.com/a');
  });
});
