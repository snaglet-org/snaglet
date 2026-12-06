import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WsMessage } from '@snaglet/shared/types';
import type { EmbeddingMaintenanceStatus, WorkerStatusResponse } from '@desktop/utils/api';
import { embeddingWorkState } from '@desktop/utils/embeddingWorkState';
import { StatusBar } from '../StatusBar';
import { StatusBarProvider, useStatusBarStore } from '../StatusBarContext';
import { DisableWorkersSlot } from './DisableWorkersSlot';

// Mock the workers API surface the slot touches.
const status = vi.fn();
const savePolicy = vi.fn();
const cancelMaintenanceJob = vi.fn();
const getMaintenanceStatus = vi.fn();
const ws = vi.hoisted(() => ({
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  addMessageListener: vi.fn((_listener: (message: WsMessage) => void) => () => {}),
}));
vi.mock('@desktop/ws/useWs', () => ({ useWs: () => ({ ...ws, connectionState: 'closed' }) }));
vi.mock('@desktop/utils/api', () => ({
  workersApi: {
    status: () => status(),
    savePolicy: (patch: Record<string, boolean>) => savePolicy(patch),
  },
  embeddingsApi: {
    cancelMaintenanceJob: () => cancelMaintenanceJob(),
    getMaintenanceStatus: () => getMaintenanceStatus(),
  },
}));

function statusResponse(over: Partial<WorkerStatusResponse['policy']> = {}): WorkerStatusResponse {
  return {
    policy: {
      hooksEnabled: true,
      embeddingsEnabled: true,
      envEnabled: true,
      mode: 'auto',
      ...over,
    },
  } as WorkerStatusResponse;
}

const renderSlot = () =>
  render(
    <StatusBarProvider>
      <DisableWorkersSlot />
      <StatusBar />
    </StatusBarProvider>
  );

beforeEach(() => {
  status.mockReset();
  savePolicy.mockReset();
  cancelMaintenanceJob.mockReset();
  getMaintenanceStatus.mockReset();
  getMaintenanceStatus.mockImplementation(async () => embeddingWorkState.getSnapshot().maintenance);
  embeddingWorkState.setMaintenance(null);
});
afterEach(() => {
  embeddingWorkState.setMaintenance(null);
  vi.clearAllTimers();
});

describe('DisableWorkersSlot', () => {
  it('opens a popover with both disable switches', async () => {
    status.mockResolvedValue(statusResponse());
    renderSlot();
    // The bar shows a "Workers" toggle button.
    const button = await screen.findByText('Workers');
    fireEvent.click(button);
    expect(screen.getByLabelText('Disable scripts')).toBeInTheDocument();
    expect(screen.getByLabelText('Disable background embeddings workers')).toBeInTheDocument();
  });

  it('reflects a disabled process as a checked "Disable" box', async () => {
    status.mockResolvedValue(statusResponse({ hooksEnabled: false }));
    renderSlot();
    fireEvent.click(await screen.findByText('Workers'));
    await waitFor(() => {
      expect(screen.getByLabelText('Disable scripts')).toBeChecked();
    });
    // embeddings still enabled → its "Disable" box is unchecked.
    expect(screen.getByLabelText('Disable background embeddings workers')).not.toBeChecked();
  });

  it('checking "Disable scripts" persists hooksEnabled:false (inverted)', async () => {
    status.mockResolvedValue(statusResponse());
    savePolicy.mockResolvedValue({
      hooksEnabled: false,
      embeddingsEnabled: true,
      envEnabled: true,
      mode: 'auto',
    });
    renderSlot();
    fireEvent.click(await screen.findByText('Workers'));
    fireEvent.click(screen.getByLabelText('Disable scripts'));
    await waitFor(() => {
      expect(savePolicy).toHaveBeenCalledWith({ hooksEnabled: false });
    });
  });

  it('disables the switches when background work is off at the environment level', async () => {
    status.mockResolvedValue(statusResponse({ envEnabled: false }));
    renderSlot();
    fireEvent.click(await screen.findByText('Workers'));
    await waitFor(() => {
      expect(screen.getByLabelText('Disable scripts')).toBeDisabled();
    });
    expect(screen.getByLabelText('Disable background embeddings workers')).toBeDisabled();
  });
});

it('keeps a saved switch when a status read that began before the save lands after it', async () => {
  vi.useFakeTimers();
  try {
    let landStale: (value: WorkerStatusResponse) => void = () => {};
    status.mockResolvedValueOnce(statusResponse());
    status.mockImplementationOnce(
      () =>
        new Promise<WorkerStatusResponse>((resolve) => {
          landStale = resolve;
        })
    );
    savePolicy.mockResolvedValue(statusResponse({ hooksEnabled: false }).policy);
    renderSlot();
    await act(async () => {});
    fireEvent.click(screen.getByText('Workers'));
    // The 5s poll goes out and is still in flight when the switch is saved.
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(screen.getByLabelText('Disable scripts'));
    await act(async () => {});
    expect(screen.getByLabelText('Disable scripts')).toBeChecked();

    await act(async () => landStale(statusResponse()));
    expect(screen.getByLabelText('Disable scripts')).toBeChecked();
  } finally {
    vi.useRealTimers();
  }
});

