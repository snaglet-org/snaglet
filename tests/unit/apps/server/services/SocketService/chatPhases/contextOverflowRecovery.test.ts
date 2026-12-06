import type { ContextBudget } from '@server/services/contextWindow/budget';
import {
  ContextOverflowError,
  OVERFLOW_SHRINK_FRACTION,
  tightenBudgetAfterOverflow,
} from '@server/services/SocketService/handlers/chatPhases/contextOverflowRecovery';
import { classifyRunError } from '@server/services/SocketService/persistRunErrorMessage';

const budget = {
  provider: 'anthropic',
  modelId: 'test-model',
  usableBudget: 1_000_000,
  tokenThreshold: 600_000,
  minMessagesBeforeCompression: 6,
} as ContextBudget;

describe('tightenBudgetAfterOverflow', () => {
  it('lowers the trigger to a share of the rejected estimate and scales the usable room', () => {
    const tightened = tightenBudgetAfterOverflow(budget, 500_000);

    expect(tightened.tokenThreshold).toBe(500_000 * OVERFLOW_SHRINK_FRACTION);
    expect(tightened.usableBudget).toBe(Math.floor(1_000_000 * (250_000 / 600_000)));
    expect(tightened.minMessagesBeforeCompression).toBe(2);
    expect(budget.tokenThreshold).toBe(600_000);
  });

  it('never raises the trigger', () => {
    expect(tightenBudgetAfterOverflow(budget, 5_000_000).tokenThreshold).toBe(600_000);
  });

  it('keeps a positive trigger for an empty estimate', () => {
    expect(tightenBudgetAfterOverflow(budget, 0).tokenThreshold).toBe(1);
  });
});

describe('ContextOverflowError', () => {
  const cause = new Error('prompt is too long: 200429 tokens > 200000 maximum');

  it('says what to do and quotes the provider', () => {
    const error = new ContextOverflowError(cause);

    expect(error.message).toContain("too large for the model's context window");
    expect(error.message).toContain('start a new thread');
    expect(error.message).toContain('The provider said: prompt is too long: 200429 tokens');
    expect(error.cause).toBe(cause);
  });

  it('fits the chat error bubble, which shows at most 400 characters', () => {
    const error = new ContextOverflowError(new Error('x'.repeat(5_000)));

    expect(error.message.length).toBeLessThanOrEqual(400);
  });

  it('is labeled a model failure even when the provider text contains 429', () => {
    expect(classifyRunError(new ContextOverflowError(cause))).toBe('model_failure');
  });
});
