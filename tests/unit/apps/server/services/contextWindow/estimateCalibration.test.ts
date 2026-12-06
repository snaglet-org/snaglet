import type { ContextBudget } from '@server/services/contextWindow/budget';
import {
  calibrateBudget,
  recallEstimateRatio,
  recordPromptUsage,
  resetEstimateRatios,
} from '@server/services/contextWindow/estimateCalibration';

const budget = {
  provider: 'anthropic',
  modelId: 'test-model',
  usableBudget: 1_000_000,
  tokenThreshold: 600_000,
} as ContextBudget;
const THREAD = 'thread-1';

beforeEach(() => resetEstimateRatios());

describe('recordPromptUsage', () => {
  const record = (estimated: number, reported: number | undefined) =>
    recordPromptUsage({
      threadId: THREAD,
      model: budget,
      estimatedPromptTokens: estimated,
      reportedPromptTokens: reported,
    });

  it('remembers how far the estimate ran below the provider count', () => {
    expect(record(75_000, 100_000)).toBe(0.75);
    expect(recallEstimateRatio(THREAD, budget)).toBe(0.75);
  });

  it('keeps ratios apart by thread and by model', () => {
    record(75_000, 100_000);

    expect(recallEstimateRatio('thread-2', budget)).toBeNull();
    expect(recallEstimateRatio(THREAD, { ...budget, modelId: 'other-model' })).toBeNull();
  });

  it('does not loosen the trigger when the estimate ran high', () => {
    expect(record(120_000, 100_000)).toBe(1);
  });

  it('limits the correction from one odd report', () => {
    expect(record(1_000, 1_000_000)).toBe(0.25);
  });

  it('ignores an estimate that is not a positive number', () => {
    expect(record(Number.NaN, 100_000)).toBeNull();
    expect(record(0, 100_000)).toBeNull();
  });

  it.each([undefined, 0, -5])('ignores a missing count: %s', (reported) => {
    expect(record(75_000, reported)).toBeNull();
    expect(recallEstimateRatio(THREAD, budget)).toBeNull();
  });
});

describe('calibrateBudget', () => {
  it('lowers the trigger and the usable room by the ratio', () => {
    const calibrated = calibrateBudget(budget, 0.75);

    expect(calibrated.tokenThreshold).toBe(450_000);
    expect(calibrated.usableBudget).toBe(750_000);
  });

  it.each([null, 1])('returns the budget unchanged for a ratio of %s', (ratio) => {
    expect(calibrateBudget(budget, ratio)).toBe(budget);
  });
});
