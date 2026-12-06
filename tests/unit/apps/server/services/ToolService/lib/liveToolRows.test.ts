import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@server/services/ToolService/ToolRegistry', () => ({
  toolRegistry: { getToolIds: () => [] },
}));

import { liveToolRows } from '@server/services/ToolService/lib/liveToolRows';

const rows = [
  { id: 'shell', type: 'builtin' },
  { id: 'removed_tool', type: 'builtin' },
  { id: 'my_custom', type: 'custom' },
  { id: 'mcp__server__tool', type: 'mcp' },
];

describe('liveToolRows', () => {
  it('drops a builtin row with no live definition and keeps every other row', () => {
    expect(liveToolRows(rows, ['shell', 'file']).map((row) => row.id)).toEqual([
      'shell',
      'my_custom',
      'mcp__server__tool',
    ]);
  });

  it('keeps a builtin that is only disabled', () => {
    const disabled = [{ id: 'shell', type: 'builtin', enabled: false }];
    expect(liveToolRows(disabled, ['shell'])).toEqual(disabled);
  });

  it('filters nothing while the registry is not loaded', () => {
    expect(liveToolRows(rows)).toEqual(rows);
  });
});
