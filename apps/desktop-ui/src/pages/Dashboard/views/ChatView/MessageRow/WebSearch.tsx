import type { ReactNode } from 'react';
import type { WebCitation, WebSearchAction, WebSearchData } from '@snaglet/shared/types/webSearch';
import { safeWebUrl } from '@snaglet/shared/utils/webSearch';
import { citationLabel, sourceKey, sourceLabel } from '@desktop/utils/api/webSearch';
import type { ActivityStep } from '../hooks/types';
import styles from './MessageRow.module.scss';

export function WebSearchStep({ action }: { action?: WebSearchAction }) {
  if (!action) return <span className={styles.activityLabel}>Web activity</span>;
  const url = safeWebUrl(action.url);
  const label = {
    open_page: {
      failed: 'Couldn’t open page',
      in_progress: 'Opening page…',
      completed: 'Opened page',
    },
    find_in_page: {
      failed: 'Find on page failed',
      in_progress: 'Finding on page…',
      completed: 'Searched page',
    },
    search: {
      failed: 'Web search failed',
      in_progress: 'Searching the web…',
      completed: 'Searched the web',
    },
  }[action.type][action.status];
  return (
    <div
      className={`${styles.activityLine} ${action.status === 'failed' ? styles.activityErrored : ''}`}
    >
      <span className={styles.activityLabel}>{label}</span>
      <span className={styles.webDetail}>
        {action.queries?.join(' · ') || action.pattern}
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            {url}
          </a>
        )}
      </span>
    </div>
  );
}

export function WebSearchDetails({ data, steps }: { data: WebSearchData; steps?: ActivityStep[] }) {
  // Older messages can outlive the paginated run log.
  const unlogged = data.actions.filter(
    (action) => !steps?.some((step) => step.kind === 'web_search' && step.id === action.id)
  );
  const cited = new Set(
    data.citations
      .map((c) => safeWebUrl(c.url))
      .filter((url) => url !== undefined)
      .map(sourceKey)
  );
  const sources = new Map<string, string>();
  for (const action of data.actions) {
    for (const s of action.sources ?? []) {
      const url = safeWebUrl(s);
      if (!url) continue;
      const key = sourceKey(url);
      if (!cited.has(key)) sources.set(key, url);
    }
  }
  if (!sources.size && !unlogged.length) return null;
  return (
    <>
      {unlogged.length > 0 && (
        <details className={styles.webSources}>
          <summary>Web activity ({unlogged.length})</summary>
          {unlogged.map((action) => (
            <WebSearchStep key={action.id} action={action} />
          ))}
        </details>
      )}
      {sources.size > 0 && (
        <details className={styles.webSources}>
          <summary>
            {cited.size ? 'Other sources consulted' : 'Sources consulted'} ({sources.size})
          </summary>
          {[...sources.values()].map((url, index) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer">
              {sourceLabel(url, index + 1)}
            </a>
          ))}
        </details>
      )}
    </>
  );
}

export function CitedText({ content, citations }: { content: string; citations: WebCitation[] }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const c of citations) {
    const url = safeWebUrl(c.url);
    if (!url || c.end < cursor || c.end > content.length) continue;
    parts.push(
      content.slice(cursor, c.end),
      <a
        key={`${c.end}:${url}`}
        className={styles.rawCitation}
        href={url}
        title={c.title}
        target="_blank"
        rel="noopener noreferrer"
      >
        {citationLabel({ url, title: c.title })}
      </a>
    );
    cursor = c.end;
  }
  return (
    <>
      {parts}
      {content.slice(cursor)}
    </>
  );
}