it('distinguishes the automatic environment gate from enabled worker switches', async () => {
  status.mockResolvedValue({ ...statusResponse(), automaticLocalIntelligenceEnabled: false });
  renderSlot();
  fireEvent.click(await screen.findByText('Workers'));
  expect(
    await screen.findByText(/Automatic indexing is off in this environment/)
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Disable background embeddings workers')).not.toBeChecked();
});

it('opens actual worker switches from the embeddings pane link', async () => {
  status.mockResolvedValue(statusResponse());
  renderSlot();
  await screen.findByText('Workers');
  act(() => window.dispatchEvent(new Event('snaglet:open-worker-controls')));
  expect(screen.getByLabelText('Disable background embeddings workers')).toBeInTheDocument();
});

it('does not poll while closed and avoids StatusBar churn when policy is unchanged', async () => {
  vi.useFakeTimers();
  try {
    const storeListener = vi.fn();
    const Observer = () => {
      const store = useStatusBarStore();
      store.subscribe(storeListener);
      return null;
    };
    status.mockImplementation(async () => ({
      ...statusResponse(),
      automaticLocalIntelligenceEnabled: true,
      workers: [],
      queue: { total: Math.random(), capped: false, cap: 0, byKind: {}, ready: true },
    }));

    render(
      <StatusBarProvider>
        <Observer />
        <DisableWorkersSlot />
        <StatusBar />
      </StatusBarProvider>
    );
    await act(async () => {});
    expect(status).toHaveBeenCalledTimes(1);
    const mutationsAfterMount = storeListener.mock.calls.length;

    // Closed / idle: advancing timers does not poll.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(status).toHaveBeenCalledTimes(1);

    // Opening the popover refreshes once and polls every 5s while open without StatusBar churn.
    fireEvent.click(screen.getByText('Workers'));
    await act(async () => {});
    expect(status).toHaveBeenCalledTimes(2);
    expect(storeListener).toHaveBeenCalledTimes(mutationsAfterMount);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(status).toHaveBeenCalledTimes(3);
    expect(storeListener).toHaveBeenCalledTimes(mutationsAfterMount);

    // Closing the popover stops the 5s timer.
    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(status).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it('surfaces running backfill when embeddings workers are disabled and lets the user cancel it', async () => {
  status.mockResolvedValue(statusResponse({ embeddingsEnabled: false }));
  const running = {
    running: true,
    jobId: 'job-1111111111111-aaaaaaaaa',
    operation: 'backfill',
    modelId: 'model-1',
    providerId: 'local',
    modelKey: 'local:embed',
    requestedNodeType: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    cancelRequested: false,
    total: 12,
    processed: 4,
    succeeded: 4,
    failed: 0,
    skipped: 0,
    deleted: 0,
    estimatedTokensTotal: 0,
    estimatedTokensProcessed: 0,
    currentNodeType: 'doc',
    currentNodeId: 'doc-1111111111111-aaaaaaaaa',
    lastError: null,
  } as EmbeddingMaintenanceStatus;
  embeddingWorkState.setMaintenance(running);
  cancelMaintenanceJob.mockResolvedValue({ ...running, cancelRequested: true });

  renderSlot();
  fireEvent.click(await screen.findByText('Workers'));
  expect(screen.getByText('Backfill running (4/12)')).toBeInTheDocument();
  expect(
    screen.getByText(/Background sweeps are disabled; this active backfill keeps running/)
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel backfill' }));
  await waitFor(() => expect(cancelMaintenanceJob).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled();
});

it('shows an error alert if canceling the running backfill fails in the workers popover', async () => {
  status.mockResolvedValue(statusResponse({ embeddingsEnabled: true }));
  embeddingWorkState.setMaintenance({
    running: true,
    jobId: 'job-1111111111111-aaaaaaaaa',
    operation: 'backfill',
    modelId: 'model-1',
    providerId: 'local',
    modelKey: 'local:embed',
    requestedNodeType: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    cancelRequested: false,
    total: 12,
    processed: 4,
    succeeded: 4,
    failed: 0,
    skipped: 0,
    deleted: 0,
    estimatedTokensTotal: 0,
    estimatedTokensProcessed: 0,
    currentNodeType: 'doc',
    currentNodeId: 'doc-1111111111111-aaaaaaaaa',
    lastError: null,
  } as EmbeddingMaintenanceStatus);
  cancelMaintenanceJob.mockRejectedValueOnce(new Error('Network down'));

  renderSlot();
  fireEvent.click(await screen.findByText('Workers'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel backfill' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
  expect(screen.getByRole('button', { name: 'Cancel backfill' })).toBeEnabled();
});

it('discovers a backfill started elsewhere when worker controls open', async () => {
  status.mockResolvedValue(statusResponse());
  getMaintenanceStatus.mockResolvedValue({
    running: true,
    jobId: 'external-job',
    processed: 2,
    total: 7,
  });
  renderSlot();
  fireEvent.click(await screen.findByText('Workers'));
  expect(await screen.findByText('Backfill running (2/7)')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel backfill' })).toBeEnabled();
});

it('refreshes closed worker tone after a settings websocket event', async () => {
  status.mockResolvedValue(statusResponse());
  renderSlot();
  const button = await screen.findByRole('button', { name: /Workers/ });
  await waitFor(() => expect(status).toHaveBeenCalledOnce());
  const before = button.className;
  status.mockResolvedValue(statusResponse({ hooksEnabled: false }));
  await act(async () => {
    const listener =
      ws.addMessageListener.mock.calls[ws.addMessageListener.mock.calls.length - 1]?.[0];
    listener?.({
      channel: 'settings',
      type: 'settings:changed',
      payload: { category: 'workers', key: 'hooks_enabled' },
    });
  });
  expect(status).toHaveBeenCalledTimes(2);
  expect(button.className).not.toBe(before);
});
