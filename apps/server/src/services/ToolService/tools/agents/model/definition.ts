import type { BuiltinToolDefinition } from '@server/services/ToolService/types';

/**
 * model(op): list and add for the model entity. list takes `operation`
 * (providers | models).
 */
const definition: BuiltinToolDefinition = {
  id: 'model',
  name: 'Model',
  type: 'builtin',
  tier: 'standard',
  destructiveOps: [],
  description:
    'LLM providers and models. op list: operation:"providers" (default) lists configured ' +
    'providers; operation:"models" with provider_id lists that provider\'s active configured chat models, including custom models. ' +
    'op add: add a custom chat model (and its metadata) to an LLM provider, or update one already there — ' +
    'needs provider_id + model_id; blank fields keep their values; a removed model is restored. ' +
    "op edit: update an existing model's display_name, context_window_tokens, max_output_tokens, or " +
    'individual metadata keys without replacing unrelated metadata; fails if the model does not exist.',
  keywords: [
    'model',
    'models',
    'provider',
    'providers',
    'llm',
    'catalog',
    'custom model',
    'add model',
  ],
  parameters_schema: {
    type: 'object',
    required: ['op'],
    additionalProperties: false,
    properties: {
      op: { type: 'string', enum: ['list', 'add', 'edit'] },
      operation: {
        type: 'string',
        enum: ['providers', 'models'],
        default: 'providers',
        description: "list: providers, or one provider's models.",
      },
      provider_id: {
        type: 'string',
        description:
          'list (models view)/add (required): provider id (e.g. "anthropic", "openai", "ollama").',
      },
      model_id: {
        type: 'string',
        description: 'add (required): the model id the provider API expects (e.g. "gpt-4.1-mini").',
      },
      display_name: {
        type: 'string',
        description: 'add: label shown in Snaglet. Defaults to model_id.',
      },
      context_window_tokens: { type: 'integer', minimum: 1 },
      max_output_tokens: { type: 'integer', minimum: 1 },
      metadata: {
        type: 'object',
        description: 'add: optional per-model tuning. Unlisted keys are rejected.',
        properties: {
          safetyMarginPct: {
            type: 'number',
            minimum: 0,
            maximum: 90,
            description: 'Percent shaved off the context window before budgeting.',
          },
          cacheTtl: { type: 'string', enum: ['5m', '1h'], description: 'Prompt-cache TTL.' },
          contextCompression: {
            type: 'object',
            properties: {
              tokenBudgetRatio: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
              tailMessages: { type: 'integer', minimum: 0 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
  },
};

export default definition;
