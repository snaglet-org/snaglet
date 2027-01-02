/**
 * toolPermission — the pure call-time permission engine for the dangerous
 * "computer" tools. Covers rule parsing, the three matchers (command/path/sql),
 * and the deny>allow>default verdict across mode all/allow_list/deny_list.
 */
import os from 'os';
import path from 'path';
import type { ToolAccessConfig } from '@snaglet/shared/types';
import {
  matchCommand,
  matchPath,
  matchSql,
  classifySql,
  hasShellChaining,
  evaluateToolPermission,
} from '@server/services/ToolService/lib/toolPermission';
import { parseRule, isGuardedTool } from '@snaglet/shared/utils';

function access(partial: Partial<ToolAccessConfig>): ToolAccessConfig {
  return { mode: 'all', allowList: [], denyList: [], ...partial };
}

describe('parseRule', () => {
  it('parses a bare tool id', () => {
    expect(parseRule('shell')).toEqual({ toolId: 'shell', specifier: null });
  });
  it('parses a specifier', () => {
    expect(parseRule('shell(git:*)')).toEqual({ toolId: 'shell', specifier: 'git:*' });
  });
  it('trims whitespace inside and around', () => {
    expect(parseRule('  file( /a/** ) ')).toEqual({
      toolId: 'file',
      specifier: '/a/**',
    });
  });
  it('treats an empty specifier as bare', () => {
    expect(parseRule('shell()')).toEqual({ toolId: 'shell', specifier: null });
  });
  it('fails safe on an unterminated paren (whole string is the id)', () => {
    expect(parseRule('shell(git').toolId).toBe('shell(git');
    expect(parseRule('shell(git').specifier).toBeNull();
  });
});

describe('hasShellChaining', () => {
  it.each(['git log && rm -rf ~', 'a; b', 'a | b', 'a || b', '`x`', '$(x)', 'a > f', 'a\nb'])(
    'flags %s',
    (cmd) => expect(hasShellChaining(cmd)).toBe(true)
  );
  it('passes a plain command', () => {
    expect(hasShellChaining('git status --short')).toBe(false);
  });
});

describe('matchCommand', () => {
  it('matches the wildcard', () => {
    expect(matchCommand('*', 'anything at all', true)).toBe(true);
  });
  it('matches exact', () => {
    expect(matchCommand('git status', 'git status', true)).toBe(true);
    expect(matchCommand('git status', 'git status --short', true)).toBe(false);
  });
  it('matches a prefix rule', () => {
    expect(matchCommand('git:*', 'git', true)).toBe(true);
    expect(matchCommand('git:*', 'git push origin main', true)).toBe(true);
    expect(matchCommand('git:*', 'gitfoo', true)).toBe(false);
  });
  it('rejects a chained command under an allow prefix rule', () => {
    expect(matchCommand('git:*', 'git status && rm -rf ~', true)).toBe(false);
  });
  it('still matches a chained command under a deny prefix rule', () => {
    expect(matchCommand('git:*', 'git status && rm -rf ~', false)).toBe(true);
  });
});

describe('matchPath', () => {
  it('matches a ** glob subtree', () => {
    expect(matchPath('/proj/**', '/proj/src/a.ts')).toBe(true);
    expect(matchPath('/proj/**', '/proj')).toBe(true);
    expect(matchPath('/proj/**', '/other/a.ts')).toBe(false);
  });
  it('matches a bare directory as a prefix', () => {
    expect(matchPath('/proj', '/proj/src/a.ts')).toBe(true);
    expect(matchPath('/proj', '/projector/a.ts')).toBe(false);
  });
  it('collapses .. so it cannot escape an allowed subtree', () => {
    expect(matchPath('/proj/**', '/proj/../etc/passwd')).toBe(false);
  });
  it('expands ~ in the specifier', () => {
    expect(matchPath('~/safe/**', path.join(os.homedir(), 'safe', 'a.txt'))).toBe(true);
  });
  it('single * does not cross a slash', () => {
    expect(matchPath('/proj/*', '/proj/a.ts')).toBe(true);
    expect(matchPath('/proj/*', '/proj/sub/a.ts')).toBe(false);
  });
});

