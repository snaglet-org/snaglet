import { findAndReplace } from '@server/services/ToolService/lib/findAndReplace';

describe('findAndReplace', () => {
  it('replaces the single occurrence', () => {
    const result = findAndReplace('alpha beta gamma', 'beta', 'BETA');
    expect(result).toEqual({ updated: 'alpha BETA gamma', occurrences: 1 });
  });

  it('throws when old_text is not found', () => {
    expect(() => findAndReplace('alpha beta', 'missing', 'x')).toThrow(
      'old_text not found in content'
    );
  });

  it('throws when old_text appears multiple times', () => {
    expect(() => findAndReplace('x y x', 'x', 'z')).toThrow('Found 2 matches');
  });

  it('throws when old_text is empty', () => {
    expect(() => findAndReplace('alpha', '', 'x')).toThrow('old_text is required');
  });

  it('throws when old_text and new_text are identical', () => {
    expect(() => findAndReplace('alpha', 'alpha', 'alpha')).toThrow(
      'old_text and new_text must be different'
    );
  });

  it('supports replacing special characters and newlines', () => {
    const result = findAndReplace('line1\nline2 [x]', 'line2 [x]', 'line2 [ok]');
    expect(result.updated).toBe('line1\nline2 [ok]');
    expect(result.occurrences).toBe(1);
  });

  it('keeps dollar sequences in new_text literal', () => {
    const result = findAndReplace('price: X', 'X', "$$5 $& $` $' $1");
    expect(result.updated).toBe("price: $$5 $& $` $' $1");
  });
});
