/**
 * ActivityDisclosure — keeps heavy tool I/O and thinking prose out of the DOM
 * and memory until the user expands a completed disclosure, fetches full steps
 * on demand via `threadsApi.getRunActivity`, and drops them on collapse.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

const api = vi.hoisted(() => ({
  getRunActivity: vi.fn(),
}));

vi.mock('@desktop/utils/api/threads', () => ({ threadsApi: api }));

import { ActivityDisclosure } from './ActivityDisclosure';
import type { RunActivity } from '../hooks/types';

function makeSummaryActivity(over: Partial<RunActivity> = {}): RunActivity {
  return {
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    status: 'complete',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:05.000Z',
    detailsLoaded: false,
    steps: [
      {
        kind: 'thinking',
        id: 't1',
        text: '',
        live: false,
        createdAt: '2026-01-01T00:00:01.000Z',
      },
      {
        kind: 'tool_call',
        id: 'c1',
        toolName: 'shell',
        input: {},
        success: true,
        durationMs: 25,
        status: 'done',
        createdAt: '2026-01-01T00:00:02.000Z',
      },
    ],
    ...over,
  };
}

function makeFullRecords() {
  return [
    {
      id: 't1',
      agentId: 'agent-1',
      runId: 'run-1',
      actionType: 'thinking',
      triggerType: 'message_received',
      reason: null,
      content: 'Deep reasoning text',
      tokenEstimate: 10,
      tool: null,
      toolInput: null,
      toolOutput: null,
      durationMs: null,
      createdAt: '2026-01-01T00:00:01.000Z',
      threadId: 'thread-1',
      runStatus: 'completed',
      runStartedAt: '2026-01-01T00:00:00.000Z',
      runFinishedAt: '2026-01-01T00:00:05.000Z',
      runProviderId: null,
      runModel: null,
      runInputTokens: null,
      runOutputTokens: null,
      runCacheReadTokens: null,
      runCacheCreationTokens: null,
      runProviderCalls: null,
    },
    {
      id: 'c1',
      agentId: 'agent-1',
      runId: 'run-1',
      actionType: 'tool_call',
      triggerType: 'message_received',
      reason: null,
      content: null,
      tokenEstimate: 0,
      tool: 'shell',
      toolInput: { op: 'run', cmd: 'ls -la' },
      toolOutput: { output: 'file1.txt\nfile2.txt' },
      durationMs: 25,
      createdAt: '2026-01-01T00:00:02.000Z',
      threadId: 'thread-1',
      runStatus: 'completed',
      runStartedAt: '2026-01-01T00:00:00.000Z',
      runFinishedAt: '2026-01-01T00:00:05.000Z',
      runProviderId: null,
      runModel: null,
      runInputTokens: null,
      runOutputTokens: null,
      runCacheReadTokens: null,
      runCacheCreationTokens: null,
      runProviderCalls: null,
    },
  ];
}

beforeEach(() => {
  api.getRunActivity.mockReset();
});

describe('ActivityDisclosure — lazy rendering and fetching', () => {
  it('does not mount activityBody or fetch full steps while collapsed', () => {
    const { container } = render(
      <ActivityDisclosure activity={makeSummaryActivity()} agentName="Ada" />
    );

    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('details > div')).toBeNull();
    expect(container.querySelector('pre')).toBeNull();
    expect(screen.getByText(/1 thought · 1 tool call/)).toBeInTheDocument();
    expect(api.getRunActivity).not.toHaveBeenCalled();
  });

  it('fetches full steps on expand and drops them from DOM & memory on collapse', async () => {
    api.getRunActivity.mockResolvedValue(makeFullRecords());
    const { container } = render(
      <ActivityDisclosure activity={makeSummaryActivity()} agentName="Ada" />
    );
    const summary = container.querySelector('summary')!;

    fireEvent.click(summary);
    await waitFor(() => {
      expect(api.getRunActivity).toHaveBeenCalledWith('thread-1', 'run-1');
    });

    await waitFor(() => {
      expect(screen.getByText('Deep reasoning text')).toBeInTheDocument();
    });
    expect(screen.getByText(/ls -la/)).toBeInTheDocument();
    expect(screen.getByText(/file1\.txt/)).toBeInTheDocument();

    // Collapse unmounts activityBody and clears fetched step state.
    fireEvent.click(summary);
    await waitFor(() => {
      expect(container.querySelector('details > div')).toBeNull();
    });
    expect(screen.queryByText('Deep reasoning text')).toBeNull();

    // Re-expanding fetches again since payloads were dropped on collapse.
    fireEvent.click(summary);
    await waitFor(() => expect(api.getRunActivity).toHaveBeenCalledTimes(2));
  });

  it('surfaces a fetch error inside the body and retries on click', async () => {
    api.getRunActivity
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(makeFullRecords());

    const { container } = render(
      <ActivityDisclosure activity={makeSummaryActivity()} agentName="Ada" />
    );
    fireEvent.click(container.querySelector('summary')!);

    await waitFor(() => {
      expect(screen.getByText(/Couldn’t load activity: network down/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Deep reasoning text')).toBeInTheDocument();
    });
  });

  it('auto-collapses a completed live run without firing getRunActivity', () => {
    const liveActivity: RunActivity = {
      runId: 'run-live',
      agentId: 'agent-1',
      threadId: 'thread-1',
      status: 'live',
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: null,
      detailsLoaded: true,
      steps: [
        {
          kind: 'tool_call',
          id: 'c1',
          toolName: 'shell',
          input: { cmd: 'pwd' },
          output: '/tmp',
          success: true,
          status: 'done',
          createdAt: '2026-01-01T00:00:01.000Z',
        },
      ],
    };
    const { container, rerender } = render(
      <ActivityDisclosure activity={liveActivity} agentName="Ada" />
    );
    expect(container.querySelector('details')?.open).toBe(true);
    expect(screen.getByText(/\/tmp/)).toBeInTheDocument();

    rerender(
      <ActivityDisclosure
        activity={makeSummaryActivity({
          runId: 'run-live',
          status: 'complete',
          detailsLoaded: false,
        })}
        agentName="Ada"
      />
    );

    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('details > div')).toBeNull();
    expect(api.getRunActivity).not.toHaveBeenCalled();
  });
});

it('loads final persisted steps instead of reusing the previous live render', async () => {
  api.getRunActivity.mockResolvedValue(makeFullRecords());
  const live = makeSummaryActivity({
    status: 'live',
    detailsLoaded: true,
    steps: [
      {
        kind: 'thinking',
        id: 't1',
        text: 'Partial thought',
        live: true,
        createdAt: '2026-01-01T00:00:01.000Z',
      },
    ],
  });
  const view = render(<ActivityDisclosure activity={live} />);
  // Explicitly close and reopen so completion honors the user's open choice.
  const summary = view.container.querySelector('summary')!;
  fireEvent.click(summary);
  await waitFor(() => expect(view.container.querySelector('details')?.open).toBe(false));
  fireEvent.click(summary);
  await waitFor(() => expect(view.container.querySelector('details')?.open).toBe(true));
  view.rerender(<ActivityDisclosure activity={makeSummaryActivity()} />);
  await waitFor(() => expect(screen.getByText('Deep reasoning text')).toBeInTheDocument());
  expect(screen.queryByText('Partial thought')).toBeNull();
});

it('keeps summary steps visible when no persisted activity exists', async () => {
  api.getRunActivity.mockResolvedValue([]);
  const view = render(<ActivityDisclosure activity={makeSummaryActivity()} />);
  fireEvent.click(view.container.querySelector('summary')!);
  await waitFor(() => expect(screen.getByText('[tool ✓]')).toBeInTheDocument());
  expect(screen.queryByText('waiting…')).toBeNull();
});