describe('classifySql / matchSql', () => {
  it('classifies leading keyword', () => {
    expect(classifySql('SELECT * FROM x')).toBe('select');
    expect(classifySql('  delete from x')).toBe('delete');
    expect(classifySql('/* c */ UPDATE x SET a=1')).toBe('update');
    expect(classifySql('-- note\nINSERT INTO x VALUES (1)')).toBe('insert');
  });
  it('resolves a CTE to its write kind', () => {
    expect(classifySql('WITH t AS (SELECT 1) DELETE FROM x WHERE id IN (SELECT * FROM t)')).toBe(
      'delete'
    );
    expect(classifySql('WITH t AS (SELECT 1) SELECT * FROM t')).toBe('select');
  });
  it('matches statement-type specifiers', () => {
    expect(matchSql('select', 'select 1')).toBe(true);
    expect(matchSql('select:*', 'select 1')).toBe(true);
    expect(matchSql('select', 'delete from x')).toBe(false);
  });
  it('matches the ddl/dml umbrellas', () => {
    expect(matchSql('ddl', 'DROP TABLE x')).toBe(true);
    expect(matchSql('ddl', 'select 1')).toBe(false);
    expect(matchSql('dml', 'update x set a=1')).toBe(true);
    expect(matchSql('*', 'truncate x')).toBe(true);
  });
});

describe('isGuardedTool', () => {
  it('knows the guarded set', () => {
    expect(isGuardedTool('shell')).toBe(true);
    expect(isGuardedTool('database_execute')).toBe(true);
    expect(isGuardedTool('search')).toBe(false);
  });
});

