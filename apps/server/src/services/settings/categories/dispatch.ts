import { z } from 'zod';
import { defineCategory } from '../defineSetting';

const PositiveInt = z.number().int().positive();

export const dispatchSettings = defineCategory('dispatch', {
  softThreshold: {
    key: 'soft_threshold',
    schema: PositiveInt,
    default: 5,
    description:
      'Per-agent dispatch soft threshold. Over this, the system prompt nudges the agent toward [PASS] for the rest of the turn.',
  },
  stagnationSimilarity: {
    key: 'stagnation_similarity',
    schema: z.number().min(0.5).max(1),
    default: 0.93,
    description:
      'Embedding-cosine similarity threshold for repetition (stagnation) detection. ' +
      'A reply this similar to one of the agent’s own recent replies counts as a strike; ' +
      'two consecutive strikes auto-pass the agent. See chatPhases/detectStagnation.ts.',
  },
});
