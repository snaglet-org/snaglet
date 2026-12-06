import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ClarificationRequestPayload,
  ToolConfirmationRequestPayload,
} from '@snaglet/shared/types';
import { setShowAgentPopups } from '@desktop/utils/displayPrefs';
import { applyFrameToFeed, dropFromFeed } from './askFeedStore';
import { registerViewedThread } from './viewedThreads';
import { AgentPopups } from './AgentPopups';

const wsMocks = vi.hoisted(() => ({
  send: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  addMessageListener: vi.fn(() => () => {}),
}));

const cursorClarifications = vi.hoisted(() => ({
  items: [] as Array<{ request: ClarificationRequestPayload }>,
}));

vi.mock('@desktop/ws/useWs', () => ({
  useWs: () => ({
    connectionState: 'open',
    serverRestarting: false,
    send: wsMocks.send,
    subscribe: wsMocks.subscribe,
    unsubscribe: wsMocks.unsubscribe,
    addMessageListener: wsMocks.addMessageListener,
  }),
}));

vi.mock('@desktop/components/agentCursor/useAgentSpecs', () => ({
  useAgentSpecs: () => ({ specFor: () => ({ petal: 'a', color: '#000' }) }),
}));

vi.mock('@desktop/components/agentCursor/FlowerAvatar', () => ({
  FlowerAvatar: () => <span data-testid="flower-avatar" />,
}));

vi.mock('@desktop/components/AgentCursorOverlay/clarificationStore', () => ({
  usePendingClarifications: () => cursorClarifications.items,
}));

vi.mock('@desktop/utils/api', () => ({
  agentsApi: {
    list: vi.fn().mockResolvedValue([{ id: 'agent-1111111111111-aaaaaaaaa', name: 'Test Agent' }]),
  },
  getApiUrl: (path: string) => `/api${path}`,
}));

function makeConfirmation(
  over: Partial<ToolConfirmationRequestPayload> = {}
): ToolConfirmationRequestPayload {
  return {
    threadId: 'thread-1111111111111-aaaaaaaaa',
    callId: 'call-1111111111111-aaaaaaaaa',
    agentId: 'agent-1111111111111-aaaaaaaaa',
    toolName: 'run_shell',
    mode: 'confirm',
    inputSummary: 'ls -la',
    ...over,
  } as ToolConfirmationRequestPayload;
}

describe('AgentPopups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setShowAgentPopups(true);
    cursorClarifications.items = [];
    dropFromFeed('call-1111111111111-aaaaaaaaa');
    dropFromFeed('call-2222222222222-bbbbbbbbb');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    dropFromFeed('call-1111111111111-aaaaaaaaa');
    dropFromFeed('call-2222222222222-bbbbbbbbb');
  });

  it('keeps only one native ask status request in flight', async () => {
    vi.useFakeTimers();
    let resolveStatus: (response: {
      ok: boolean;
      json: () => Promise<{ active: boolean }>;
    }) => void = () => {};
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStatus = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    applyFrameToFeed({ type: 'socket:tool:confirmation_request', payload: makeConfirmation() });
    render(<AgentPopups />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    await act(async () => {
      resolveStatus({ ok: true, json: async () => ({ active: false }) });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not poll /computer/ask-overlay-status while idle', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ active: false }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AgentPopups />);
    await act(async () => {});

    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('polls /computer/ask-overlay-status only while asks are pending and stops when answered', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ active: false }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AgentPopups />);
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();

    // An unviewed confirmation arrives over WS.
    await act(async () => {
      applyFrameToFeed({
        type: 'socket:tool:confirmation_request',
        payload: makeConfirmation(),
      });
    });
    await act(async () => {});

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/computer/ask-overlay-status');
    expect(screen.getByTestId('agent-popup-confirmation')).toBeInTheDocument();

    // Polls every 4s while the ask remains pending.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Answering drops the ask from the feed and stops the 4s timer.
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.queryByTestId('agent-popup-confirmation')).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not flash or render popups when the native ask window is active', async () => {
    let resolveStatus: (res: {
      ok: boolean;
      json: () => Promise<{ active: boolean }>;
    }) => void = () => {};
    const fetchMock = vi.fn(
      () =>
        new Promise<{ ok: boolean; json: () => Promise<{ active: boolean }> }>((resolve) => {
          resolveStatus = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AgentPopups />);
    act(() => {
      applyFrameToFeed({
        type: 'socket:tool:confirmation_request',
        payload: makeConfirmation(),
      });
    });

    // While initial check is in flight, popup stays hidden (no flash).
    expect(screen.queryByTestId('agent-popup-confirmation')).not.toBeInTheDocument();

    await act(async () => {
      resolveStatus({ ok: true, json: async () => ({ active: true }) });
    });
    expect(screen.queryByTestId('agent-popup-confirmation')).not.toBeInTheDocument();
  });

  it('ignores asks for viewed threads and does not poll for them', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ active: false }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const release = registerViewedThread('thread-1111111111111-aaaaaaaaa');
    try {
      render(<AgentPopups />);
      act(() => {
        applyFrameToFeed({
          type: 'socket:tool:confirmation_request',
          payload: makeConfirmation(),
        });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId('agent-popup-confirmation')).not.toBeInTheDocument();
    } finally {
      release();
    }
  });

  it('never polls /computer/ask-overlay-status in standalone mode', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<AgentPopups standalone />);
    act(() => {
      applyFrameToFeed({
        type: 'socket:tool:confirmation_request',
        payload: makeConfirmation(),
      });
    });

    await waitFor(() => expect(screen.getByTestId('agent-popup-confirmation')).toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
