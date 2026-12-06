/**
 * ToolFormatService — translates Snaglet tool definitions into provider-specific formats.
 *
 * Each provider has its own tool/function-calling schema. This service converts
 * from the canonical Snaglet format (stored in the tools table) to what each provider API expects.
 */

import type { ToolRow } from '@snaglet/db/tables/tools';

type ToolWithSchema = Pick<ToolRow, 'id' | 'name' | 'description'> & {
  parameters_schema?: Record<string, unknown>;
  parametersSchema?: Record<string, unknown>;
};

export function getToolParametersSchema(tool: ToolWithSchema): Record<string, unknown> {
  return tool.parametersSchema ?? tool.parameters_schema ?? {};
}

export interface AnthropicTool {
  type: 'custom';
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const ANTHROPIC_UNSUPPORTED_ROOT_COMBINATORS = ['oneOf', 'allOf', 'anyOf'] as const;

function schemaObjects(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          item !== null && typeof item === 'object' && !Array.isArray(item)
      )
    : [];
}

function schemaProperties(schema: Record<string, unknown>): Record<string, unknown> {
  const value = schema.properties;
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function requiredProperties(schema: Record<string, unknown>): string[] {
  return Array.isArray(schema.required)
    ? schema.required.filter((value): value is string => typeof value === 'string')
    : [];
}

function mergeAlternativePropertySchemas(schemas: unknown[]): unknown {
  if (schemas.length === 1) return schemas[0];
  if (schemas.every((schema) => JSON.stringify(schema) === JSON.stringify(schemas[0]))) {
    return schemas[0];
  }

  const records = schemas.filter(
    (schema): schema is Record<string, unknown> =>
      schema !== null && typeof schema === 'object' && !Array.isArray(schema)
  );
  const merged: Record<string, unknown> = {};
  const types = [...new Set(records.map((schema) => schema.type).filter(Boolean))];
  if (types.length === 1) merged.type = types[0];
  const description = records.find((schema) => typeof schema.description === 'string')?.description;
  if (description) merged.description = description;

  const allowedValues = records.flatMap((schema) => {
    if ('const' in schema) return [schema.const];
    return Array.isArray(schema.enum) ? schema.enum : [];
  });
  if (allowedValues.length > 0) merged.enum = [...new Set(allowedValues)];

  return Object.keys(merged).length > 0 ? merged : schemas[0];
}

/**
 * Anthropic rejects oneOf/allOf/anyOf ANYWHERE in a tool input schema, not
 * just at the root. Flatten combinators at every depth for transport — root,
 * nested object properties, and array items — while leaving the canonical
 * schema untouched for discovery and runtime validation.
 *
 * Not Anthropic-only despite the name: strict OpenAI-style surfaces (Copilot's
 * `/chat/completions`, Copilot- and ChatGPT-backed Codex `/responses`,
 * gemini-via-copilot) also 400 on a top-level `anyOf`/`oneOf`/`allOf` (e.g.
 * apply_patch's `anyOf: [{required:['patch']}, {required:['input']}]`) —
 * Copilot returns a plain "Bad Request" and gemini-via-copilot a generic
 * "invalid request body". Flattening collapses those combinators (root +
 * nested) into a plain object schema, keeping every property and the shared
 * requirements so params still round-trip.
 */
export function normalizeAnthropicInputSchema(
  schema: Record<string, unknown>
): Record<string, unknown> {
  const hasUnsupportedRootKeyword = ANTHROPIC_UNSUPPORTED_ROOT_COMBINATORS.some(
    (keyword) => keyword in schema
  );
  // No root combinator: still recurse so nested combinators get stripped.
  if (!hasUnsupportedRootKeyword) return normalizeAnthropicSchemaChildren(schema);

  const normalized: Record<string, unknown> = { ...schema };
  for (const keyword of ANTHROPIC_UNSUPPORTED_ROOT_COMBINATORS) delete normalized[keyword];

  const properties = { ...schemaProperties(schema) };
  const baseRequired = new Set(requiredProperties(schema));

  const allOf = schemaObjects(schema.allOf).map(normalizeAnthropicInputSchema);
  for (const branch of allOf) {
    for (const [name, propertySchema] of Object.entries(schemaProperties(branch))) {
      if (!(name in properties)) properties[name] = propertySchema;
    }
    for (const name of requiredProperties(branch)) baseRequired.add(name);
  }

  const alternatives = [...schemaObjects(schema.oneOf), ...schemaObjects(schema.anyOf)].map(
    normalizeAnthropicInputSchema
  );
  const alternativeProperties = new Map<string, unknown[]>();
  for (const branch of alternatives) {
    for (const [name, propertySchema] of Object.entries(schemaProperties(branch))) {
      const variants = alternativeProperties.get(name) ?? [];
      variants.push(propertySchema);
      alternativeProperties.set(name, variants);
    }
  }
  for (const [name, variants] of alternativeProperties) {
    if (!(name in properties)) properties[name] = mergeAlternativePropertySchemas(variants);
  }

  if (alternatives.length > 0) {
    const commonRequired = alternatives
      .map((branch) => new Set(requiredProperties(branch)))
      .reduce((common, branch) => new Set([...common].filter((name) => branch.has(name))));
    for (const name of commonRequired) baseRequired.add(name);
  }

  normalized.type = 'object';
  normalized.properties = properties;
  if (baseRequired.size > 0) normalized.required = [...baseRequired];
  else delete normalized.required;
  return normalizeAnthropicSchemaChildren(normalized);
}

/**
 * Recurse into a schema's `properties` and array `items`, stripping nested
 * oneOf/allOf/anyOf combinators at any depth. Returns a shallow-cloned schema;
 * the input is never mutated.
 */
function normalizeAnthropicSchemaChildren(
  schema: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...schema };

  const props = out.properties;
  if (props && typeof props === 'object' && !Array.isArray(props)) {
    const nextProps: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props as Record<string, unknown>)) {
      nextProps[name] =
        value && typeof value === 'object' && !Array.isArray(value)
          ? normalizeAnthropicInputSchema(value as Record<string, unknown>)
          : value;
    }
    out.properties = nextProps;
  }

  const items = out.items;
  if (items && typeof items === 'object' && !Array.isArray(items)) {
    out.items = normalizeAnthropicInputSchema(items as Record<string, unknown>);
  } else if (Array.isArray(items)) {
    out.items = items.map((entry) =>
      entry && typeof entry === 'object' && !Array.isArray(entry)
        ? normalizeAnthropicInputSchema(entry as Record<string, unknown>)
        : entry
    );
  }

  return out;
}

