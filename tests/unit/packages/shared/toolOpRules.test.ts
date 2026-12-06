import {
  evaluateBareDeny,
  isPlainNameAlias,
  readToolOp,
  ruleNamesTool,
} from '@snaglet/shared/utils';

describe('evaluateBareDeny', () => {
  it('denies a tool a bare entry names, and names the rule', () => {
    expect(evaluateBareDeny(['shell'], 'shell')).toMatchObject({ decision: 'deny', rule: 'shell' });
  });

  it('leaves an entry with a specifier to the guard engine', () => {
    expect(evaluateBareDeny(['shell(rm:*)'], 'shell')).toEqual({ decision: 'allow' });
  });

  it('ignores entries for other tools and names that are not the id', () => {
    expect(evaluateBareDeny(['file', 'Shell', 'shell_exec'], 'shell')).toEqual({
      decision: 'allow',
    });
  });
});

describe('readToolOp', () => {
  it('reads a trimmed op string', () => {
    expect(readToolOp({ op: ' run ' })).toBe('run');
    expect(readToolOp({ op: '' })).toBeNull();
    expect(readToolOp({ op: 3 })).toBeNull();
    expect(readToolOp({})).toBeNull();
  });
});

describe('isPlainNameAlias', () => {
  it('is true only for a definition name that is not a live id', () => {
    expect(isPlainNameAlias('bash', ['terminal', 'bash'])).toBe(true);
    expect(isPlainNameAlias('BASH', ['terminal', 'bash'])).toBe(true);
    expect(isPlainNameAlias('zsh', ['terminal', 'bash'])).toBe(false);
    expect(isPlainNameAlias('bash', ['bash'], { activeToolIds: new Set(['bash']) })).toBe(false);
    expect(isPlainNameAlias('bash', undefined)).toBe(false);
  });
});

describe('ruleNamesTool — display names, narrow allow and broad deny', () => {
  const shell = { id: 'shell', name: 'Shell' };

  it('reads the id on both sides', () => {
    expect(ruleNamesTool('shell', shell, 'allow')).toBe(true);
    expect(ruleNamesTool('shell', shell, 'deny')).toBe(true);
  });

  it('an allow names the tool only by its exact display name', () => {
    expect(ruleNamesTool('Shell', shell, 'allow')).toBe(true);
    expect(ruleNamesTool('SHELL', shell, 'allow')).toBe(false);
    expect(ruleNamesTool('shell ', shell, 'allow')).toBe(false);
  });

  it('a deny names the tool by its id or display name in any case', () => {
    expect(ruleNamesTool('Shell', shell, 'deny')).toBe(true);
    expect(ruleNamesTool('SHELL', shell, 'deny')).toBe(true);
    const clock = { id: 'get_current_datetime', name: 'Current Time' };
    expect(ruleNamesTool('GET_CURRENT_DATETIME', clock, 'deny')).toBe(true);
    expect(ruleNamesTool('current time', clock, 'deny')).toBe(true);
    expect(ruleNamesTool('GET_CURRENT_DATETIME', clock, 'allow')).toBe(false);
  });

  it('never reads a definition name or another live id as the tool', () => {
    expect(ruleNamesTool('bash', shell, 'deny')).toBe(false);
    expect(
      ruleNamesTool('Shell', shell, 'deny', { activeToolIds: new Set(['shell', 'Shell']) })
    ).toBe(false);
    // A tool with no display name is named by its id alone.
    expect(ruleNamesTool('', { id: 'shell', name: '' }, 'allow')).toBe(false);
    expect(ruleNamesTool('', { id: 'shell', name: '' }, 'deny')).toBe(false);
  });
});
