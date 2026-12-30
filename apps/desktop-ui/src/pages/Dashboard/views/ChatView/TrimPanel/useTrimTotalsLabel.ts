import { useEffect, useReducer, useRef, useState } from 'react';
import { formatBytes, getErrorMessage } from '@snaglet/shared/utils';
import type { ThreadTrimStats } from '@snaglet/shared/types';
import { useThreadHistoryRevision } from '@desktop/hooks/useThreadHistoryRevision';
import { threadTrimApi } from '@desktop/utils/api/threadTrim';
import { useWs } from '@desktop/ws/useWs';

const REREAD_DELAY_MS = 300;

interface TrimTotalsLabel {
  summary: string | null;
  detail: string | null;
  error: string | null;
}

export function useTrimTotalsLabel(threadId: string): TrimTotalsLabel {
  const [revision, refresh] = useThreadHistoryRevision(threadId);
  const isOpen = useWs().connectionState === 'open';
  const wasOpen = useRef(isOpen);
  const seenRevision = useRef(revision);
  const rereadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [readCount, reread] = useReducer((n: number) => n + 1, 0);
  const [stats, setStats] = useState<ThreadTrimStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Frames missed while disconnected are not replayed.
  useEffect(() => {
    if (isOpen && !wasOpen.current) refresh();
    wasOpen.current = isOpen;
  }, [isOpen, refresh]);

  // Each read scans the whole thread, so changes share one. Later changes leave
  // the timer alone, or a steady stream would postpone the read forever.
  useEffect(() => {
    if (revision === seenRevision.current) return;
    seenRevision.current = revision;
    rereadTimer.current ??= setTimeout(() => {
      rereadTimer.current = null;
      reread();
    }, REREAD_DELAY_MS);
  }, [revision]);

  useEffect(() => {
    setStats(null);
    setError(null);
    return () => {
      if (rereadTimer.current) clearTimeout(rereadTimer.current);
      rereadTimer.current = null;
    };
  }, [threadId]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    threadTrimApi
      .getStats(threadId, signal)
      .then((next) => {
        if (signal.aborted) return;
        setStats(next);
        setError(null);
      })
      .catch((err: unknown) => {
        if (signal.aborted) return;
        setStats(null);
        setError(getErrorMessage(err, 'totals unavailable'));
      });
    return () => controller.abort();
  }, [threadId, readCount]);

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
