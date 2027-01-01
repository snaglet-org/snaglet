import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getErrorMessage } from '@snaglet/shared/utils';
import { embeddingsApi, projectsApi } from './api';
import type { EmbeddingMaintenanceStatus } from './api/types/embeddings';

export interface EmbedWorkItem {
  nodeId: string;
  nodeType: string;
  nodeTitle: string;
  startedAt: string;
  canCancel?: boolean;
  canceling?: boolean;
  cancelRequested?: boolean;
  cancelError?: string | null;
}
interface State {
  items: EmbedWorkItem[];
  maintenance: EmbeddingMaintenanceStatus | null;
}
let state: State = { items: [], maintenance: null };
let maintenanceRevision = 0;
let refreshSequence = 0;
const workTokens = new Map<string, symbol>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function isSameMaintenanceStatus(
  a: EmbeddingMaintenanceStatus | null,
  b: EmbeddingMaintenanceStatus | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a) as Array<keyof EmbeddingMaintenanceStatus>;
  const keysB = Object.keys(b) as Array<keyof EmbeddingMaintenanceStatus>;
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

function setMaintenance(maintenance: EmbeddingMaintenanceStatus | null): void {
  if (isSameMaintenanceStatus(state.maintenance, maintenance)) return;
  maintenanceRevision += 1;
  state = { ...state, maintenance };
  emit();
}

export const embeddingWorkState = {
  getSnapshot: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  startEmbed(nodeId: string, nodeType: string, nodeTitle = nodeId, canCancel = false) {
    const existing = state.items.find(
      (item) => item.nodeId === nodeId && item.nodeType === nodeType
    );
    if (existing) {
      if (Boolean(existing.canCancel) === canCancel) return;
      state = {
        ...state,
        items: state.items.map((item) => (item === existing ? { ...item, canCancel } : item)),
      };
    } else {
      workTokens.set(`${nodeType}:${nodeId}`, Symbol());
      state = {
        ...state,
        items: [
          ...state.items,
          { nodeId, nodeType, nodeTitle, startedAt: new Date().toISOString(), canCancel },
        ],
      };
    }
    emit();
  },
  async cancelProjectEmbed(nodeId: string) {
    const item = state.items.find(
      (entry) => entry.nodeId === nodeId && entry.nodeType === 'project'
    );
    if (!item?.canCancel || item.canceling || item.cancelRequested) return;
    const key = `project:${nodeId}`;
    const token = workTokens.get(key);
    const update = (
      patch: Partial<Pick<EmbedWorkItem, 'canceling' | 'cancelRequested' | 'cancelError'>>
    ) => {
      if (workTokens.get(key) !== token) return;
      state = {
        ...state,
        items: state.items.map((entry) =>
          entry.nodeId === nodeId && entry.nodeType === 'project' ? { ...entry, ...patch } : entry
        ),
      };
      emit();
    };
    update({ canceling: true, cancelError: null });
    try {
      await projectsApi.cancelEmbeddingsBackfill(nodeId);
      update({ cancelRequested: true });
    } catch (err) {
      update({ cancelError: getErrorMessage(err, 'Could not stop project embeddings') });
    } finally {
      update({ canceling: false });
    }
  },
  finishEmbed(nodeId: string, nodeType: string) {
    const nextItems = state.items.filter(
      (item) => item.nodeId !== nodeId || item.nodeType !== nodeType
    );
    if (nextItems.length === state.items.length) return;
    workTokens.delete(`${nodeType}:${nodeId}`);
    state = {
      ...state,
      items: nextItems,
    };
    emit();
  },
  setMaintenance,
  async refreshMaintenance() {
    const sequence = ++refreshSequence;
    const revision = maintenanceRevision;
    try {
      const maintenance = await embeddingsApi.getMaintenanceStatus();
      if (sequence === refreshSequence && revision === maintenanceRevision)
        setMaintenance(maintenance);
      return maintenance;
    } catch (err) {
      console.debug('[embeddingWorkState] refreshMaintenance failed', getErrorMessage(err));
      return null;
    }
  },
};
export function useEmbeddingWork() {
  return useSyncExternalStore(
    embeddingWorkState.subscribe,
    embeddingWorkState.getSnapshot,
    embeddingWorkState.getSnapshot
  );
}

/** Shared cancel state and action for popovers displaying a running maintenance job. */
export function useCancelMaintenance(maintenance: EmbeddingMaintenanceStatus | null) {
  const [canceling, setCanceling] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const mounted = useRef(false);
  const current = useRef(maintenance);
  const request = useRef(0);
  const inflight = useRef(false);
  current.current = maintenance;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current += 1;
    };
  }, []);

  useEffect(() => {
    request.current += 1;
    inflight.current = false;
    setCanceling(false);
    setCancelRequested(false);
    setCancelError(null);
  }, [maintenance?.running, maintenance?.jobId]);

  const stopping = Boolean(maintenance?.cancelRequested) || cancelRequested;

  const cancel = useCallback(async () => {
    const job = current.current;
    if (!job?.running || inflight.current || job.cancelRequested || stopping) return;
    const sequence = ++request.current;
    const revision = maintenanceRevision;
    const isCurrent = () =>
      mounted.current &&
      request.current === sequence &&
      current.current?.running === true &&
      current.current.jobId === job.jobId &&
      (revision === maintenanceRevision ||
        (state.maintenance?.running === true && state.maintenance.jobId === job.jobId));
    inflight.current = true;
    setCanceling(true);
    setCancelError(null);
    try {
      const next = await embeddingsApi.cancelMaintenanceJob();
      if (!isCurrent()) return;
      if (next.jobId !== job.jobId) {
        void embeddingWorkState.refreshMaintenance();
        return;
      }
      setMaintenance(next);
      setCancelRequested(next.running && Boolean(next.cancelRequested));
    } catch (err) {
      if (isCurrent()) setCancelError(getErrorMessage(err, 'Could not cancel backfill'));
    } finally {
      if (mounted.current && request.current === sequence) {
        inflight.current = false;
        setCanceling(false);
      }
    }
  }, [stopping]);

  return { canceling, stopping, cancelError, cancel };
}
