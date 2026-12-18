import type { ToolHandler } from '@server/services/ToolService/types';
import addModel from '@server/services/ToolService/handlers/agents/addModel';
import editModel from '@server/services/ToolService/handlers/agents/editModel';
import listModels from '@server/services/ToolService/handlers/agents/listModels';
import { refuseForeignFields } from '@server/services/ToolService/lib/refuseForeignFields';

type Input = Record<string, unknown>;

/** model(op): list, add, and edit. */
const OP_FIELDS: Record<string, readonly string[]> = {
  list: ['operation'],
  add: ['model_id', 'display_name', 'context_window_tokens', 'max_output_tokens', 'metadata'],
  edit: ['model_id', 'display_name', 'context_window_tokens', 'max_output_tokens', 'metadata'],
};
const SHARED_FIELDS = ['op', 'provider_id'];

const strip = ({ op: _op, ...rest }: Input): Input => rest;

const OPS: Record<string, ToolHandler> = {
  list: (input, settings, context) => listModels(strip(input), settings, context),
  add: (input, settings, context) => addModel(strip(input), settings, context),
  edit: (input, settings, context) => editModel(strip(input), settings, context),
};

const tool: ToolHandler = async (input, settings, context) => {
  const op = typeof input.op === 'string' ? input.op : undefined;
  const handler = op ? OPS[op] : undefined;
  if (!op || !handler) {
    throw new Error(`op is required and must be one of ${Object.keys(OPS).join(', ')}.`);
  }
  refuseForeignFields('model', op, input, OP_FIELDS, SHARED_FIELDS);
  return handler(input, settings, context);
};

export default tool;
