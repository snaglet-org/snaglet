import {
  toAnthropicTools,
  toOpenAITools,
  toGeminiTools,
  formatToolsForProvider,
  normalizeAnthropicInputSchema,
  measureAnthropicToolCatalog,
} from '@server/services/ToolService/ToolFormatService';

// Minimal ToolRow fixture
function makeToolRow(
  overrides: Partial<{
    id: string;
    description: string;
    parameters_schema: Record<string, unknown>;
  }> = {}
) {
  return {
    id: overrides.id ?? 'file_read',
    name: 'File Read',
    description: overrides.description ?? 'Read a file from disk',
    type: 'builtin',
    enabled: true,
    parameters_schema: overrides.parameters_schema ?? {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    config_json: {},
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as Parameters<typeof toAnthropicTools>[0][number];
}

const sampleTools = [
  makeToolRow({ id: 'file_read', description: 'Read a file' }),
  makeToolRow({
    id: 'shell_exec',
    description: 'Run a shell command',
    parameters_schema: {
      type: 'object',
      properties: { command: { type: 'string' } },
      required: ['command'],
    },
  }),
];

describe('ToolFormatService', () => {
  describe('toAnthropicTools', () => {
    it('should map tools to Anthropic format', () => {
      const result = toAnthropicTools(sampleTools);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        type: 'custom',
        name: 'file_read',
        description: 'Read a file',
        input_schema: sampleTools[0].parameters_schema,
      });
    });

    it('should return empty array for no tools', () => {
      expect(toAnthropicTools([])).toEqual([]);
    });

    it('removes unsupported root alternatives without mutating the canonical schema', () => {
      const schema = {
        type: 'object',
        properties: {
          patch: { type: 'string' },
          input: { type: 'string' },
        },
        anyOf: [{ required: ['patch'] }, { required: ['input'] }],
      };

      const normalized = normalizeAnthropicInputSchema(schema);

      expect(normalized).toEqual({
        type: 'object',
        properties: schema.properties,
      });
      expect(schema).toHaveProperty('anyOf');
    });

    it('merges allOf fields and requirements into the root object', () => {
      const normalized = normalizeAnthropicInputSchema({
        allOf: [
          {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          },
          {
            type: 'object',
            properties: { force: { type: 'boolean' } },
            required: ['force'],
          },
        ],
      });

      expect(normalized).toEqual({
        type: 'object',
        properties: {
          path: { type: 'string' },
          force: { type: 'boolean' },
        },
        required: ['path', 'force'],
      });
    });

    it('keeps only requirements shared by every oneOf alternative', () => {
      const normalized = normalizeAnthropicInputSchema({
        oneOf: [
          {
            properties: { mode: { const: 'read' }, path: { type: 'string' } },
            required: ['mode', 'path'],
          },
          {
            properties: { mode: { const: 'write' }, content: { type: 'string' } },
            required: ['mode', 'content'],
          },
        ],
      });

      expect(normalized).toMatchObject({
        type: 'object',
        required: ['mode'],
        properties: {
          mode: { enum: ['read', 'write'] },
          path: { type: 'string' },
          content: { type: 'string' },
        },
      });
      expect(normalized).not.toHaveProperty('oneOf');
    });
  });

  describe('measureAnthropicToolCatalog', () => {
    it('reports the exact serialized tool-block bytes and a stable byte/4 estimate', () => {
      const expectedBytes = Buffer.byteLength(
        JSON.stringify(toAnthropicTools(sampleTools)),
        'utf8'
      );

      expect(measureAnthropicToolCatalog(sampleTools)).toEqual({
        toolCount: 2,
        serializedBytes: expectedBytes,
        estimatedTokens: Math.ceil(expectedBytes / 4),
      });
    });
  });

  describe('toOpenAITools', () => {
    it('should map tools to OpenAI function-calling format', () => {
      const result = toOpenAITools(sampleTools);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        type: 'function',
        function: {
          name: 'file_read',
          description: 'Read a file',
          parameters: sampleTools[0].parameters_schema,
        },
      });
    });

    it('should set type to "function" on every entry', () => {
      const result = toOpenAITools(sampleTools);
      result.forEach((t) => expect(t.type).toBe('function'));
    });

    // The apply_patch tool carries a top-level anyOf that strict OpenAI-style
    // backends (Copilot, Codex, gemini-via-copilot) 400 on.
    const applyPatchSchema = {
      type: 'object',
      properties: {
        patch: { type: 'string' },
        input: { type: 'string' },
        workdir: { type: 'string' },
      },
      anyOf: [{ required: ['patch'] }, { required: ['input'] }],
    };
    const applyPatchTool = makeToolRow({ id: 'apply_patch', parameters_schema: applyPatchSchema });

    it('leaves top-level combinators verbatim by default (canonical OpenAI wire)', () => {
      const [tool] = toOpenAITools([applyPatchTool]);
      expect(tool.function.parameters).toHaveProperty('anyOf');
    });

    it('flattens top-level anyOf when flattenSchemas is set (strict wires)', () => {
      const [tool] = toOpenAITools([applyPatchTool], { flattenSchemas: true });
      const params = tool.function.parameters;
      expect(params).not.toHaveProperty('anyOf');
      // apply_patch's params still round-trip: every property survives.
      expect(params).toMatchObject({
        type: 'object',
        properties: {
          patch: { type: 'string' },
          input: { type: 'string' },
          workdir: { type: 'string' },
        },
      });
      // The canonical schema is never mutated.
      expect(applyPatchSchema).toHaveProperty('anyOf');
    });
  });

  describe('toGeminiTools', () => {
    type GeminiParams = Record<string, unknown> & {
      properties: Record<string, Record<string, unknown>>;
    };
    const geminiParams = (schema: Record<string, unknown>) =>
      toGeminiTools([makeToolRow({ parameters_schema: schema })]).functionDeclarations[0]
        .parameters as GeminiParams;

    it('should wrap tools in functionDeclarations', () => {
      const result = toGeminiTools(sampleTools);

      expect(result).toHaveProperty('functionDeclarations');
      expect(result.functionDeclarations).toHaveLength(2);
      expect(result.functionDeclarations[0]).toEqual({
        name: 'file_read',
        description: 'Read a file',
        parameters: sampleTools[0].parameters_schema,
      });
    });

    it('should return empty functionDeclarations for no tools', () => {
      const result = toGeminiTools([]);
      expect(result.functionDeclarations).toEqual([]);
    });

    it('removes keywords Gemini rejects at the root', () => {
      const params = geminiParams({
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        additionalProperties: false,
        examples: [{ op: 'search' }],
        definitions: { thing: { type: 'string' } },
        properties: { op: { type: 'string', description: 'Operation.' } },
        required: ['op'],
      });

      expect(params).toEqual({
        type: 'object',
        properties: { op: { type: 'string', description: 'Operation.' } },
        required: ['op'],
      });
    });

    it('removes keywords Gemini rejects nested in properties, items and anyOf', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          filter: {
            type: 'object',
            additionalProperties: false,
            properties: {
              limit: { type: 'integer', exclusiveMinimum: 0, maximum: 50, multipleOf: 1 },
            },
          },
          rows: {
            type: 'array',
            uniqueItems: true,
            minItems: 1,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { id: { type: 'string', examples: ['a'], minLength: 1 } },
            },
          },
          value: {
            anyOf: [
              { type: 'string', contentEncoding: 'base64' },
              { type: 'array', items: { type: 'number', exclusiveMaximum: 10 }, $comment: 'x' },
            ],
          },
        },
      });

      expect(params.properties).toEqual({
        filter: {
          type: 'object',
          properties: { limit: { type: 'integer', maximum: 50 } },
        },
        rows: {
          type: 'array',
          minItems: 1,
          items: { type: 'object', properties: { id: { type: 'string', minLength: 1 } } },
        },
        value: {
          anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'number' } }],
        },
      });
    });

    it('does not mutate the canonical schema', () => {
      const schema = {
        type: 'object',
        additionalProperties: false,
        examples: [{ id: null }],
        properties: {
          id: { type: ['string', 'null'], const: 'x' },
          rows: { type: 'array', items: { type: 'object', additionalProperties: false } },
          value: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        },
        required: ['id'],
      };
      const before = JSON.parse(JSON.stringify(schema));

      geminiParams(schema);

      expect(schema).toEqual(before);
    });

    it('turns a type list with null into one type plus nullable', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          parent_id: { type: ['string', 'null'], description: 'Parent.' },
          amount: { type: ['integer', 'number'] },
        },
      });

      expect(params.properties.parent_id).toEqual({
        type: 'string',
        nullable: true,
        description: 'Parent.',
      });
      expect(params.properties.amount).toEqual({
        anyOf: [{ type: 'integer' }, { type: 'number' }],
      });
    });

    it('keeps enum on strings only and says the allowed values in the description otherwise', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['a', 'b', '', 3] },
          confirm: { type: 'boolean', enum: [true], description: 'Must confirm.' },
          level: { type: 'integer', enum: [1, 2] },
          kind: { enum: ['x', 'y'] },
          fixed: { const: 'only' },
        },
      });

      expect(params.properties).toEqual({
        mode: { type: 'string', enum: ['a', 'b'] },
        confirm: { type: 'boolean', description: 'Must confirm. Allowed values: true.' },
        level: { type: 'integer', description: 'Allowed values: 1, 2.' },
        kind: { type: 'string', enum: ['x', 'y'] },
        fixed: { type: 'string', enum: ['only'] },
      });
    });

    it('gives every schema a type, falling back to string', () => {
      const params = geminiParams({
        properties: {
          to: { description: 'ref string or {x,y}' },
          nested: { properties: { a: { type: 'string' } } },
          list: { items: { type: 'number' } },
          bare: { type: 'array' },
          linked: { $ref: '#/definitions/thing' },
        },
      });

      expect(params.type).toBe('object');
      expect(params.properties).toEqual({
        to: { type: 'string', description: 'ref string or {x,y}' },
        nested: { type: 'object', properties: { a: { type: 'string' } } },
        list: { type: 'array', items: { type: 'number' } },
        bare: { type: 'array', items: { type: 'string' } },
        linked: { type: 'string' },
      });
    });

    it('keeps required and propertyOrdering in step with the properties sent', () => {
      const params = geminiParams({
        type: 'object',
        properties: { a: { type: 'string' }, b: true },
        required: ['a', 'b', 'ghost'],
        propertyOrdering: ['b', 'a'],
      });

      expect(params).toEqual({
        type: 'object',
        properties: { a: { type: 'string' } },
        required: ['a'],
        propertyOrdering: ['a'],
      });
    });

    it('maps oneOf to anyOf, alone in its schema, and carries the description into branches', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          value: {
            description: 'Text or count.',
            oneOf: [{ type: 'string' }, { type: 'integer', description: 'Count.' }],
          },
        },
      });

      expect(params.properties.value).toEqual({
        anyOf: [
          { type: 'string', description: 'Text or count.' },
          { type: 'integer', description: 'Count.' },
        ],
      });
    });

    it('collapses a nullable union to its one real branch', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          start_line: {
            anyOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
            description: 'First line.',
            default: null,
          },
        },
      });

      expect(params.properties.start_line).toEqual({
        type: 'integer',
        minimum: 1,
        nullable: true,
        description: 'First line.',
        default: null,
      });
    });

    it('merges allOf branches into the schema', () => {
      const params = geminiParams({
        type: 'object',
        properties: { a: { type: 'string' } },
        required: ['a'],
        allOf: [{ properties: { b: { type: 'number' } }, required: ['b'] }],
      });

      expect(params).toEqual({
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'number' } },
        required: ['a', 'b'],
      });
    });

    it('folds object-level alternatives into one object and keeps every property', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          patch: { type: 'string' },
          input: { type: 'string' },
        },
        required: ['workdir'],
        anyOf: [
          { required: ['patch'], properties: { workdir: { type: 'string' } } },
          { required: ['input'], properties: { workdir: { type: 'string' } } },
        ],
      });

      expect(params).toEqual({
        type: 'object',
        properties: {
          patch: { type: 'string' },
          input: { type: 'string' },
          workdir: { type: 'string' },
        },
        required: ['workdir'],
      });
    });

    it('uses a single items schema for tuple arrays', () => {
      const params = geminiParams({
        type: 'object',
        properties: {
          pair: { type: 'array', items: [{ type: 'string' }, { type: 'number' }] },
          one: { type: 'array', items: [{ type: 'string', additionalProperties: false }] },
        },
      });

      expect(params.properties.pair.items).toEqual({
        anyOf: [{ type: 'string' }, { type: 'number' }],
      });
      expect(params.properties.one.items).toEqual({ type: 'string' });
    });

    it('drops constraints of the wrong type or shape', () => {
      const params = geminiParams({
        type: 'object',
        minProperties: 1,
        properties: {
          name: { type: 'string', minimum: 1, maxLength: '9', pattern: '^a', format: 'email' },
          count: { type: 'number', minLength: 2, minimum: 0, maximum: Infinity },
        },
      });

      expect(params).toEqual({
        type: 'object',
        minProperties: 1,
        properties: {
          name: { type: 'string', pattern: '^a', format: 'email' },
          count: { type: 'number', minimum: 0 },
        },
      });
    });

    it('omits parameters for a tool that takes none', () => {
      const result = toGeminiTools([
        makeToolRow({ id: 'a', parameters_schema: {} }),
        makeToolRow({
          id: 'b',
          parameters_schema: { type: 'object', properties: {}, additionalProperties: false },
        }),
      ]);

      expect(result.functionDeclarations).toEqual([
        { name: 'a', description: 'Read a file from disk' },
        { name: 'b', description: 'Read a file from disk' },
      ]);
    });
  });

  describe('formatToolsForProvider', () => {
    it('should return null for empty tools array', () => {
      expect(formatToolsForProvider('anthropic', [])).toBeNull();
    });

    it('should route "anthropic" to Anthropic format', () => {
      const result = formatToolsForProvider('anthropic', sampleTools);
      expect(result).toEqual(toAnthropicTools(sampleTools));
    });

    it('should route "openai" to OpenAI format', () => {
      const result = formatToolsForProvider('openai', sampleTools);
      expect(result).toEqual(toOpenAITools(sampleTools));
    });

    it('should route "codex" to OpenAI format', () => {
      const result = formatToolsForProvider('codex', sampleTools);
      expect(result).toEqual(toOpenAITools(sampleTools));
    });

    it('should route "google" to Gemini format', () => {
      const result = formatToolsForProvider('google', sampleTools);
      expect(result).toEqual(toGeminiTools(sampleTools));
    });

    it('should route "gemini" to Gemini format', () => {
      const result = formatToolsForProvider('gemini', sampleTools);
      expect(result).toEqual(toGeminiTools(sampleTools));
    });

    it('should be case-insensitive', () => {
      const result = formatToolsForProvider('ANTHROPIC', sampleTools);
      expect(result).toEqual(toAnthropicTools(sampleTools));
    });

    it('should return null for unknown provider', () => {
      expect(formatToolsForProvider('mistral', sampleTools)).toBeNull();
    });
  });
});