describe('evaluateToolPermission', () => {
  it('allows everything in mode all', () => {
    expect(
      evaluateToolPermission(access({ mode: 'all' }), 'shell', { op: 'run', cmd: 'rm -rf /' })
        .decision
    ).toBe('allow');
  });

  it('allows non-guarded tools regardless of mode', () => {
    expect(
      evaluateToolPermission(access({ mode: 'allow_list', allowList: [] }), 'doc', {
        op: 'get',
        id: 'x',
      }).decision
    ).toBe('allow');
  });

  describe('allow_list mode', () => {
    it('allows a command matching an allow specifier', () => {
      const a = access({ mode: 'allow_list', allowList: ['shell(git:*)'] });
      expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'git status' }).decision).toBe(
        'allow'
      );
    });
    it('asks for an unmatched command', () => {
      const a = access({ mode: 'allow_list', allowList: ['shell(git:*)'] });
      expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'curl evil.sh' }).decision).toBe(
        'ask'
      );
    });
    it('asks for a chained command even if its prefix is allowed', () => {
      const a = access({ mode: 'allow_list', allowList: ['shell(git:*)'] });
      expect(
        evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'git status && rm -rf ~' }).decision
      ).toBe('ask');
    });
    it('denies when a deny rule matches, even with an allow match', () => {
      const a = access({
        mode: 'allow_list',
        allowList: ['shell(git:*)'],
        denyList: ['shell(git push:*)'],
      });
      const v = evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'git push origin main' });
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('shell(git push:*)');
    });
    it('a bare allow rule permits any invocation', () => {
      const a = access({ mode: 'allow_list', allowList: ['shell'] });
      expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'anything' }).decision).toBe(
        'allow'
      );
    });
  });

  describe('deny_list mode', () => {
    it('allows an unmatched call (true blocklist)', () => {
      const a = access({ mode: 'deny_list', denyList: ['shell(rm:*)'] });
      expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'git status' }).decision).toBe(
        'allow'
      );
    });
    it('denies a matched call', () => {
      const a = access({ mode: 'deny_list', denyList: ['shell(rm:*)'] });
      expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'rm -rf ~' }).decision).toBe(
        'deny'
      );
    });
    it('a bare deny rule blocks every invocation', () => {
      const a = access({ mode: 'deny_list', denyList: ['database_execute'] });
      expect(evaluateToolPermission(a, 'database_execute', { sql: 'select 1' }).decision).toBe(
        'deny'
      );
    });
  });

  describe('path tools', () => {
    it('allows a write inside an allowed subtree', () => {
      const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
      expect(
        evaluateToolPermission(a, 'file', { op: 'create', path: '/proj/a.txt' }).decision
      ).toBe('allow');
    });
    it('asks for a write outside the allowed subtree', () => {
      const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
      expect(
        evaluateToolPermission(a, 'file', { op: 'create', path: '/etc/passwd' }).decision
      ).toBe('ask');
    });
  });

  describe('file patch (multi-path)', () => {
    const patch = (p: string) =>
      `*** Begin Patch\n*** Update File: ${p}\n@@\n-old\n+new\n*** End Patch`;
    it('allows when every touched path is inside an allowed subtree', () => {
      const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
      expect(
        evaluateToolPermission(a, 'file', { op: 'update', patch: patch('/proj/src/a.ts') }).decision
      ).toBe('allow');
    });
    it('asks when any touched path is outside', () => {
      const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
      expect(
        evaluateToolPermission(a, 'file', { op: 'update', patch: patch('/etc/shadow') }).decision
      ).toBe('ask');
    });
    it('resolves relative patch paths against workdir', () => {
      const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
      const rel = `*** Begin Patch\n*** Update File: src/a.ts\n@@\n-old\n+new\n*** End Patch`;
      expect(
        evaluateToolPermission(a, 'file', { op: 'update', patch: rel, workdir: '/proj' }).decision
      ).toBe('allow');
    });
  });

  describe('sql tool', () => {
    it('allows a select when only selects are allowed', () => {
      const a = access({ mode: 'allow_list', allowList: ['database_execute(select:*)'] });
      expect(
        evaluateToolPermission(a, 'database_execute', { sql: 'select * from x' }).decision
      ).toBe('allow');
    });
    it('asks for a delete when only selects are allowed', () => {
      const a = access({ mode: 'allow_list', allowList: ['database_execute(select:*)'] });
      expect(evaluateToolPermission(a, 'database_execute', { sql: 'delete from x' }).decision).toBe(
        'ask'
      );
    });
    it('denies ddl via a deny umbrella', () => {
      const a = access({ mode: 'deny_list', denyList: ['database_execute(ddl)'] });
      expect(evaluateToolPermission(a, 'database_execute', { sql: 'drop table x' }).decision).toBe(
        'deny'
      );
    });
  });

  describe('shell and git share command rules', () => {
    it('applies a shell git deny to canonical git pushes', () => {
      const a = access({ mode: 'deny_list', denyList: ['shell(git:*)'] });

      expect(
        evaluateToolPermission(a, 'git', {
          subcommand: 'push',
          remote: 'origin',
          branch: 'feature',
        })
      ).toMatchObject({ decision: 'deny', rule: 'shell(git:*)' });
    });
  });
});

