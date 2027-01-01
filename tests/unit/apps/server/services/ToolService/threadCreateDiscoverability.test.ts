/**
 * thread op:create discoverability: agents searching "create a new thread" /
 * "start thread" must find it. Pins the phrase + single-word `keywords`
 * (matched by tool(op:search)'s whole-query keyword pass and its tokenized
 * fallback).
 */

import definition from '@server/services/ToolService/tools/workspace/threads/thread/definition';

describe('thread create discoverability contract (thread(op))', () => {
  test('create lives on the merged thread tool', () => {
    expect(definition.id).toBe('thread');
    const schema = definition.parameters_schema as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(schema.properties.op.enum).toContain('create');
  });

  test('keywords cover the multi-word queries the keyword pass matches whole', () => {
    for (const phrase of ['create a new thread', 'start thread', 'new thread']) {
      expect(definition.keywords).toContain(phrase);
    }
  });

  test('keywords cover the single tokens the tokenized fallback scores on', () => {
    for (const token of ['thread', 'create', 'new', 'start', 'conversation']) {
      expect(definition.keywords).toContain(token);
    }
  });
});
