import { describe, expect, it } from '@jest/globals';

import {
  emptyFilterHint,
  resolveActivityRowFilter,
} from '@server/services/ToolService/tools/system/agents/activityRowFilter';

describe('resolveActivityRowFilter', () => {
  it('is empty without filters', () => {
    expect(resolveActivityRowFilter({ view: 'self_history' })).toEqual({});
  });

  it('reads action_type and tool', () => {
    const f = resolveActivityRowFilter({ action_type: 'tool_call', tool: ' shell ' });
    expect(f.actionType).toBe('tool_call');
    expect(f.tools).toEqual(['shell']);
  });

  it('ignores blank values', () => {
    expect(resolveActivityRowFilter({ action_type: ' ', tool: '' })).toEqual({});
  });
});

describe('emptyFilterHint', () => {
  it('is one line naming the action_type values and the tool filter', () => {
    const hint = emptyFilterHint({ action_type: 'thread_send' });
    expect(hint).toBe(
      'No entries matched. action_type is tool_call|thinking; filter by tool name with tool.'
    );
    expect(hint).not.toContain('\n');
  });

  it('is undefined when no filter was set', () => {
    expect(emptyFilterHint({ view: 'self_recent' })).toBeUndefined();
  });
});
