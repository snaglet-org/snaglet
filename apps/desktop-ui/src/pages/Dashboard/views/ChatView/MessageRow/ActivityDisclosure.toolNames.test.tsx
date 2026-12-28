/**
 * Chat tool-call rows show the tool name as logged. A merged tool's op reads
 * beside the id (`shell(op:run)`).
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', '/api');
  vi.stubEnv('VITE_APP_NAME', 'Snaglet');
});

import { ActivityDisclosure } from './ActivityDisclosure';
import type { RunActivity } from '../hooks/types';

function toolStep(id: string, toolName: string, input: Record<string, unknown> = {}) {
  return {
    kind: 'tool_call' as const,
    id,
    toolName,
    input,
    output: 'ok',
    success: true,
    durationMs: 3,
    status: 'done' as const,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

type ToolStep = ReturnType<typeof toolStep>;

async function renderRun(
  ...steps: Array<ToolStep | (Omit<ToolStep, 'status'> & { status: 'running' })>
) {
  const activity: RunActivity = {
    runId: 'run-1',
    agentId: 'test-agent-a',
    threadId: 'thread-1',
    steps,
    status: 'complete',
    startedAt: '2026-01-01T00:00:00Z',
    finishedAt: '2026-01-01T00:00:05Z',
  };
  const view = render(<ActivityDisclosure activity={activity} agentName="Test Agent" />);
  const summary = view.container.querySelector('summary');
  if (summary) fireEvent.click(summary);
  await waitFor(() => {
    expect(view.container.querySelector('details > div')).not.toBeNull();
  });
  return view;
}

describe('ActivityDisclosure — tool names', () => {
  it('shows each name as logged', async () => {
    await renderRun(
      toolStep('s1', 'shell'),
      toolStep('s2', 'mcp__notion__search'),
      toolStep('s3', 'sandbox_run'),
      toolStep('s4', 'exec_command')
    );

    expect(screen.getByText('shell')).toBeInTheDocument();
    expect(screen.getByText('mcp__notion__search')).toBeInTheDocument();
    expect(screen.getByText('sandbox_run')).toBeInTheDocument();
    expect(screen.getByText('exec_command')).toBeInTheDocument();
    expect(screen.queryByText(/^was /)).toBeNull();
  });
});

describe('ActivityDisclosure — tool ops', () => {
  /** The name cell of the row whose tool id reads `id`. */
  const nameCell = (id: string) => screen.getByText(id).closest('span') as HTMLElement;

  it('shows the op a call ran next to its tool id', async () => {
    await renderRun(toolStep('s1', 'shell', { op: 'run', command: 'ls' }));

    expect(nameCell('shell')).toHaveTextContent(/^shell\(op:run\)$/);
    expect(nameCell('shell')).toHaveAttribute('title', 'shell(op:run)');
  });

  it('leaves a call without an op as the bare id', async () => {
    await renderRun(
      toolStep('s1', 'web_fetch', { url: 'https://example.com' }),
      toolStep('s2', 'doc', { op: '  ' }),
      toolStep('s3', 'memory', { op: 3 })
    );

    expect(nameCell('web_fetch')).toHaveTextContent(/^web_fetch$/);
    expect(nameCell('doc')).toHaveTextContent(/^doc$/);
    expect(nameCell('memory')).toHaveTextContent(/^memory$/);
    expect(screen.queryByText(/\(op:/)).toBeNull();
  });

  it('shows the op on a running call, in a bundle and behind the action gateway', async () => {
    await renderRun(
      { ...toolStep('s1', 'file', { op: 'read', path: 'a.txt' }), status: 'running' },
      toolStep('s2', 'action__node', { op: 'move' })
    );

    expect(nameCell('file')).toHaveTextContent(/^file\(op:read\)$/);
    expect(nameCell('action__node')).toHaveTextContent(/^action__node\(op:move\)$/);
  });
});