export function toAnthropicTools(tools: ToolRow[]): AnthropicTool[] {
  return tools.map((t) => ({
    type: 'custom',
    name: t.id,
    description: t.description,
    input_schema: normalizeAnthropicInputSchema(getToolParametersSchema(t)),
  }));
}

export interface ToolCatalogMetrics {
  toolCount: number;
  serializedBytes: number;
  estimatedTokens: number;
}

/**
 * Measure the exact Anthropic `tools` payload Snaglet builds before the provider
 * adds its cache-control marker. The byte/4 token estimate is deliberately
 * simple and stable: this is catalog regression telemetry, not billing data.
 */
export function measureAnthropicToolCatalog(tools: ToolRow[]): ToolCatalogMetrics {
  const serialized = JSON.stringify(toAnthropicTools(tools));
  const serializedBytes = Buffer.byteLength(serialized, 'utf8');
  return {
    toolCount: tools.length,
    serializedBytes,
    estimatedTokens: Math.ceil(serializedBytes / 4),
  };
}

export interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/**
 * `flattenSchemas` collapses `anyOf`/`oneOf`/`allOf` combinators for strict
 * OpenAI-style wires that reject them (Copilot + Codex). Left off by default so
 * the canonical OpenAI wire keeps schemas verbatim.
 */
export function toOpenAITools(tools: ToolRow[], opts?: { flattenSchemas?: boolean }): OpenAITool[] {
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.id,
      description: t.description,
      parameters: opts?.flattenSchemas
        ? normalizeAnthropicInputSchema(getToolParametersSchema(t))
        : getToolParametersSchema(t),
    },
  }));
}

interface GeminiToolDeclaration {
  name: string;
  description: string;
  /** Omitted for a tool that takes no parameters. */
  parameters?: Record<string, unknown>;
}

export interface GeminiTools {
  functionDeclarations: GeminiToolDeclaration[];
}

/**
 * Every field of the Gemini API `Schema` message (v1beta), the type of
 * `FunctionDeclaration.parameters`. It is a typed message, not free-form JSON
 * Schema: any other key, at any depth, fails the whole request with
 * `Unknown name "..." ... Cannot find field`.
 *
 * Source: https://ai.google.dev/api/caching#Schema and
 * google/ai/generativelanguage/v1beta/content.proto in googleapis/googleapis.
 */
export const GEMINI_SCHEMA_FIELDS: ReadonlySet<string> = new Set([
  'type',
  'format',
  'title',
  'description',
  'nullable',
  'enum',
  'items',
  'maxItems',
  'minItems',
  'properties',
  'required',
  'minProperties',
  'maxProperties',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'pattern',
  'example',
  'anyOf',
  'propertyOrdering',
  'default',
]);

