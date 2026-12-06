import { describe, expect, it } from '@jest/globals';
import { isEmbeddableMessage } from '@server/services/embedding/messageEligibility';

describe('message eligibility', () => {
  const ordinary = {
    role: 'user' as const,
    messageType: 'message' as const,
    injectedDuringRun: false,
    metadata: null,
  };
  it('preserves ordinary conversation and questions, including text mentioning injections', () => {
    expect(isEmbeddableMessage(ordinary)).toBe(true);
    expect(isEmbeddableMessage({ ...ordinary, messageType: 'question' })).toBe(true);
  });
  it('rejects persisted injection metadata and thread events', () => {
    expect(isEmbeddableMessage({ ...ordinary, injectedDuringRun: true })).toBe(false);
    expect(isEmbeddableMessage({ ...ordinary, metadata: { injected_during_run: true } })).toBe(
      false
    );
    expect(isEmbeddableMessage({ ...ordinary, messageType: 'thread_event' })).toBe(false);
  });
  it.each(['timeout', 'model_failure', 'rate_limit', 'runtime', 'aborted'])(
    'keeps injected run errors: %s',
    (kind) => {
      expect(
        isEmbeddableMessage({
          ...ordinary,
          injectedDuringRun: true,
          metadata: { injected_during_run: true, run_error: { kind } },
        })
      ).toBe(true);
    }
  );
  it('keeps only the explicit abort event exception', () => {
    expect(
      isEmbeddableMessage({
        ...ordinary,
        messageType: 'thread_event',
        injectedDuringRun: true,
        metadata: { event_kind: 'agent_run_aborted' },
      })
    ).toBe(true);
    expect(
      isEmbeddableMessage({
        ...ordinary,
        messageType: 'thread_event',
        metadata: { event_kind: 'agent_run_ended' },
      })
    ).toBe(false);
  });
});
