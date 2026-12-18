/**
 * model(op: edit) — update per-model settings on an existing chat model.
 *
 * Changes only the fields passed (display_name, context_window_tokens,
 * max_output_tokens, and individual keys under metadata) and preserves
 * the rest. Fails clearly if the model does not exist.
 */
import { Models } from '@snaglet/db/tables/models';
import type { ModelMetadata } from '@snaglet/shared/types';
import { asTrimmedString } from '@snaglet/shared/utils';
import { emitModelsChanged } from '@server/realtime/surfaces/models';
import { parseModelMetadata, posInt } from '@server/services/ToolService/handlers/agents/addModel';
import type { ToolHandler } from '@server/services/ToolService/types';

const fail = (output: string) => ({ output, rawContent: { error: output } });

function mergeMetadata(
  existing: ModelMetadata | null | undefined,
  patch: ModelMetadata
): ModelMetadata {
  const base: ModelMetadata = existing ? { ...existing } : {};
  if (patch.safetyMarginPct !== undefined) {
    base.safetyMarginPct = patch.safetyMarginPct;
  }
  if (patch.cacheTtl !== undefined) {
    base.cacheTtl = patch.cacheTtl;
  }
  if (patch.contextCompression !== undefined) {
    base.contextCompression = {
      ...base.contextCompression,
      ...patch.contextCompression,
    };
  }
  return base;
}

const handler: ToolHandler = async (input) => {
  const providerId = asTrimmedString(input.provider_id);
  const modelId = asTrimmedString(input.model_id);
  if (!providerId || !modelId) {
    return fail('`provider_id` and `model_id` are required.');
  }

  const ctx = posInt(input.context_window_tokens, 'context_window_tokens');
  const maxOut = posInt(input.max_output_tokens, 'max_output_tokens');
  for (const v of [ctx, maxOut]) {
    if (typeof v === 'string') return fail(v);
  }
  const metadataPatch = parseModelMetadata(input.metadata);
  if (typeof metadataPatch === 'string') return fail(metadataPatch);

  const existing = await Models.findByProviderAndModelId(providerId, modelId);
  if (!existing || !existing.isActive) {
    return fail(
      `Model "${modelId}" was not found on provider "${providerId}". Use model op:"list" to inspect models or model op:"add" to add it.`
    );
  }

  const mergedMetadata = mergeMetadata(existing.metadata, metadataPatch);
  const row = await Models.createModel(
    providerId,
    modelId,
    asTrimmedString(input.display_name) ?? existing.displayName,
    mergedMetadata,
    (ctx as number | undefined) ?? existing.contextWindowTokens ?? undefined,
    (maxOut as number | undefined) ?? existing.maxOutputTokens ?? undefined
  );
  emitModelsChanged(providerId);

  const details = [
    `type ${row.type}`,
    row.contextWindowTokens ? `context ${row.contextWindowTokens}` : null,
    row.maxOutputTokens ? `max output ${row.maxOutputTokens}` : null,
  ].filter(Boolean);
  return {
    output: `Updated model "${row.displayName}" (${row.modelId}) on ${providerId} — ${details.join(', ')}. Row id: ${row.id}.`,
    rawContent: {
      action: 'updated',
      model: {
        id: row.id,
        providerId: row.providerId,
        modelId: row.modelId,
        displayName: row.displayName,
        type: row.type,
        contextWindowTokens: row.contextWindowTokens,
        maxOutputTokens: row.maxOutputTokens,
        isActive: row.isActive,
        metadata: row.metadata,
      },
    },
  };
};

export default handler;
