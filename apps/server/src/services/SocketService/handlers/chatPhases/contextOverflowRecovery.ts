/** Recovery for a provider rejecting a prompt that exceeds the model's context window. */

import { getErrorMessage } from '@snaglet/shared/utils';
import { LogsService } from '@server/services/LogsService';
import { estimateSessionTokens } from '@server/services/TokenEstimator';
import type { ContextBudget } from '@server/services/contextWindow/budget';
import type { ProviderMessage } from '@server/services/ProviderChatService/types';

/** Share of the rejected prompt's estimate that the retried prompt may use. */
export const OVERFLOW_SHRINK_FRACTION = 0.5;

const PROVIDER_TEXT_MAX_CHARS = 160;

/** Returns `budget` with its compaction trigger lowered to a share of the rejected prompt. */
export function tightenBudgetAfterOverflow(
  budget: ContextBudget,
  estimatedPromptTokens: number
): ContextBudget {
  const tokenThreshold = Math.max(
    1,
    Math.min(Math.floor(estimatedPromptTokens * OVERFLOW_SHRINK_FRACTION), budget.tokenThreshold)
  );
  const scale = tokenThreshold / Math.max(1, budget.tokenThreshold);
  return {
    ...budget,
    tokenThreshold,
    usableBudget: Math.max(tokenThreshold, Math.floor(budget.usableBudget * scale)),
    // Let a thread of a few very large messages compact too.
    minMessagesBeforeCompression: 2,
  };
}

/** Thrown when compacting cannot make the prompt fit. The message is shown in the thread. */
export class ContextOverflowError extends Error {
  override readonly name = 'ContextOverflowError';

  constructor(cause: unknown) {
    const providerText = getErrorMessage(cause).slice(0, PROVIDER_TEXT_MAX_CHARS);
    super(
      `This thread is too large for the model's context window, and compacting its history did ` +
        `not make it fit. Send a shorter message, start a new thread, or switch to a model ` +
        `with a larger context window. The provider said: ${providerText}`,
      { cause }
    );
  }
}

/**
 * Rebuilds the prompt against a tighter budget and returns the messages to send again.
 * Throws ContextOverflowError when the recovery was already used, or when the rebuild did not
 * shrink the prompt.
 */
export async function recoverFromContextOverflow(args: {
  cause: unknown;
  alreadyUsed: boolean;
  budget: ContextBudget;
  systemPrompt: string | undefined;
  rejectedMessages: ProviderMessage[];
  rebuild: (budget: ContextBudget) => Promise<ProviderMessage[]>;
  abortSignal: AbortSignal;
  log: Record<string, unknown>;
}): Promise<ProviderMessage[]> {
  const { budget } = args;
  if (args.alreadyUsed) throw new ContextOverflowError(args.cause);

  const estimate = (messages: ProviderMessage[]): number =>
    estimateSessionTokens(messages, args.systemPrompt, budget.provider, budget.modelId);
  const estimatedBefore = estimate(args.rejectedMessages);
  const tightened = tightenBudgetAfterOverflow(budget, estimatedBefore);
  const messages = await args.rebuild(tightened);
  const estimatedAfter = estimate(messages);
  LogsService.warn('context overflow: compacted the history to retry once', {
    ...args.log,
    estimatedBefore,
    estimatedAfter,
    normalTrigger: budget.tokenThreshold,
    forcedTrigger: tightened.tokenThreshold,
    error: getErrorMessage(args.cause),
  });

  if (args.abortSignal.aborted) {
    throw new DOMException('run aborted during overflow recovery', 'AbortError');
  }
  if (estimatedAfter >= estimatedBefore) throw new ContextOverflowError(args.cause);
  return messages;
}
