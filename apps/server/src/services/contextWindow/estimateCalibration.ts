/** Corrects the compaction trigger with the prompt token counts providers report. */

import type { ContextBudget } from './budget';

/** Lowest correction applied, so one odd usage report cannot collapse the budget. */
const MIN_ESTIMATE_RATIO = 0.25;
const MAX_REMEMBERED_RATIOS = 500;

/** Estimated tokens per real token, by thread and model. */
const ratios = new Map<string, number>();

type ModelRef = Pick<ContextBudget, 'provider' | 'modelId'>;

const keyOf = (threadId: string, model: ModelRef): string =>
  `${threadId}|${model.provider}/${model.modelId}`;

/**
 * Returns `budget` with its trigger lowered by `ratio`, the estimated tokens per real token.
 * The trigger then fires when the provider's count, not the estimate, reaches it.
 */
export function calibrateBudget(budget: ContextBudget, ratio: number | null): ContextBudget {
  if (ratio === null || ratio >= 1) return budget;
  return {
    ...budget,
    tokenThreshold: Math.max(1, Math.floor(budget.tokenThreshold * ratio)),
    usableBudget: Math.max(1, Math.floor(budget.usableBudget * ratio)),
  };
}

/** Returns the ratio remembered for this thread and model, or null before its first reply. */
export function recallEstimateRatio(threadId: string, model: ModelRef): number | null {
  return ratios.get(keyOf(threadId, model)) ?? null;
}

/**
 * Remembers how far the estimate of a sent prompt ran below the provider's count.
 * Returns the ratio, or null when the provider reported no count.
 */
export function recordPromptUsage(args: {
  threadId: string;
  model: ModelRef;
  estimatedPromptTokens: number;
  reportedPromptTokens: number | undefined;
}): number | null {
  const { estimatedPromptTokens, reportedPromptTokens } = args;
  if (!reportedPromptTokens || reportedPromptTokens <= 0 || !(estimatedPromptTokens > 0))
    return null;
  const ratio = Math.min(
    1,
    Math.max(MIN_ESTIMATE_RATIO, estimatedPromptTokens / reportedPromptTokens)
  );
  const key = keyOf(args.threadId, args.model);
  ratios.delete(key);
  ratios.set(key, ratio);
  if (ratios.size > MAX_REMEMBERED_RATIOS) ratios.delete(ratios.keys().next().value!);
  return ratio;
}

/** Forgets every remembered ratio. */
export function resetEstimateRatios(): void {
  ratios.clear();
}
