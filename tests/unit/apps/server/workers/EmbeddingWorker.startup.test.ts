import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ResolvedWorkerPolicy } from '@snaglet/shared/types';

jest.mock('@server/services/workers/workerPolicy', () => ({
  resolveWorkerPolicy: jest.fn(),
  onWorkerPolicyChange: jest.fn(() => jest.fn()),
}));
jest.mock('@server/workers/runEmbeddingWorkerLanes', () => ({
  runEmbeddingWorkerLanes: jest.fn(async () => undefined),
}));
jest.mock('@server/services/embedding/EmbeddingOrchestrator', () => ({ embedNode: jest.fn() }));

import { onWorkerPolicyChange, resolveWorkerPolicy } from '@server/services/workers/workerPolicy';
import { runEmbeddingWorkerLanes } from '@server/workers/runEmbeddingWorkerLanes';
import { startEmbeddingWorker, stopEmbeddingWorker } from '@server/workers/EmbeddingWorker';

const policy: ResolvedWorkerPolicy = {
  mode: 'balanced',
  hooksEnabled: true,
  embeddingsEnabled: true,
  batchSize: 20,
  sweepIntervalSeconds: 60,
  envEnabled: true,
  effectiveMode: 'balanced',
  tickIntervalMs: 30_000,
  effectiveSweepIntervalMs: 60_000,
  effectiveBatchSize: 20,
  active: true,
  stopped: false,
};

describe('embedding worker startup', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.mocked(resolveWorkerPolicy).mockResolvedValue(policy);
  });

  afterEach(async () => {
    await stopEmbeddingWorker();
    jest.useRealTimers();
  });

  it('defers automatic inference until the first scheduled tick', async () => {
    startEmbeddingWorker();
    await jest.advanceTimersByTimeAsync(29_999);
    expect(runEmbeddingWorkerLanes).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(runEmbeddingWorkerLanes).toHaveBeenCalledTimes(1);
  });

  it('starts work immediately when the user changes the policy', async () => {
    startEmbeddingWorker();
    await jest.advanceTimersByTimeAsync(0);
    const onChange = jest.mocked(onWorkerPolicyChange).mock.calls[0]?.[0];
    expect(onChange).toBeDefined();
    onChange?.();
    await jest.advanceTimersByTimeAsync(0);
    expect(runEmbeddingWorkerLanes).toHaveBeenCalledTimes(1);
  });

  it('does not arm a late policy response after shutdown', async () => {
    let resolvePolicy: (value: ResolvedWorkerPolicy) => void = () => {};
    jest.mocked(resolveWorkerPolicy).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePolicy = resolve;
        })
    );
    startEmbeddingWorker();
    await stopEmbeddingWorker();
    resolvePolicy(policy);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(runEmbeddingWorkerLanes).not.toHaveBeenCalled();
  });
});
