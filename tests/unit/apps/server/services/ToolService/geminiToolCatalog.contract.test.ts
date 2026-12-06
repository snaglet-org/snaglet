/**
 * Contract: every built-in tool definition, sent through `toGeminiTools`,
 * is a payload the native Gemini API can parse.
 *
 * Gemini's `FunctionDeclaration.parameters` is a typed `Schema` message, not
 * free-form JSON Schema: one unknown key anywhere fails the whole request
 * ("Unknown name ... Cannot find field"). This walks the real catalog, so a
 * new tool that uses another JSON Schema keyword cannot break Gemini agents
 * unnoticed.
 */
import type { ToolRow } from '@snaglet/shared/types';
import {
  CORE_TOOL_ORDER,
  ON_DEMAND_BUILTIN_TOOL_ORDER,
} from '@snaglet/shared/constants/toolCatalog';
import {
  GEMINI_SCHEMA_FIELDS,
  toGeminiTools,
} from '@server/services/ToolService/ToolFormatService';
import { loadAllToolDefinitions } from '@server/services/ToolService/scripts/lib/tool-metadata';

const GEMINI_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);

/** Collect every way `schema` breaks Gemini's Schema message, at any depth. */
function geminiSchemaProblems(schema: unknown, path: string, problems: string[]): void {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    problems.push(`${path}: not a schema object`);
    return;
  }
  const node = schema as Record<string, unknown>;

  for (const key of Object.keys(node)) {
    if (!GEMINI_SCHEMA_FIELDS.has(key)) problems.push(`${path}: unknown field "${key}"`);
  }

  if (Array.isArray(node.anyOf)) {
    const others = Object.keys(node).filter((key) => key !== 'anyOf');
    if (others.length > 0) problems.push(`${path}: anyOf beside ${others.join(', ')}`);
    node.anyOf.forEach((branch, i) =>
      geminiSchemaProblems(branch, `${path}.anyOf[${i}]`, problems)
    );
    return;
  }

  if (typeof node.type !== 'string' || !GEMINI_TYPES.has(node.type)) {
    problems.push(`${path}: type ${JSON.stringify(node.type)}`);
  }
  if ('enum' in node) {
    const values = node.enum;
    const valid =
      node.type === 'string' &&
      Array.isArray(values) &&
      values.length > 0 &&
      values.every((value) => typeof value === 'string' && value !== '');
    if (!valid) problems.push(`${path}: enum ${JSON.stringify(values)} on ${String(node.type)}`);
  }

  const properties = (node.properties ?? {}) as Record<string, unknown>;
  for (const [name, child] of Object.entries(properties)) {
    geminiSchemaProblems(child, `${path}.${name}`, problems);
  }
  for (const listKey of ['required', 'propertyOrdering'] as const) {
    for (const name of (node[listKey] as string[] | undefined) ?? []) {
      if (!(name in properties)) problems.push(`${path}: ${listKey} names missing "${name}"`);
    }
  }

  if (node.type === 'array') geminiSchemaProblems(node.items, `${path}.items`, problems);
  else if ('items' in node) problems.push(`${path}: items on ${String(node.type)}`);
}

describe('built-in tool catalog on the Gemini wire', () => {
  it('sends only schemas Gemini accepts, for every built-in tool', async () => {
    const loaded = await loadAllToolDefinitions();
    const definitions = loaded.map((entry) => entry.definition);
    const ids = new Set(definitions.map((definition) => definition.id));
    for (const id of [...CORE_TOOL_ORDER, ...ON_DEMAND_BUILTIN_TOOL_ORDER]) {
      expect(ids).toContain(id);
    }

    const canonical = JSON.stringify(definitions.map((d) => d.parameters_schema));
    const { functionDeclarations } = toGeminiTools(definitions as unknown as ToolRow[]);
    expect(functionDeclarations).toHaveLength(definitions.length);

    const problems: string[] = [];
    for (const declaration of functionDeclarations) {
      expect(Object.keys(declaration).sort()).toEqual(
        declaration.parameters ? ['description', 'name', 'parameters'] : ['description', 'name']
      );
      if (!declaration.parameters) continue;
      geminiSchemaProblems(declaration.parameters, declaration.name, problems);
      if (declaration.parameters.type !== 'object' || !declaration.parameters.properties) {
        problems.push(`${declaration.name}: parameters is not an object with properties`);
      }
    }
    expect(problems).toEqual([]);

    // Runtime validation still reads the canonical schemas (additionalProperties: false, ...).
    expect(JSON.stringify(definitions.map((d) => d.parameters_schema))).toBe(canonical);
    expect(canonical).toContain('"additionalProperties":false');
  });
});
