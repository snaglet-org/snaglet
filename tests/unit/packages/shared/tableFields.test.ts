import { isSortableField } from '@snaglet/shared/utils';
import type { TableField } from '@snaglet/shared/types';

function makeField(overrides: Partial<TableField>): TableField {
  return {
    id: 'f_1',
    tableId: 't_1',
    name: 'Field',
    type: 'text',
    position: 0,
    ...overrides,
  } as TableField;
}

describe('isSortableField', () => {
  it.each(['text', 'select', 'number', 'date', 'datetime', 'checkbox'] as const)(
    'allows single-value %s fields',
    (type) => {
      expect(isSortableField(makeField({ type }))).toBe(true);
    }
  );

  it('rejects unsupported field types', () => {
    expect(isSortableField(makeField({ type: 'relation' as TableField['type'] }))).toBe(false);
    expect(isSortableField(makeField({ type: 'url' as TableField['type'] }))).toBe(false);
  });

  it('rejects fields with a truthy state flag', () => {
    expect(
      isSortableField(makeField({ type: 'text', state: 'archived' as TableField['state'] }))
    ).toBe(false);
  });

  it('rejects multi-value fields', () => {
    expect(isSortableField(makeField({ type: 'select', multiple: true }))).toBe(false);
  });
});
