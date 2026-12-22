import { describe, expect, it } from '@jest/globals';
import { refuseForeignFields } from '@server/services/ToolService/lib/refuseForeignFields';

const OP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  create: ['title'],
  update: ['id', 'title'],
  query: ['sql'],
};

describe('refuseForeignFields', () => {
  it('accepts fields the op reads', () => {
    expect(() =>
      refuseForeignFields('doc', 'create', { op: 'create', title: 'Notes' }, OP_FIELDS)
    ).not.toThrow();
  });

  it('rejects a foreign field with the op that owns it', () => {
    expect(() => refuseForeignFields('doc', 'create', { sql: 'select 1' }, OP_FIELDS)).toThrow(
      'doc create: `sql` belongs to op query, not create. Nothing was changed.'
    );
  });

  it('ignores foreign fields that are undefined', () => {
    expect(() => refuseForeignFields('doc', 'create', { sql: undefined }, OP_FIELDS)).not.toThrow();
  });

  it('accepts a field on every op once it is listed as shared', () => {
    expect(() => refuseForeignFields('doc', 'create', { id: 'doc-1' }, OP_FIELDS)).toThrow(
      'doc create: `id` belongs to op update, not create. Nothing was changed.'
    );
    expect(() =>
      refuseForeignFields('doc', 'create', { id: 'doc-1' }, OP_FIELDS, ['id'])
    ).not.toThrow();
  });

  it('names the tool in the message', () => {
    expect(() => refuseForeignFields('table', 'create', { sql: 'select 1' }, OP_FIELDS)).toThrow(
      /^table create: /
    );
  });
});
