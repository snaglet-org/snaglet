import { WEB_SEARCH_PROVIDERS, type ProviderWebSearch } from '../constants/webSearch';
import type { WebSearchMode } from '../types/webSearch';

export function isWebSearchMode(value: unknown): value is WebSearchMode {
  return value === 'off' || value === 'cached' || value === 'live';
}

function providerWebSearch(provider: string): ProviderWebSearch | undefined {
  return Object.prototype.hasOwnProperty.call(WEB_SEARCH_PROVIDERS, provider)
    ? WEB_SEARCH_PROVIDERS[provider]
    : undefined;
}

/** The search levels this provider and model can run; empty when it has no hosted search. */
export function webSearchModes(
  provider: string,
  modelId?: string | null
): ProviderWebSearch['modes'] {
  const search = providerWebSearch(provider);
  return search && modelId && search.supportsModel(modelId) ? search.modes : [];
}

/** True when a failed call that reported no search is known to have run none. */
export function announcesWebSearches(provider: string): boolean {
  return providerWebSearch(provider)?.announcesSearches === true;
}

export function supportsWebSearchModel(provider: string, modelId?: string | null): boolean {
  return webSearchModes(provider, modelId).length > 0;
}

/** The level a model runs for a requested one. Live can drop to Cached; Cached never becomes Live. */
export function grantedWebSearchMode(
  requested: WebSearchMode,
  provider: string,
  modelId?: string | null
): WebSearchMode {
  const modes = webSearchModes(provider, modelId);
  if (requested === 'off' || modes.includes(requested)) return requested;
  return requested === 'live' && modes.includes('cached') ? 'cached' : 'off';
}

export function safeWebUrl(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !/^https?:\/\//i.test(value) ||
    /[\p{Cc}\s<>\\]/u.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
  } catch {
    return undefined;
  }
}

/** Checkbox toggles preserve the text that the original citation offsets identify. */
export function isCheckboxOnlyEdit(previous: string, next: string): boolean {
  return (
    previous.length === next.length &&
    previous !== next &&
    previous.replace(/\[[ xX]\]/g, '[ ]') === next.replace(/\[[ xX]\]/g, '[ ]')
  );
}
