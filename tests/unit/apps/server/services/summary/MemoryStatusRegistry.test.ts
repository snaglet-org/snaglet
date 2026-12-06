/**
 * MemoryStatusRegistry: an inactive state logs once per thread+agent per boot,
 * and an active transition clears the log latch.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const info = jest.fn();

jest.mock('@server/config/logger', () => ({
  logger: {
    info: (...args: unknown[]) => info(...args),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  resetMemoryStatusRegistryForTests,
  setThreadMemoryStatus,
} from '@server/services/summary/MemoryStatusRegistry';

beforeEach(() => {
  jest.clearAllMocks();
  resetMemoryStatusRegistryForTests();
});

describe('thread statuses', () => {
  it('logs inactive once per thread+agent per boot; active clears the latch', () => {
    setThreadMemoryStatus('t1', 'a1', { state: 'inactive', reason: 'no-credentials' });
    setThreadMemoryStatus('t1', 'a1', { state: 'inactive', reason: 'no-credentials' });
    expect(info).toHaveBeenCalledTimes(1);

    setThreadMemoryStatus('t1', 'a1', { state: 'active' });
    setThreadMemoryStatus('t1', 'a1', { state: 'inactive', reason: 'quality-floor' });
    expect(info).toHaveBeenCalledTimes(2); // re-logged after recovery
  });

  it('writes the thread, agent, reason and detail into the line', () => {
    setThreadMemoryStatus('t1', 'a1', {
      state: 'inactive',
      reason: 'generation-failed',
      detail: 'timeout',
    });
    setThreadMemoryStatus('t2', null, { state: 'inactive' });

    expect(info.mock.calls).toEqual([
      ['[summary] memory inactive for thread t1 (agent a1): generation-failed — timeout'],
      ['[summary] memory inactive for thread t2: unknown'],
    ]);
  });

  it('keeps a latch per thread and per agent, the agent-less slot apart', () => {
    setThreadMemoryStatus('t1', 'a1', { state: 'inactive', reason: 'quality-floor' });
    setThreadMemoryStatus('t1', 'a2', { state: 'inactive', reason: 'quality-floor' });
    setThreadMemoryStatus('t1', null, { state: 'inactive', reason: 'quality-floor' });
    setThreadMemoryStatus('t2', 'a1', { state: 'inactive', reason: 'quality-floor' });
    expect(info).toHaveBeenCalledTimes(4);

    setThreadMemoryStatus('t1', 'a2', { state: 'active' });
    setThreadMemoryStatus('t1', 'a1', { state: 'inactive', reason: 'quality-floor' });
    expect(info).toHaveBeenCalledTimes(4);
  });
});
