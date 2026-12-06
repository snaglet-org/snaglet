import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { buildCommandEnv } from '@server/services/ToolService/lib/buildSafeEnv';

const sysctl = promisify(execFile);
const MIN_AVAILABLE_BYTES = 512 * 1024 * 1024;
const RETRY_MS = 1_000;

/** On macOS, cache can leave few free pages even when the kernel reports normal pressure. */
export async function isMemoryLow(signal: AbortSignal): Promise<boolean> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await sysctl(
        '/usr/sbin/sysctl',
        ['-n', 'kern.memorystatus_vm_pressure_level'],
        {
          signal,
          timeout: 1_000,
          env: buildCommandEnv(),
        }
      );
      const pressure = Number(stdout.trim());
      if (pressure === 1) return false;
      if (pressure === 2 || pressure === 4) return true;
    } catch {
      signal.throwIfAborted();
      // If the kernel signal isn't available, use Node's available-memory estimate instead.
    }
  }
  return process.availableMemory() < MIN_AVAILABLE_BYTES;
}

export async function waitForBackfillMemory(
  signal: AbortSignal,
  readLowMemory = isMemoryLow
): Promise<void> {
  signal.throwIfAborted();
  while (await readLowMemory(signal)) {
    await sleep(RETRY_MS, undefined, { signal });
  }
  signal.throwIfAborted();
}
