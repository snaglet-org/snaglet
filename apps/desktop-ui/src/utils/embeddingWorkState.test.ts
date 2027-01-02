import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmbeddingMaintenanceStatus } from './api/types/embeddings';

const apiMocks = vi.hoisted(() => ({
  getMaintenanceStatus: vi.fn(),
  cancelMaintenanceJob: vi.fn(),
  cancelEmbeddingsBackfill: vi.fn(),
}));

vi.mock('./api', () => ({
  projectsApi: { cancelEmbeddingsBackfill: apiMocks.cancelEmbeddingsBackfill },
  embeddingsApi: {
    getMaintenanceStatus: apiMocks.getMaintenanceStatus,
    cancelMaintenanceJob: apiMocks.cancelMaintenanceJob,
  },
}));

import { embeddingWorkState, useCancelMaintenance } from './embeddingWorkState';

function makeStatus(over: Partial<EmbeddingMaintenanceStatus> = {}): EmbeddingMaintenanceStatus {
  return {
    running: false,
    jobId: null,
    operation: null,
    modelId: null,
    providerId: null,
    modelKey: null,
    requestedNodeType: null,
    startedAt: null,
    finishedAt: null,
    cancelRequested: false,
    total: 0,
    processed: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    deleted: 0,
    estimatedTokensTotal: 0,
    estimatedTokensProcessed: 0,
    currentNodeType: null,
    currentNodeId: null,
    lastError: null,
    ...over,
  } as EmbeddingMaintenanceStatus;
}

describe('embeddingWorkState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    embeddingWorkState.setMaintenance(null);
    embeddingWorkState.finishEmbed('doc-1111111111111-aaaaaaaaa', 'doc');
  });

  afterEach(() => {
    embeddingWorkState.setMaintenance(null);
  });

  it('skips emit and preserves snapshot identity when refreshMaintenance sees identical status', async () => {
    const listener = vi.fn();
    const unsubscribe = embeddingWorkState.subscribe(listener);

    apiMocks.getMaintenanceStatus.mockResolvedValue(makeStatus());
    await embeddingWorkState.refreshMaintenance();
    const firstSnapshot = embeddingWorkState.getSnapshot();
    expect(listener).toHaveBeenCalledTimes(1);

    // Return a fresh object with identical field values.
    apiMocks.getMaintenanceStatus.mockResolvedValue(makeStatus());
    await embeddingWorkState.refreshMaintenance();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(embeddingWorkState.getSnapshot()).toBe(firstSnapshot);

    // Changing any field emits and produces a new snapshot.
    apiMocks.getMaintenanceStatus.mockResolvedValue(
      makeStatus({ running: true, operation: 'backfill', total: 10, processed: 1 })
    );
    await embeddingWorkState.refreshMaintenance();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(embeddingWorkState.getSnapshot()).not.toBe(firstSnapshot);

    unsubscribe();
  });

  it('skips emit when finishEmbed is called for an absent item', () => {
    const listener = vi.fn();
    const unsubscribe = embeddingWorkState.subscribe(listener);

    embeddingWorkState.finishEmbed('missing-1111111111111-aaaaaaaaa', 'doc');
    expect(listener).not.toHaveBeenCalled();

    embeddingWorkState.startEmbed('doc-1111111111111-aaaaaaaaa', 'doc', 'Doc');
    expect(listener).toHaveBeenCalledTimes(1);
    embeddingWorkState.startEmbed('doc-1111111111111-aaaaaaaaa', 'doc', 'Doc');
    expect(listener).toHaveBeenCalledTimes(1);

    embeddingWorkState.finishEmbed('doc-1111111111111-aaaaaaaaa', 'doc');
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });
});

