import { useEffect, useReducer } from 'react';
import { useWs } from '@desktop/ws/useWs';

const HISTORY_CHANGED_FRAMES = new Set([
  'socket:chat:message_created',
  'socket:chat:message_updated',
  'thread:message',
  'socket:thread:cleared',
  'socket:thread:trimmed',
]);

// The loaded message window can miss changes elsewhere in the thread.
export function useThreadHistoryRevision(threadId: string | null) {
  const { addMessageListener } = useWs();
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!threadId) return;
    return addMessageListener((frame) => {
      if (!HISTORY_CHANGED_FRAMES.has(frame.type)) return;
      const payload = frame.payload as { threadId?: string } | undefined;
      if (payload?.threadId === threadId) refresh();
    });
  }, [addMessageListener, threadId]);

  return [revision, refresh] as const;
}
