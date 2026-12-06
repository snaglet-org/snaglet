import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { isMemoryLow } from '@server/services/fileIndexing/backfillMemory';

const mockSysctl = jest.fn<(...args: unknown[]) => Promise<{ stdout: string }>>();

// execFile has a custom promisified form which resolves to { stdout, stderr }.
jest.mock('node:child_process', () => ({
  execFile: Object.assign(jest.fn(), {
    [Symbol.for('nodejs.util.promisify.custom')]: (...args: unknown[]) => mockSysctl(...args),
  }),
}));

const originalPlatform = process.platform;
function setPlatform(value: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value });
}

const threshold = 512 * 1024 * 1024;
const signal = new AbortController().signal;

afterEach(() => {
  setPlatform(originalPlatform);
  jest.restoreAllMocks();
  mockSysctl.mockReset();
});

describe('backfill memory detection', () => {
  it.each([
    ['1\n', 0, false],
    ['2\n', threshold, true],
    ['4\n', threshold, true],
  ] as const)('prefers macOS pressure %s over available bytes', async (stdout, bytes, low) => {
    setPlatform('darwin');
    const available = jest.spyOn(process, 'availableMemory').mockReturnValue(bytes);
    mockSysctl.mockResolvedValue({ stdout });

    await expect(isMemoryLow(signal)).resolves.toBe(low);
    expect(mockSysctl).toHaveBeenCalledWith(
      '/usr/sbin/sysctl',
      ['-n', 'kern.memorystatus_vm_pressure_level'],
      expect.objectContaining({ signal })
    );
    expect(available).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown level', '8', threshold - 1, true],
    ['malformed output', 'unavailable', threshold, false],
    ['sysctl failure', null, threshold - 1, true],
  ] as const)('uses available bytes on macOS: %s', async (_label, stdout, bytes, low) => {
    setPlatform('darwin');
    const available = jest.spyOn(process, 'availableMemory').mockReturnValue(bytes);
    if (stdout === null) mockSysctl.mockRejectedValue(new Error('sysctl failed'));
    else mockSysctl.mockResolvedValue({ stdout });

    await expect(isMemoryLow(signal)).resolves.toBe(low);
    expect(mockSysctl).toHaveBeenCalledTimes(1);
    expect(available).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['linux', threshold - 1, true],
    ['linux', threshold, false],
    ['win32', threshold + 1, false],
  ] as const)('on %s with %i bytes, skips sysctl', async (platform, bytes, low) => {
    setPlatform(platform);
    jest.spyOn(process, 'availableMemory').mockReturnValue(bytes);

    await expect(isMemoryLow(signal)).resolves.toBe(low);
    expect(mockSysctl).not.toHaveBeenCalled();
  });
});
