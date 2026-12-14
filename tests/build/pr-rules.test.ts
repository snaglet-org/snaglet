import assert from 'node:assert/strict';
import test from 'node:test';
import { reportRules, ruleProblems } from '../../scripts/release/pr-rules.mjs';

const cutoff = '2027-01-01T00:00:00Z';
const body =
  '## Summary\n\n## Closes\nCloses #42\n## Changes\n\n## Testing\n\n## Checklist\n\n## Release note\n- Faster\n- Smaller';
const pr = {
  created_at: cutoff,
  user: { login: 'alice' },
  base: { ref: 'staging' },
  head: { ref: 'fix/42-render-text', sha: 'current-head' },
  body,
};
const problems = (patch: Partial<typeof pr>) => ruleProblems({ ...pr, ...patch }, cutoff);
const head = (ref: string) => ({ ...pr.head, ref });

test('accepts the six sections and multi-line notes without requiring checklist items or a title', () => {
  assert.deepEqual(problems({}), []);
  for (const type of ['feat', 'fix', 'refactor', 'perf', 'test', 'docs', 'build', 'ci']) {
    assert.deepEqual(
      problems({
        head: head(`${type}/123-valid-name`),
        body: body.replace('- Faster\n- Smaller', 'None').replaceAll('\n', '\r\n'),
      }),
      []
    );
  }
});

test('reports every failure together with actionable fixes', () => {
  const errors = problems({ base: { ref: 'main' }, head: head('bug/42'), body: '## Summary' });
  assert.equal(errors.length, 5);
  for (const fix of [
    /change the base branch/,
    /new PR/,
    /six level-two headings/,
    /Closes #123/,
    /`None`/,
  ])
    assert.ok(errors.some((e: string) => fix.test(e)));
});

test('only the PR author can qualify for the maintainer and bot exemptions', () => {
  for (const login of ['graciegould', 'dependabot[bot]', 'someone-else']) {
    const errors = problems({ user: { login }, base: { ref: 'main' }, body: '' });
    assert.equal(errors.length === 0, login !== 'someone-else');
  }
});

test('chore checks only target and branch syntax; old PRs skip only branch syntax', () => {
  const old = { created_at: '2026-12-31T23:59:59Z' };
  assert.deepEqual(problems({ head: head('chore/update-tool'), body: '' }), []);
  assert.equal(
    problems({ head: head('chore/Bad--name'), base: { ref: 'main' }, body: '' }).length,
    2
  );
  assert.equal(
    problems({ ...old, head: head('chore/Bad--name'), base: { ref: 'main' }, body: '' }).length,
    1
  );
  assert.deepEqual(problems({ ...old, head: head('main') }), []);
  assert.equal(problems({ ...old, head: head('main'), body: '' }).length, 3);
  for (const ref of ['fix/missing-number', 'feat/10-Trailing-', 'docs/22-two--hyphens', 'chore/'])
    assert.equal(problems({ head: head(ref) }).length, 1);
});

test('requires exact heading sequence, no extras or duplicates', () => {
  for (const text of [
    body.replace('## Testing', ''),
    body.replace('## Checklist', '## Testing\n## Checklist'),
    body.replace('## Changes', '## Other'),
    body.replace('## Testing\n\n## Checklist', '## Checklist\n## Testing'),
  ])
    assert.equal(problems({ body: text }).length, 1);
});

test('requires visible issue text inside Closes and visible Release note content', () => {
  const fake =
    'Closes #\n<!--\nCloses #3\n## Spare\n-->\n````md\n## Closes\n```\nCloses #4\n````\n~~~\nCloses #5\n~~~';
  const text = body
    .replace('Closes #42', fake)
    .replace('## Changes', '## Changes\nCloses #12')
    .replace('- Faster\n- Smaller', '<!-- guidance -->');
  assert.deepEqual(
    problems({ body: text }).map((s: string) => s.split(':')[0]),
    ['**Closes', '**Release note']
  );
});

test('fails, updates, then passes on the current head; only touches its own marked comment', async () => {
  const live = { ...pr, body: '' };
  const marker = '<!-- pr-rules -->\n';
  const comments = [
    { id: 1, user: { login: 'alice' }, body: marker },
    { id: 2, user: { login: 'github-actions[bot]' }, body: 'other check' },
  ];
  const statuses: string[] = [];
  const updates: number[] = [];
  const issues = {
    listComments: () => comments,
    createComment: ({ body }: { body: string }) =>
      comments.push({ id: 3, user: { login: 'github-actions[bot]' }, body }),
    updateComment: ({ comment_id, body }: { comment_id: number; body: string }) => {
      updates.push(comment_id);
      comments.find((c) => c.id === comment_id)!.body = body;
    },
    deleteComment: ({ comment_id }: { comment_id: number }) =>
      comments.splice(
        comments.findIndex((c) => c.id === comment_id),
        1
      ),
  };
  const github = {
    paginate: (fn: typeof issues.listComments) => fn(),
    rest: {
      pulls: { get: () => ({ data: live }) },
      issues,
      repos: {
        createCommitStatus: ({
          sha,
          context,
          state,
        }: {
          sha: string;
          context: string;
          state: string;
        }) => {
          assert.equal(sha, live.head.sha);
          assert.equal(context, 'PR rules');
          statuses.push(state);
        },
      },
    },
  };
  const context = {
    repo: { owner: 'org', repo: 'example' },
    serverUrl: 'https://github.com',
    runId: 1,
    sha: 'trusted-default-branch',
    payload: { pull_request: { number: 12, head: { sha: 'stale-head' } } },
  };
  assert.equal(await reportRules(github, context, cutoff), false);
  assert.match(comments[2]!.body, /Hi @alice/);
  assert.ok(
    comments[2]!.body.includes(
      '[pull request guide](https://github.com/org/example/blob/staging/docs/contributing.md#pull-requests)'
    )
  );
  live.body = body.replace('Closes #42', 'Closes #');
  assert.equal(await reportRules(github, context, cutoff), false);
  assert.deepEqual(updates, [3]);
  assert.equal(comments.length, 3);
  live.body = body;
  live.head = head('fix/42-new-head');
  live.head.sha = 'new-head';
  assert.equal(await reportRules(github, context, cutoff), true);
  assert.deepEqual(
    comments.map((c) => c.id),
    [1, 2]
  );
  assert.deepEqual(statuses, ['pending', 'failure', 'pending', 'failure', 'pending', 'success']);
});
