import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyThreadTrimTotals, type ThreadTrimStats, type WsMessage } from '@snaglet/shared/types';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

const api = vi.hoisted(() => ({
  getStats: vi.fn<(threadId: string, signal?: AbortSignal) => Promise<ThreadTrimStats>>(),
  connectionState: 'open',
  listeners: new Set<(frame: WsMessage) => void>(),
  listParticipants: vi.fn(),
  getContextUsage: vi.fn(),
}));

vi.mock('@desktop/utils/api', () => ({ threadsApi: api }));

vi.mock('@desktop/utils/api/threadTrim', () => ({ threadTrimApi: api }));
vi.mock('@desktop/ws/useWs', () => ({
  useWs: () => ({
    connectionState: api.connectionState,
    addMessageListener: (listener: (frame: WsMessage) => void) => {
      api.listeners.add(listener);
      return () => api.listeners.delete(listener);
    },
  }),
}));

import { HistorySection } from './HistorySection';

function stats(messageCount: number, kb = messageCount, threadId = 'thread-1'): ThreadTrimStats {
  const totals = emptyThreadTrimTotals();
  totals.messages = messageCount;
  totals.bytes.messages = kb * 1024;
  totals.bytes.total = kb * 1024;
  return { threadId, messageCount, totals, threadBusy: false };
}

