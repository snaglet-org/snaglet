import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { citationLabel, readWebSearchData } from '@desktop/utils/api/webSearch';

const launch = vi.fn();
vi.mock('@desktop/utils/externalLinks', async (original) => ({
  ...(await original<typeof import('@desktop/utils/externalLinks')>()),
  launchExternalUrl: (url: string) => launch(url),
}));

import { SearchSuggestions, forColorScheme } from './SearchSuggestions';

const STYLES =
  '<style>@media (prefers-color-scheme: light){.chip{color:#000}}' +
  '@media (prefers-color-scheme: dark){.chip{color:#fff}}</style>';
const HTML =
  `${STYLES}<div class="container">` +
  '<a class="chip" href="https://www.google.com/search?q=S%C3%A3o+Paulo">São Paulo population</a></div>';

afterEach(() => {
  launch.mockReset();
  document.documentElement.style.removeProperty('color-scheme');
});

function shadowOf(): ShadowRoot {
  const host = screen.getByRole('group', { name: 'Google Search Suggestions' });
  return host.shadowRoot!;
}

describe("Google's Search Suggestions", () => {
  it('renders Google’s markup as sent, apart from its color scheme', async () => {
    document.documentElement.style.setProperty('color-scheme', 'dark');
    render(<SearchSuggestions html={HTML} />);
    await waitFor(() => expect(shadowOf().querySelector('a.chip')).not.toBeNull());
    const root = shadowOf();
    expect(root.querySelector('a.chip')?.textContent).toBe('São Paulo population');
    // The app's dark theme selects Google's dark block, whatever the OS says.
    expect(root.querySelector('style')?.textContent).toBe(
      '@media not all{.chip{color:#000}}@media all{.chip{color:#fff}}'
    );
  });

  it('opens a suggestion in the system browser', async () => {
    render(<SearchSuggestions html={HTML} />);
    await waitFor(() => expect(shadowOf().querySelector('a.chip')).not.toBeNull());
    (shadowOf().querySelector('a.chip') as HTMLAnchorElement).click();
    expect(launch).toHaveBeenCalledWith('https://www.google.com/search?q=S%C3%A3o+Paulo');
  });

  it('shows nothing for markup that could run code', () => {
    const { container } = render(
      <SearchSuggestions html={'<a href="https://x.test" onclick="steal()">x</a>'} />
    );
    expect(container.innerHTML).toBe('');
    render(<SearchSuggestions html={'<script>steal()</script>'} />);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('switches only the prefers-color-scheme queries', () => {
    expect(forColorScheme(STYLES, 'light')).toBe(
      '<style>@media all{.chip{color:#000}}@media not all{.chip{color:#fff}}</style>'
    );
  });
});

describe('reading Gemini search data', () => {
  it('keeps the suggestions, even on a reply with no citations', () => {
    expect(
      readWebSearchData({ actions: [], citations: [], searchSuggestions: HTML }, 'reply')
    ).toEqual({ actions: [], citations: [], searchSuggestions: HTML });
  });

  it("labels a Google redirect citation with the site's name, not Google's host", () => {
    const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
    expect(citationLabel({ url: redirect, title: 'macrotrends.net' })).toBe('macrotrends.net');
    expect(citationLabel({ url: redirect, title: '' })).toBe('vertexaisearch.cloud.google.com');
    expect(citationLabel({ url: 'https://example.com/a', title: 'Example Site' })).toBe(
      'example.com'
    );
  });
});