describe('maintenance request ordering', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => embeddingWorkState.setMaintenance(null));

  it('ignores a status read that lands after a newer job is published', async () => {
    let resolve: (value: EmbeddingMaintenanceStatus) => void = () => {};
    apiMocks.getMaintenanceStatus.mockImplementationOnce(
      () =>
        new Promise<EmbeddingMaintenanceStatus>((done) => {
          resolve = done;
        })
    );
    const refresh = embeddingWorkState.refreshMaintenance();
    const next = makeStatus({ running: true, jobId: 'new-job' });
    embeddingWorkState.setMaintenance(next);
    resolve(makeStatus({ running: false, jobId: 'old-job' }));
    await refresh;
    expect(embeddingWorkState.getSnapshot().maintenance).toBe(next);
  });

  it.each(['resolve', 'reject'] as const)(
    'ignores a stale cancel %s after a newer job begins',
    async (outcome) => {
      const oldJob = makeStatus({ running: true, jobId: 'old-job' });
      const newJob = makeStatus({ running: true, jobId: 'new-job' });
      let resolve: (value: EmbeddingMaintenanceStatus) => void = () => {};
      let reject: (error: Error) => void = () => {};
      apiMocks.cancelMaintenanceJob.mockImplementationOnce(
        () =>
          new Promise<EmbeddingMaintenanceStatus>((done, fail) => {
            resolve = done;
            reject = fail;
          })
      );
      embeddingWorkState.setMaintenance(oldJob);
      const { result, rerender } = renderHook(({ job }) => useCancelMaintenance(job), {
        initialProps: { job: oldJob },
      });
      let pending: Promise<void>;
      act(() => {
        pending = result.current.cancel();
        void result.current.cancel();
      });
      expect(apiMocks.cancelMaintenanceJob).toHaveBeenCalledOnce();
      act(() => embeddingWorkState.setMaintenance(newJob));
      rerender({ job: newJob });
      await act(async () => {
        if (outcome === 'resolve') resolve({ ...oldJob, cancelRequested: true });
        else reject(new Error('Old cancel failed'));
        await pending;
      });
      expect(embeddingWorkState.getSnapshot().maintenance).toBe(newJob);
      expect(result.current.cancelError).toBeNull();
      expect(result.current.canceling).toBe(false);
    }
  );

  it('ignores cancel errors after the job finishes', async () => {
    const job = makeStatus({ running: true, jobId: 'old-job' });
    let reject: (error: Error) => void = () => {};
    apiMocks.cancelMaintenanceJob.mockImplementationOnce(
      () =>
        new Promise<EmbeddingMaintenanceStatus>((_done, fail) => {
          reject = fail;
        })
    );
    embeddingWorkState.setMaintenance(job);
    const { result, rerender } = renderHook(({ job }) => useCancelMaintenance(job), {
      initialProps: { job },
    });
    let pending: Promise<void>;
    act(() => {
      pending = result.current.cancel();
    });
    const finished = { ...job, running: false };
    act(() => embeddingWorkState.setMaintenance(finished));
    rerender({ job: finished });
    await act(async () => {
      reject(new Error('Too late'));
      await pending;
    });
    expect(result.current.cancelError).toBeNull();
  });
});

it('does not publish a cancel response after the control unmounts', async () => {
  const job = makeStatus({ running: true, jobId: 'unmounted-job' });
  embeddingWorkState.setMaintenance(job);
  let resolve: (value: EmbeddingMaintenanceStatus) => void = () => {};
  apiMocks.cancelMaintenanceJob.mockImplementationOnce(
    () =>
      new Promise<EmbeddingMaintenanceStatus>((done) => {
        resolve = done;
      })
  );
  const { result, unmount } = renderHook(() => useCancelMaintenance(job));
  let pending: Promise<void>;
  act(() => {
    pending = result.current.cancel();
  });
  unmount();
  await act(async () => {
    resolve({ ...job, cancelRequested: true });
    await pending;
  });
  expect(embeddingWorkState.getSnapshot().maintenance).toBe(job);
  embeddingWorkState.setMaintenance(null);
});