function broadcast(type: string, threadId = 'thread-1') {
  act(() => {
    for (const listener of api.listeners)
      listener({ type, channel: threadId, payload: { threadId } });
  });
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const usage = (messageTokens: number) => ({
  budget: { tokenThreshold: 1000 },
  tokens: { messageTokens },
});

beforeEach(() => {
  api.connectionState = 'open';
  api.getStats.mockReset().mockResolvedValue(stats(15));
  api.listParticipants.mockReset().mockResolvedValue([]);
  api.getContextUsage.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('HistorySection', () => {
  it('shows the thread size and the last trim, and opens Trim', async () => {
    const user = userEvent.setup();
    const onOpenTrim = vi.fn();
    api.getStats.mockResolvedValue(stats(34, 128));
    render(
      <HistorySection
        threadId="thread-1"
        trimResult="Trimmed 8 messages."
        onOpenTrim={onOpenTrim}
      />
    );

    expect(screen.getByRole('heading', { name: /History/ })).toBeInTheDocument();
    expect(await screen.findByText('34 messages · 128 KB')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Trimmed 8 messages.');

    screen.getByRole('button', { name: 'About trimming message history' }).focus();
    await waitFor(() =>
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        /Nothing is deleted until you review and confirm the trim\. Stored: messages 128 KB/
      )
    );

    await user.click(screen.getByRole('button', { name: 'Trim…' }));
    expect(onOpenTrim).toHaveBeenCalledTimes(1);
  });

  it('reads fresh totals each time History opens and ignores changes while closed', async () => {
    const section = <HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />;
    const { rerender } = render(section);
    expect(screen.getByText('Reading current thread size…')).toBeInTheDocument();
    expect(await screen.findByText('15 messages · 15 KB')).toBeInTheDocument();

    rerender(<></>);
    expect(api.listeners.size).toBe(0);
    broadcast('socket:chat:message_created');
    expect(api.getStats).toHaveBeenCalledTimes(1);
    api.getStats.mockResolvedValue(stats(16));
    rerender(section);
    expect(await screen.findByText('16 messages · 16 KB')).toBeInTheDocument();
  });

  it('refreshes only for changes to this thread’s saved history', async () => {
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    await screen.findByText('15 messages · 15 KB');
    broadcast('socket:thread:cleared', 'thread-2');
    broadcast('socket:delta');
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(api.getStats).toHaveBeenCalledTimes(1);

    api.getStats.mockResolvedValue(stats(16));
    broadcast('socket:chat:message_created');
    await screen.findByText('16 messages · 16 KB');
    api.getStats.mockResolvedValue(stats(16, 20));
    broadcast('socket:chat:message_updated');
    await screen.findByText('16 messages · 20 KB');
    api.getStats.mockResolvedValue(stats(17));
    broadcast('thread:message');
    await screen.findByText('17 messages · 17 KB');
    api.getStats.mockResolvedValue(stats(1));
    broadcast('socket:thread:trimmed');
    await screen.findByText('1 message · 1 KB');
    api.getStats.mockResolvedValue(stats(0));
    broadcast('socket:thread:cleared');
    await screen.findByText('0 messages · 0 Bytes');
  });

  it('ignores a late response from before Clear', async () => {
    let finish: ((value: ThreadTrimStats) => void) | undefined;
    api.getStats.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    api.getStats.mockResolvedValue(stats(0));
    broadcast('socket:thread:cleared');
    await screen.findByText('0 messages · 0 Bytes');
    expect(api.getStats.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => finish?.(stats(15)));
    expect(screen.getByText('0 messages · 0 Bytes')).toBeInTheDocument();
  });

  it('keeps the last totals on screen while a refresh loads', async () => {
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    await screen.findByText('15 messages · 15 KB');
    let finish: ((value: ThreadTrimStats) => void) | undefined;
    api.getStats.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    broadcast('socket:chat:message_created');
    await waitFor(() => expect(api.getStats).toHaveBeenCalledTimes(2));
    expect(screen.getByText('15 messages · 15 KB')).toBeInTheDocument();
    await act(async () => finish?.(stats(16)));
    expect(screen.getByText('16 messages · 16 KB')).toBeInTheDocument();
  });

  it('reads once for a burst of changes', async () => {
    vi.useFakeTimers();
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    expect(api.getStats).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i++) broadcast('socket:chat:message_created');
    await advance(299);
    expect(api.getStats).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.getStats).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(api.getStats).toHaveBeenCalledTimes(2);
  });

  it('keeps reading during a steady stream of changes', async () => {
    vi.useFakeTimers();
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    await advance(0);
    api.getStats.mockResolvedValue(stats(16));
    for (let i = 0; i < 10; i++) {
      broadcast('socket:chat:message_created');
      await advance(100);
    }
    expect(api.getStats).toHaveBeenCalledTimes(4);
    expect(screen.getByText('16 messages · 16 KB')).toBeInTheDocument();
  });

  it('drops a waiting read on a thread switch and on unmount', async () => {
    vi.useFakeTimers();
    const { rerender, unmount } = render(
      <HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />
    );
    broadcast('socket:chat:message_created');
    rerender(<HistorySection threadId="thread-2" onOpenTrim={vi.fn()} />);
    expect(api.getStats.mock.calls.map(([threadId]) => threadId)).toEqual(['thread-1', 'thread-2']);
    await advance(1000);
    expect(api.getStats).toHaveBeenCalledTimes(2);

    broadcast('socket:chat:message_created', 'thread-2');
    unmount();
    await advance(1000);
    expect(api.getStats).toHaveBeenCalledTimes(2);
  });

  it('never shows one thread’s totals on another', async () => {
    const { rerender } = render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    await screen.findByText('15 messages · 15 KB');

    const finish = new Map<string, (value: ThreadTrimStats) => void>();
    api.getStats.mockImplementation(
      (threadId) => new Promise((resolve) => finish.set(threadId, resolve))
    );
    rerender(<HistorySection threadId="thread-2" onOpenTrim={vi.fn()} />);
    expect(screen.getByText('Reading current thread size…')).toBeInTheDocument();
    rerender(<HistorySection threadId="thread-3" onOpenTrim={vi.fn()} />);
    await act(async () => finish.get('thread-3')?.(stats(3, 3, 'thread-3')));
    await act(async () => finish.get('thread-2')?.(stats(2, 2, 'thread-2')));
    expect(screen.getByText('3 messages · 3 KB')).toBeInTheDocument();
  });

  it('reads the totals again after a reconnect', async () => {
    const section = () => <HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />;
    const { rerender } = render(section());
    await screen.findByText('15 messages · 15 KB');
    api.getStats.mockResolvedValue(stats(17));
    api.connectionState = 'closed';
    rerender(section());
    expect(api.getStats).toHaveBeenCalledTimes(1);
    api.connectionState = 'open';
    rerender(section());
    expect(await screen.findByText('17 messages · 17 KB')).toBeInTheDocument();
  });

  it('recovers from a failed read on the next change', async () => {
    api.getStats.mockRejectedValueOnce(new Error('totals unavailable'));
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    expect(await screen.findByText('Current size unavailable.')).toBeInTheDocument();
    broadcast('socket:chat:message_created');
    expect(await screen.findByText('15 messages · 15 KB')).toBeInTheDocument();
  });

  it('shows an unavailable size instead of stale totals when a refresh fails', async () => {
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);
    await screen.findByText('15 messages · 15 KB');
    api.getStats.mockRejectedValueOnce(new Error('totals unavailable'));
    broadcast('socket:thread:trimmed');
    expect(await screen.findByText('Current size unavailable.')).toBeInTheDocument();
    expect(screen.queryByText('15 messages · 15 KB')).toBeNull();
  });

  it('offers Trim from a notice when an agent nears its compaction threshold', async () => {
    const user = userEvent.setup();
    const onOpenTrim = vi.fn();
    api.listParticipants.mockResolvedValue([{ kind: 'agent', agentId: 'agent-1' }]);
    api.getContextUsage.mockResolvedValue(usage(800));
    render(<HistorySection threadId="thread-1" onOpenTrim={onOpenTrim} />);

    await user.click(await screen.findByRole('button', { name: 'Trim now' }));
    expect(onOpenTrim).toHaveBeenCalledTimes(1);
  });

  it('shows no notice below the threshold', async () => {
    api.listParticipants.mockResolvedValue([{ kind: 'agent', agentId: 'agent-1' }]);
    api.getContextUsage.mockResolvedValue(usage(100));
    render(<HistorySection threadId="thread-1" onOpenTrim={vi.fn()} />);

    await waitFor(() => expect(api.getContextUsage).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Trim now' })).toBeNull();
  });

  it("keeps a subagent's thread to Trim: no threshold check", async () => {
    render(<HistorySection threadId="thread-1" helperThread onOpenTrim={vi.fn()} />);
    await screen.findByText('15 messages · 15 KB');
    expect(screen.getByRole('button', { name: 'Trim…' })).toBeInTheDocument();
    expect(api.listParticipants).not.toHaveBeenCalled();
  });
});
