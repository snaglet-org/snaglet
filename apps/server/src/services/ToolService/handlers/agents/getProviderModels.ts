/** List the active chat models configured for one provider, including custom entries. */
import { Models } from '@snaglet/db/tables/models';
import { asNonEmptyString } from '@snaglet/shared/utils';
import type { ToolHandler } from '@server/services/ToolService/types';

interface GetProviderModelsInput {
  provider_id?: unknown;
  model_kind?: unknown;
}

const handler: ToolHandler = async (input) => {
  const args = (input ?? {}) as GetProviderModelsInput;

  const providerId = asNonEmptyString(args.provider_id);
  if (!providerId) {
    return { output: 'get_provider_models: `provider_id` is required (non-empty string).' };
  }

  // A caller may still send `model_kind: "chat"`; that is harmless.
  if (args.model_kind != null && args.model_kind !== 'chat') {
    return {
      output:
        'get_provider_models: only chat models can be listed. Snaglet embeds with its built-in local ' +
        'model, so `model_kind: "embedding"` is not supported.',
    };
  }

  const rows = await Models.listActiveByProviderId(providerId);
  const models = rows.filter((m) => m.type === 'llm' || m.type === 'chat');
  const lines = models.map((m) => {
    const caps: string[] = [];
    if (m.supportsTools) caps.push('tools');
    if (m.supportsVision) caps.push('vision');
    if (m.supportsReasoning) caps.push('reasoning');
    const capStr = caps.length ? ` [${caps.join(', ')}]` : '';
    return `- ${m.modelId} — ${m.displayName}${capStr}`;
  });

  return {
    output: lines.length
      ? `${lines.length} configured chat model(s) for "${providerId}":\n${lines.join('\n')}`
      : `No active chat models configured for provider "${providerId}".`,
    rawContent: { providerId, models },
  };
};

export default handler;