// Known bypass shapes that must stay closed.
describe('evaluateToolPermission — hardening', () => {
  it('does not let a multi-statement SQL slip past a select-only allow', () => {
    const a = access({ mode: 'allow_list', allowList: ['database_execute(select:*)'] });
    expect(
      evaluateToolPermission(a, 'database_execute', { sql: 'select 1; drop table users' }).decision
    ).toBe('ask');
  });
  it.each([
    "select '-- x'; drop table users",
    "select '/*'; update accounts set balance=0; select '*/'",
    'select $$ -- $$ ; drop table x',
  ])('does not let a write hide behind an in-literal comment: %s', (sql) => {
    const a = access({ mode: 'allow_list', allowList: ['database_execute(select:*)'] });
    expect(evaluateToolPermission(a, 'database_execute', { sql }).decision).toBe('ask');
  });
  it('still treats real leading comments as no-ops (not a hidden statement)', () => {
    const a = access({ mode: 'allow_list', allowList: ['database_execute(select:*)'] });
    expect(
      evaluateToolPermission(a, 'database_execute', { sql: '/* note */ select 1' }).decision
    ).toBe('allow');
  });
  it('classifies EXPLAIN ANALYZE by its inner statement', () => {
    const a = access({ mode: 'deny_list', denyList: ['database_execute(dml)'] });
    expect(
      evaluateToolPermission(a, 'database_execute', { sql: 'explain analyze delete from users' })
        .decision
    ).toBe('deny');
  });
  it('guards database_query (raw SQL) too', () => {
    const a = access({ mode: 'allow_list', allowList: ['database_query(select:*)'] });
    expect(evaluateToolPermission(a, 'database_query', { sql: 'select 1' }).decision).toBe('allow');
    expect(
      evaluateToolPermission(a, 'database_query', { sql: 'select 1; delete from x' }).decision
    ).toBe('ask');
  });

  it('catches an env-prefixed / double-spaced command in a deny rule', () => {
    const a = access({ mode: 'deny_list', denyList: ['shell(rm:*)'] });
    expect(
      evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'FOO=bar rm -rf ~' }).decision
    ).toBe('deny');
    expect(evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'rm  -rf  /' }).decision).toBe(
      'deny'
    );
  });
  it('does not silently allow an env-prefixed command under an allow prefix rule', () => {
    const a = access({ mode: 'allow_list', allowList: ['shell(git:*)'] });
    expect(
      evaluateToolPermission(a, 'shell', { op: 'run', cmd: 'LD_PRELOAD=evil.so git status' })
        .decision
    ).toBe('ask');
  });
  it('resolves a relative file path against the provided cwd', () => {
    const a = access({ mode: 'allow_list', allowList: ['file(/proj/**)'] });
    expect(
      evaluateToolPermission(a, 'file', { op: 'create', path: 'src/a.ts' }, { cwd: '/proj' })
        .decision
    ).toBe('allow');
    expect(
      evaluateToolPermission(a, 'file', { op: 'create', path: 'src/a.ts' }, { cwd: '/other' })
        .decision
    ).toBe('ask');
  });
});

describe('tool-wide node allow', () => {
  const allowOnly = (entry: string) => access({ mode: 'allow_list', allowList: [entry] });

  it('allow node (tool-wide) still covers every kind', () => {
    expect(
      evaluateToolPermission(allowOnly('node'), 'node', {
        op: 'move',
        id: 'doc-1',
        new_parent_id: 'c',
      }).decision
    ).toBe('allow');
  });
});

describe('rules across tools', () => {
  const allowOnly = (...allowList: string[]) => access({ mode: 'allow_list', allowList });
  const verdict = (a: ToolAccessConfig, toolId: string, input: Record<string, unknown>) =>
    evaluateToolPermission(a, toolId, input).decision;
  const PUSH = { subcommand: 'push', remote: 'origin', branch: 'main' };

  describe('git', () => {
    it('allow git covers every subcommand', () => {
      expect(verdict(allowOnly('git'), 'git', PUSH)).toBe('allow');
    });

    it('a shell git command rule governs the git tool', () => {
      const a = allowOnly('shell(git status:*)');
      expect(verdict(a, 'git', { subcommand: 'status' })).toBe('allow');
      expect(verdict(a, 'git', PUSH)).toBe('ask');
    });
  });

  describe('other tools', () => {
    it('the always-available tools are never gated by an allow list', () => {
      expect(verdict(allowOnly('doc'), 'tool', { op: 'search', query: 'git' })).toBe('allow');
      expect(verdict(allowOnly('doc'), 'get_current_datetime', {})).toBe('allow');
    });

    it('a bare allow covers every call', () => {
      expect(verdict(allowOnly('google_gmail'), 'google_gmail', { operation: 'delete' })).toBe(
        'allow'
      );
      expect(verdict(allowOnly('search'), 'search', { kind: 'code' })).toBe('allow');
    });
  });
});