const GEMINI_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);

/** Fields copied as they are when the value has the type the message declares. */
const GEMINI_STRING_FIELDS = ['format', 'title', 'pattern'] as const;

/** Count constraints (int64 in the message), each valid for one type only. */
const GEMINI_COUNT_FIELDS: Record<string, readonly string[]> = {
  string: ['minLength', 'maxLength'],
  array: ['minItems', 'maxItems'],
  object: ['minProperties', 'maxProperties'],
};

function isSchemaObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isObjectShaped(schema: Record<string, unknown>): boolean {
  return schema.type === undefined
    ? !('enum' in schema || 'const' in schema)
    : schema.type === 'object';
}

/**
 * Fold `allOf` branches and object-level `oneOf`/`anyOf` alternatives into
 * `schema`, and return the value alternatives that are left for `anyOf`.
 *
 * Gemini has no `oneOf` or `allOf`. Alternatives of an object that only
 * constrain its own properties (`anyOf: [{required:['patch']}, ...]`) cannot
 * be said in Gemini's `anyOf`, which must stand alone in its schema, so they
 * are merged the way `normalizeAnthropicInputSchema` merges them: every
 * property is kept and only requirements shared by all branches stay.
 */
function mergeGeminiCombinators(source: Record<string, unknown>): {
  schema: Record<string, unknown>;
  alternatives: Record<string, unknown>[];
} {
  const schema: Record<string, unknown> = { ...source };
  const properties = { ...schemaProperties(source) };
  const required = new Set(requiredProperties(source));

  const types = Array.isArray(source.type) ? source.type : [];
  if (types.includes('null')) schema.nullable = true;
  const realTypes = types.filter((type) => type !== 'null');
  if (Array.isArray(source.type)) schema.type = realTypes.length === 1 ? realTypes[0] : undefined;

  for (const branch of schemaObjects(source.allOf)) {
    for (const [key, value] of Object.entries(branch)) {
      if (key === 'properties' || key === 'required') continue;
      if (schema[key] === undefined) schema[key] = value;
    }
    for (const [name, value] of Object.entries(schemaProperties(branch))) {
      if (!(name in properties)) properties[name] = value;
    }
    for (const name of requiredProperties(branch)) required.add(name);
  }

  let alternatives = [
    ...(realTypes.length > 1 ? realTypes.map((type) => ({ type })) : []),
    ...schemaObjects(schema.oneOf),
    ...schemaObjects(schema.anyOf),
  ];
  if (alternatives.some((branch) => branch.type === 'null')) schema.nullable = true;
  alternatives = alternatives.filter((branch) => branch.type !== 'null');

  const objectLevel =
    (schema.type === 'object' || Object.keys(properties).length > 0) &&
    alternatives.every(isObjectShaped);
  if (objectLevel && alternatives.length > 0) {
    const variantsByName = new Map<string, unknown[]>();
    for (const branch of alternatives) {
      for (const [name, value] of Object.entries(schemaProperties(branch))) {
        variantsByName.set(name, [...(variantsByName.get(name) ?? []), value]);
      }
    }
    for (const [name, variants] of variantsByName) {
      if (!(name in properties)) properties[name] = mergeAlternativePropertySchemas(variants);
    }
    const shared = alternatives
      .map((branch) => new Set(requiredProperties(branch)))
      .reduce((common, branch) => new Set([...common].filter((name) => branch.has(name))));
    for (const name of shared) required.add(name);
    alternatives = [];
  } else if (alternatives.length === 1) {
    // `anyOf: [X, {type:'null'}]`, the usual optional-parameter shape: X itself.
    for (const [key, value] of Object.entries(alternatives[0])) {
      if (schema[key] === undefined) schema[key] = value;
    }
    alternatives = [];
  }

  if (Object.keys(properties).length > 0) schema.properties = properties;
  schema.required = [...required];
  return { schema, alternatives };
}

function inferGeminiType(schema: Record<string, unknown>, allowed: unknown[] | null): string {
  if (typeof schema.type === 'string' && GEMINI_TYPES.has(schema.type)) return schema.type;
  if (isSchemaObject(schema.properties)) return 'object';
  if (schema.items !== undefined) return 'array';
  const sample = allowed?.[0];
  if (typeof sample === 'number' || typeof sample === 'boolean') return typeof sample;
  // The message requires a type. A string is the loosest one a model can fill.
  return 'string';
}

