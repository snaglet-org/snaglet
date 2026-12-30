import { useEffect, useState } from 'react';
import { formatBytes, getErrorMessage } from '@snaglet/shared/utils';
import type { ThreadTrimStats } from '@snaglet/shared/types';
import { useThreadHistoryRevision } from '@desktop/hooks/useThreadHistoryRevision';
import { threadTrimApi } from '@desktop/utils/api/threadTrim';

interface TrimTotalsLabel {
  summary: string | null;
  detail: string | null;
  error: string | null;
}

export function useTrimTotalsLabel(threadId: string): TrimTotalsLabel {
  const [revision] = useThreadHistoryRevision(threadId);
  const [stats, setStats] = useState<ThreadTrimStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStats(null);
    setError(null);
    const controller = new AbortController();
    const { signal } = controller;
    threadTrimApi
      .getStats(threadId, signal)
      .then((next) => {
        if (!signal.aborted) setStats(next);
      })
      .catch((err: unknown) => {
        if (!signal.aborted) setError(getErrorMessage(err, 'totals unavailable'));
      });
    return () => controller.abort();
  }, [threadId, revision]);

  if (!stats || stats.threadId !== threadId) return { summary: null, detail: null, error };

  const b = stats.totals.bytes;
  const count = stats.messageCount;
  return {
    summary: `${count.toLocaleString()} ${count === 1 ? 'message' : 'messages'} · ${formatBytes(b.total)}`,
    detail:
      `Stored: messages ${formatBytes(b.messages)} · embeddings ${formatBytes(b.messageEmbeddings)} · ` +
      `runs ${formatBytes(b.runs)} · activity ${formatBytes(b.activity)} · ` +
      `summaries ${formatBytes(b.summaries + b.summaryEmbeddings)}.`,
    error: null,
  };
}
