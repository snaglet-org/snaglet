import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectIndexingRuntime } from '@snaglet/shared/types';
import { embeddingWorkState } from '@desktop/utils/embeddingWorkState';
import { emitLibraryEvent } from '@desktop/utils/workspaceEvents';
import { StatusBar } from '../StatusBar';
import { StatusBarProvider, useStatusBarStore } from '../StatusBarContext';
import { EmbeddingSlot } from './EmbeddingSlot';

const apiMocks = vi.hoisted(() => ({
  getMaintenanceStatus: vi.fn(),
  cancelMaintenanceJob: vi.fn(),
  cancelEmbeddingsBackfill: vi.fn(),
}));

vi.mock('@desktop/utils/api', () => ({
  projectsApi: { cancelEmbeddingsBackfill: apiMocks.cancelEmbeddingsBackfill },
  embeddingsApi: {
    getMaintenanceStatus: apiMocks.getMaintenanceStatus,
    cancelMaintenanceJob: apiMocks.cancelMaintenanceJob,
  },
}));

const idleStatus = {
  running: false,
  jobId: null,
  operation: null,
  modelId: null,
  providerId: null,
  modelKey: null,
  requestedNodeType: null,
  startedAt: null,
  finishedAt: null,
  cancelledAt: null,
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
};

const renderSlot = () =>
  render(
    <StatusBarProvider>
      <EmbeddingSlot />
      <StatusBar />
    </StatusBarProvider>
  );

