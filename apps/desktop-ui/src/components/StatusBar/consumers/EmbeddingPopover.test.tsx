import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { embeddingWorkState, useEmbeddingWork } from '@desktop/utils/embeddingWorkState';
import { DashboardNavigationProvider } from '@desktop/pages/Dashboard/selection/DashboardNavigationContext';
import type { EmbeddingMaintenanceStatus } from '@desktop/utils/api/types/embeddings';
import { EmbeddingPopover } from './EmbeddingPopover';

const apiMocks = vi.hoisted(() => ({
  getMaintenanceStatus: vi.fn(),
  getProject: vi.fn(),
  cancelMaintenanceJob: vi.fn(),
  cancelEmbeddingsBackfill: vi.fn(),
}));

vi.mock('@desktop/utils/api', () => ({
  projectsApi: {
    get: apiMocks.getProject,
    cancelEmbeddingsBackfill: apiMocks.cancelEmbeddingsBackfill,
  },
  embeddingsApi: {
    getMaintenanceStatus: apiMocks.getMaintenanceStatus,
    cancelMaintenanceJob: apiMocks.cancelMaintenanceJob,
  },
}));

function makeStatus(over: Partial<EmbeddingMaintenanceStatus> = {}): EmbeddingMaintenanceStatus {
  return {
    running: false,
    jobId: 'job-1111111111111-aaaaaaaaa',
    operation: 'backfill',
    modelId: 'model-1',
    providerId: 'local',
    modelKey: 'local:embed',
    requestedNodeType: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    cancelRequested: false,
    total: 20,
    processed: 5,
    succeeded: 5,
    failed: 0,
    skipped: 0,
    deleted: 0,
    estimatedTokensTotal: 0,
    estimatedTokensProcessed: 0,
    currentNodeType: 'doc',
    currentNodeId: 'doc-1111111111111-aaaaaaaaa',
    lastError: null,
    ...over,
  } as EmbeddingMaintenanceStatus;
}

