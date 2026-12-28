import { describe, expect, it } from '@jest/globals';
import { generateCursorSpec } from '@snaglet/shared/cursor';
import { validateAgentCursorFields } from '@server/domains/agents/agentCursorValidation';

describe('validateAgentCursorFields', () => {
  it('accepts a body with no cursor spec', () => {
    expect(() => validateAgentCursorFields({})).not.toThrow();
  });

  it('validates cursorSpec: null clears, a generated spec passes, junk is a 400', () => {
    expect(() => validateAgentCursorFields({ cursorSpec: null })).not.toThrow();
    expect(() => validateAgentCursorFields({ cursorSpec: generateCursorSpec(5) })).not.toThrow();
    expect(() => validateAgentCursorFields({ cursorSpec: { v: 1 } })).toThrow(/cursorSpec/);
    expect(() => validateAgentCursorFields({ cursorSpec: 'x' })).toThrow(/object/);
    const spec = generateCursorSpec(5);
    expect(() =>
      validateAgentCursorFields({ cursorSpec: { ...spec, pad: 'x'.repeat(5000) } })
    ).toThrow(/4096/);
  });
});
