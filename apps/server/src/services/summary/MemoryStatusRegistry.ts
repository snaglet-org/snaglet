/**
 * MemoryStatusRegistry — no silent memory state, ever.
 *
 * Takes each memory-generation outcome per thread+agent and logs an INACTIVE
 * one once per thread per boot (not per turn); a transition back to active
 * clears the latch.
 */

import { logger } from '@server/config/logger';

interface MemoryStatus {
  state: 'active' | 'inactive';
  /** Set when state === 'inactive'. */
  reason?: string;
  detail?: string;
}

const inactiveLogged = new Set<string>();

function key(threadId: string, agentId?: string | null): string {
  return `${threadId}:${agentId ?? 'shared'}`;
}

export function setThreadMemoryStatus(
  threadId: string,
  agentId: string | null | undefined,
  status: MemoryStatus
): void {
  const k = key(threadId, agentId);
  if (status.state === 'inactive') {
    if (!inactiveLogged.has(k)) {
      inactiveLogged.add(k);
      logger.info(
        `[summary] memory inactive for thread ${threadId}` +
          (agentId ? ` (agent ${agentId})` : '') +
          `: ${status.reason ?? 'unknown'}${status.detail ? ` — ${status.detail}` : ''}`
      );
    }
  } else {
    inactiveLogged.delete(k);
  }
}

/** Test-only. */
export function resetMemoryStatusRegistryForTests(): void {
  inactiveLogged.clear();
}