describe('EmbeddingPopover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const item of embeddingWorkState.getSnapshot().items)
      embeddingWorkState.finishEmbed(item.nodeId, item.nodeType);
    embeddingWorkState.setMaintenance(null);
    apiMocks.getProject.mockImplementation(async (id: string) => ({
      id,
      name: 'project folder',
      folderPath: '/workspace/project',
      containerId: id,
      githubUrl: null,
      description: null,
      fileIndexingEnabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    apiMocks.getMaintenanceStatus.mockResolvedValue(makeStatus({ running: false }));
  });

  it('shows a Cancel button only while maintenance is running and handles loading', async () => {
    let resolveCancel: (value: EmbeddingMaintenanceStatus) => void = () => {};
    apiMocks.cancelMaintenanceJob.mockImplementation(
      () =>
        new Promise<EmbeddingMaintenanceStatus>((resolve) => {
          resolveCancel = resolve;
        })
    );

    const running = makeStatus({ running: true });
    embeddingWorkState.setMaintenance(running);
    apiMocks.getMaintenanceStatus.mockResolvedValue(running);
    render(<EmbeddingPopover maintenance={running} items={[]} />);

    const cancelButton = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelButton);

    expect(apiMocks.cancelMaintenanceJob).toHaveBeenCalledOnce();
    const loadingButton = screen.getByRole('button', { name: 'Canceling…' });
    expect(loadingButton).toBeDisabled();

    resolveCancel(makeStatus({ running: true, cancelRequested: true }));
    await waitFor(() =>
      expect(screen.getByText('Stopping after current item…')).toBeInTheDocument()
    );
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
  });

  it('shows an error message and allows retrying if canceling fails', async () => {
    apiMocks.cancelMaintenanceJob.mockRejectedValueOnce(new Error('Cancel request failed'));

    const running = makeStatus({ running: true });
    embeddingWorkState.setMaintenance(running);
    apiMocks.getMaintenanceStatus.mockResolvedValue(running);
    render(<EmbeddingPopover maintenance={running} items={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cancel request failed');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  const projectId = 'container-1111111111111-aaaaaaaaa';
  const LivePopover = () => {
    const work = useEmbeddingWork();
    return <EmbeddingPopover maintenance={work.maintenance} items={work.items} />;
  };

  it('cancels a project backfill and keeps stopping state when the popover reopens', async () => {
    let resolveCancel: (value: { cancelling: boolean }) => void = () => {};
    apiMocks.cancelEmbeddingsBackfill.mockImplementationOnce(
      () =>
        new Promise<{ cancelling: boolean }>((resolve) => {
          resolveCancel = resolve;
        })
    );
    embeddingWorkState.startEmbed(projectId, 'project', 'Project folder', true);
    const first = render(<LivePopover />);
    const button = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(apiMocks.cancelEmbeddingsBackfill).toHaveBeenCalledExactlyOnceWith(projectId);
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
    first.unmount();
    render(<LivePopover />);
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
    await act(async () => resolveCancel({ cancelling: true }));
    expect(screen.getByText('Stopping embedding work…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
    act(() => embeddingWorkState.finishEmbed(projectId, 'project'));
    expect(screen.getByText('No embeddings in progress.')).toBeInTheDocument();
    expect(apiMocks.cancelMaintenanceJob).not.toHaveBeenCalled();
  });

  it('shows a project cancel error and allows retrying', async () => {
    apiMocks.cancelEmbeddingsBackfill
      .mockRejectedValueOnce(new Error('Could not cancel project'))
      .mockResolvedValueOnce({ cancelling: true });
    embeddingWorkState.startEmbed(projectId, 'project', 'Project folder', true);
    render(<LivePopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not cancel project');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Stopping embedding work…')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores a late cancel failure after a same-project backfill finishes and starts again', async () => {
    let rejectCancel: (reason: Error) => void = () => {};
    apiMocks.cancelEmbeddingsBackfill.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectCancel = reject;
        })
    );
    embeddingWorkState.startEmbed(projectId, 'project', 'Project folder', true);
    render(<LivePopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    act(() => {
      embeddingWorkState.finishEmbed(projectId, 'project');
      embeddingWorkState.startEmbed(projectId, 'project', 'Project folder', true);
    });
    await act(async () => rejectCancel(new Error('Old cancel request failed')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('shows the project and full folder path and opens that project settings', async () => {
    apiMocks.getProject.mockResolvedValueOnce({
      id: projectId,
      name: 'Test project',
      folderPath: '/workspace/projects/test-project',
    });
    embeddingWorkState.startEmbed(projectId, 'project', 'project folder', true);
    const openProjectSettings = vi.fn();
    const onNavigate = vi.fn();
    const work = embeddingWorkState.getSnapshot();
    render(
      <DashboardNavigationProvider
        value={{
          openInPane: vi.fn(),
          openThreadAgent: vi.fn(),
          requestReveal: vi.fn(),
          openProjectSettings,
        }}
      >
        <EmbeddingPopover maintenance={null} items={work.items} onNavigate={onNavigate} />
      </DashboardNavigationProvider>
    );
    expect(await screen.findByText('Embedding Test project')).toBeInTheDocument();
    expect(screen.getByText('/workspace/projects/test-project')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open project settings' }));
    expect(openProjectSettings).toHaveBeenCalledExactlyOnceWith(projectId);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(apiMocks.getProject).toHaveBeenCalledExactlyOnceWith(projectId);
  });

  it('does not refetch project details as the elapsed time updates', async () => {
    vi.useFakeTimers();
    try {
      embeddingWorkState.startEmbed(projectId, 'project', 'project folder', true);
      render(<LivePopover />);
      await act(async () => {});
      expect(apiMocks.getProject).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(apiMocks.getProject).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps cancellation available when project details cannot be read', async () => {
    apiMocks.getProject.mockRejectedValueOnce(new Error('Project unavailable'));
    embeddingWorkState.startEmbed(projectId, 'project', 'project folder', true);
    render(<LivePopover />);
    expect(await screen.findByText('Folder path unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('does not show a Cancel button when only manual items are active', () => {
    render(
      <EmbeddingPopover
        maintenance={makeStatus({ running: false })}
        items={[
          {
            nodeId: 'doc-1111111111111-aaaaaaaaa',
            nodeType: 'doc',
            nodeTitle: 'Quarterly plan',
            startedAt: new Date().toISOString(),
          },
        ]}
      />
    );
    expect(screen.getByText('Embedding Quarterly plan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument();
  });
});