/**
 * Rewrite a JSON Schema as a Gemini `Schema`: keep only GEMINI_SCHEMA_FIELDS
 * at every depth, and convert what Gemini says differently.
 *
 * - `type: ['string','null']` becomes `type` plus `nullable`; several real
 *   types become `anyOf`.
 * - `oneOf` becomes `anyOf`; `allOf` and object-level alternatives are merged
 *   (mergeGeminiCombinators). A schema with `anyOf` carries nothing else, so
 *   its description moves into the branches.
 * - Every schema gets a `type` (inferred, else string) and every array an
 *   `items`: Gemini requires both.
 * - `enum` stays on strings only (`const` becomes a one-value enum); for other
 *   types the allowed values go into the description.
 * - `required` and `propertyOrdering` keep only names still in `properties`.
 *
 * Returns a new object. The canonical schema is never mutated: discovery and
 * runtime validation keep reading it (`additionalProperties: false`, ...).
 */
function toGeminiSchema(source: Record<string, unknown>): Record<string, unknown> {
  const { schema, alternatives } = mergeGeminiCombinators(source);
  const description = typeof schema.description === 'string' ? schema.description : undefined;

  if (alternatives.length > 0) {
    return {
      anyOf: alternatives.map((branch) =>
        toGeminiSchema({
          ...branch,
          description: branch.description ?? description,
          ...(schema.nullable === true ? { nullable: true } : {}),
        })
      ),
    };
  }

  const allowed =
    'const' in schema ? [schema.const] : Array.isArray(schema.enum) ? schema.enum : null;
  const type = inferGeminiType(schema, allowed);
  const out: Record<string, unknown> = { type };

  for (const key of GEMINI_STRING_FIELDS) {
    if (typeof schema[key] === 'string') out[key] = schema[key];
  }
  if (schema.nullable === true) out.nullable = true;
  for (const key of ['default', 'example']) {
    if (schema[key] !== undefined) out[key] = schema[key];
  }

  let allowedNote = '';
  if (allowed && type === 'string') {
    const values = allowed.filter((value): value is string => typeof value === 'string' && !!value);
    if (values.length > 0) out.enum = [...new Set(values)];
  } else if (allowed && allowed.length > 0) {
    allowedNote = `Allowed values: ${allowed.map((value) => JSON.stringify(value)).join(', ')}.`;
  }
  const fullDescription = [description, allowedNote].filter(Boolean).join(' ');
  if (fullDescription) out.description = fullDescription;

  if (type === 'number' || type === 'integer') {
    for (const key of ['minimum', 'maximum']) {
      if (typeof schema[key] === 'number' && Number.isFinite(schema[key])) out[key] = schema[key];
    }
  }
  for (const key of GEMINI_COUNT_FIELDS[type] ?? []) {
    const value = schema[key];
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) out[key] = value;
  }

  if (type === 'object') {
    const properties: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(schemaProperties(schema))) {
      if (isSchemaObject(value)) properties[name] = toGeminiSchema(value);
    }
    if (Object.keys(properties).length > 0) out.properties = properties;
    for (const key of ['required', 'propertyOrdering']) {
      const names = Array.isArray(schema[key]) ? schema[key] : [];
      const kept = names.filter((name) => typeof name === 'string' && name in properties);
      if (kept.length > 0) out[key] = [...new Set(kept)];
    }
  }

  if (type === 'array') {
    const items = Array.isArray(schema.items) ? schemaObjects(schema.items) : schema.items;
    if (Array.isArray(items)) {
      out.items = toGeminiSchema(items.length === 1 ? items[0] : { anyOf: items });
    } else {
      out.items = toGeminiSchema(isSchemaObject(items) ? items : {});
    }
  }

  return out;
}

/**
 * Gemini's native wire. Schemas go through `toGeminiSchema`, because Gemini
 * rejects a request that carries any JSON Schema keyword outside its own
 * Schema message. A tool with no parameters omits `parameters`: Gemini does
 * not take an object type with no properties there.
 */
export function toGeminiTools(tools: ToolRow[]): GeminiTools {
  return {
    functionDeclarations: tools.map((t) => {
      const parameters = toGeminiSchema({ type: 'object', ...getToolParametersSchema(t) });
      return {
        name: t.id,
        description: t.description,
        ...(parameters.type === 'object' && parameters.properties ? { parameters } : {}),
      };
    }),
  };
}

export function formatToolsForProvider(
  provider: string,
  tools: ToolRow[]
): AnthropicTool[] | OpenAITool[] | GeminiTools | null {
  if (tools.length === 0) return null;

  const normalized = provider.toLowerCase();
  if (normalized === 'anthropic') return toAnthropicTools(tools);
  if (normalized === 'openai' || normalized === 'codex') return toOpenAITools(tools);
  if (normalized === 'google' || normalized === 'gemini') return toGeminiTools(tools);

  return null;
}
