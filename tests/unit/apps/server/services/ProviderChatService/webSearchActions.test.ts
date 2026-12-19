import type { WebSearchAction } from '@snaglet/shared/types/webSearch';
import {
  WebSearchActionLog,
  webSearchLabel,
} from '@server/services/ProviderChatService/webSearchActions';

const action = (over: Partial<WebSearchAction> = {}): WebSearchAction => ({
  id: 'search-1',
  type: 'search',
  status: 'in_progress',
  ...over,
});

describe('WebSearchActionLog', () => {
  it('announces an action as running only when asked to', () => {
    const seen: WebSearchAction[] = [];
    const log = new WebSearchActionLog((a) => seen.push(a));
    log.set(action({ queries: ['first'] }), true);
    log.set(action({ queries: ['first'], status: 'completed' }), false);
    expect(seen).toEqual([action({ queries: ['first'] })]);
    expect(log.get('search-1')?.status).toBe('completed');
  });

  it('reports final states and fails an action the provider never finished', () => {
    const seen: WebSearchAction[] = [];
    const log = new WebSearchActionLog((a) => seen.push(a));
    log.set(action(), false);
    log.set(action({ id: 'search-2', status: 'completed' }), false);
    expect(log.finish()).toEqual([
      action({ status: 'failed' }),
      action({ id: 'search-2', status: 'completed' }),
    ]);
    expect(seen.map((a) => a.status)).toEqual(['failed', 'completed']);
  });
});

describe('webSearchLabel', () => {
  it('trims provider text and drops empty values', () => {
    expect(webSearchLabel('  release notes  ')).toBe('release notes');
    expect(webSearchLabel('   ')).toBeUndefined();
    expect(webSearchLabel(42)).toBeUndefined();
  });
});