describe('EmbeddingSlot', () => {
  beforeEach(async () => {
    apiMocks.getMaintenanceStatus.mockResolvedValue(idleStatus);
    for (const item of embeddingWorkState.getSnapshot().items) {
      embeddingWorkState.finishEmbed(item.nodeId, item.nodeType);
    }
    await embeddingWorkState.refreshMaintenance();
    vi.clearAllMocks();
  });

  afterEach(() => vi.clearAllMocks());

  it('shows a muted idle chip and lists a manual embed while it is active', async () => {
    renderSlot();
    expect(await screen.findByRole('button', { name: '0 embeddings' })).toHaveAttribute(
      'title',
      'No embeddings in progress'
    );

    act(() => embeddingWorkState.startEmbed('doc-1', 'doc', 'Quarterly plan'));
    const active = await screen.findByRole('button', { name: 'Embedding' });
    fireEvent.click(active);
    expect(screen.getByText('Embedding Quarterly plan')).toBeInTheDocument();
    expect(screen.getByText(/doc · \d+s elapsed/)).toBeInTheDocument();
  });

  it('tracks same-ID nodes of different types independently', async () => {
    renderSlot();

    act(() => {
      embeddingWorkState.startEmbed('doc-1', 'doc', 'Document title');
      embeddingWorkState.startEmbed('doc-1', 'task', 'Task title');
      embeddingWorkState.finishEmbed('doc-1', 'doc');
    });

    const active = await screen.findByRole('button', { name: 'Embedding' });
    fireEvent.click(active);
    expect(screen.queryByText('Embedding Document title')).not.toBeInTheDocument();
    expect(screen.getByText('Embedding Task title')).toBeInTheDocument();
    expect(screen.getByText(/task · \d+s elapsed/)).toBeInTheDocument();
  });

  const projectId = 'container-1111111111111-aaaaaaaaa';
  const projectRuntime = (
    overrides: Partial<ProjectIndexingRuntime> = {}
  ): ProjectIndexingRuntime => ({
    op: 'scanning',
    activeExclusiveOp: 'backfill',
    backfill: null,
    lastCheckedAt: null,
    lastError: null,
    ...overrides,
  });
  const updateProject = (runtime: ProjectIndexingRuntime, id = projectId) =>
    act(() => emitLibraryEvent({ type: 'file-indexing-status-changed', projectId: id, runtime }));

  it('activates for a project backfill from its scan phase and keeps one item through progress', async () => {
    renderSlot();
    await screen.findByRole('button', { name: '0 embeddings' });

    updateProject(projectRuntime());
    fireEvent.click(await screen.findByRole('button', { name: 'Embedding' }));
    expect(screen.getByText('Embedding project folder')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    const startedAt = embeddingWorkState.getSnapshot().items[0].startedAt;

    updateProject(
      projectRuntime({
        op: 'embedding',
        backfill: { total: 10, processed: 3, embedded: 3, reused: 0, failed: 0 },
      })
    );
    expect(embeddingWorkState.getSnapshot().items).toHaveLength(1);
    expect(embeddingWorkState.getSnapshot().items[0].startedAt).toBe(startedAt);

    updateProject(projectRuntime({ op: 'idle', activeExclusiveOp: null }));
    expect(await screen.findByRole('button', { name: '0 embeddings' })).toBeInTheDocument();
  });

  it.each([
    { op: 'cancelled' as const, lastError: null },
    { op: 'idle' as const, lastError: 'Embedding failed' },
  ])(
    'clears project embedding activity on $op with error $lastError',
    async ({ op, lastError }) => {
      renderSlot();
      updateProject(projectRuntime({ op: 'embedding' }));
      await screen.findByRole('button', { name: 'Embedding' });

      updateProject(projectRuntime({ op, lastError, activeExclusiveOp: null }));
      expect(await screen.findByRole('button', { name: '0 embeddings' })).toBeInTheDocument();
    }
  );

  it('keeps other projects and manual embeds active when a project finishes', async () => {
    renderSlot();
    updateProject(projectRuntime());
    updateProject(
      projectRuntime({ op: 'embedding', activeExclusiveOp: null }),
      'container-2222222222222-bbbbbbbbb'
    );
    act(() => embeddingWorkState.startEmbed('doc-1', 'doc', 'Document title'));

    updateProject(projectRuntime({ op: 'idle', activeExclusiveOp: null }));
    expect(embeddingWorkState.getSnapshot().items).toHaveLength(2);
    expect(await screen.findByRole('button', { name: 'Embedding' })).toBeInTheDocument();

    updateProject(
      projectRuntime({ op: 'idle', activeExclusiveOp: null }),
      'container-2222222222222-bbbbbbbbb'
    );
    expect(embeddingWorkState.getSnapshot().items).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Embedding' })).toBeInTheDocument();
    act(() => embeddingWorkState.finishEmbed('doc-1', 'doc'));
    expect(await screen.findByRole('button', { name: '0 embeddings' })).toBeInTheDocument();
  });

  it('does not count plain folder scans or clearing as embedding activity', async () => {
    renderSlot();
    updateProject(projectRuntime({ activeExclusiveOp: null }));
    updateProject(projectRuntime({ op: 'clearing', activeExclusiveOp: 'clear' }));
    expect(await screen.findByRole('button', { name: '0 embeddings' })).toBeInTheDocument();
  });

  it('uses project lifecycle events without polling workspace maintenance during project work', async () => {
    vi.useFakeTimers();
    try {
      renderSlot();
      await act(async () => {});
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);
      updateProject(projectRuntime());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);
      updateProject(projectRuntime({ op: 'idle', activeExclusiveOp: null }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows maintenance progress and errors', async () => {
    apiMocks.getMaintenanceStatus.mockResolvedValue({
      ...idleStatus,
      running: true,
      operation: 'backfill',
      startedAt: new Date().toISOString(),
      total: 500,
      processed: 142,
      succeeded: 139,
      failed: 3,
      currentNodeType: 'doc',
      currentNodeId: 'doc-current',
    });

    renderSlot();
    const active = await screen.findByRole('button', { name: 'Embedding' });
    fireEvent.click(active);
    await waitFor(() => expect(screen.getByText('Backfill')).toBeInTheDocument());
    expect(screen.getByText('142/500 processed')).toBeInTheDocument();
    expect(screen.getByText('3 errors')).toBeInTheDocument();
    expect(screen.getByText('Embedding doc doc-current')).toBeInTheDocument();
  });

  it('counts a single failure as one error, not "1 errors"', async () => {
    apiMocks.getMaintenanceStatus.mockResolvedValue({
      ...idleStatus,
      running: true,
      operation: 'backfill',
      startedAt: new Date().toISOString(),
      total: 10,
      processed: 4,
      succeeded: 3,
      failed: 1,
    });

    renderSlot();
    fireEvent.click(await screen.findByRole('button', { name: 'Embedding' }));
    await waitFor(() => expect(screen.getByText('Backfill')).toBeInTheDocument());
    expect(screen.getByText('1 error')).toBeInTheDocument();
  });

  it('stops polling and avoids StatusBar churn while idle', async () => {
    vi.useFakeTimers();
    try {
      const storeListener = vi.fn();
      const Observer = () => {
        const store = useStatusBarStore();
        store.subscribe(storeListener);
        return null;
      };
      render(
        <StatusBarProvider>
          <Observer />
          <EmbeddingSlot />
          <StatusBar />
        </StatusBarProvider>
      );
      await act(async () => {});
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);
      const callsAfterMount = storeListener.mock.calls.length;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);
      expect(storeListener).toHaveBeenCalledTimes(callsAfterMount);

      // Event-driven refresh triggers on file embedding coverage changes without churning StatusBar.
      act(() => emitLibraryEvent({ type: 'file-embedding-coverage-changed' }));
      await act(async () => {});
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(2);
      expect(storeListener).toHaveBeenCalledTimes(callsAfterMount);
    } finally {
      vi.useRealTimers();
    }
  });

  it('polls every 2s while maintenance is running and stops once it finishes', async () => {
    vi.useFakeTimers();
    try {
      const running = {
        ...idleStatus,
        running: true,
        operation: 'backfill' as const,
        startedAt: new Date().toISOString(),
        total: 10,
        processed: 2,
      };
      apiMocks.getMaintenanceStatus.mockResolvedValue(running);

      renderSlot();
      await act(async () => {});
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(2);

      apiMocks.getMaintenanceStatus.mockResolvedValue(idleStatus);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(3);

      // Now idle again — no more 2s polling.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(apiMocks.getMaintenanceStatus).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows canceling a running maintenance job from the popover', async () => {
    const running = {
      ...idleStatus,
      running: true,
      jobId: 'job-1111111111111-aaaaaaaaa',
      operation: 'backfill' as const,
      startedAt: new Date().toISOString(),
      total: 10,
      processed: 2,
    };
    apiMocks.getMaintenanceStatus.mockResolvedValue(running);
    apiMocks.cancelMaintenanceJob.mockResolvedValue({ ...running, cancelRequested: true });

    renderSlot();
    fireEvent.click(await screen.findByRole('button', { name: 'Embedding' }));
    const cancelBtn = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelBtn);

    await waitFor(() => expect(apiMocks.cancelMaintenanceJob).toHaveBeenCalledOnce());
    expect(await screen.findByText('Stopping after current item…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
  });
});
