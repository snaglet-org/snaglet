import { prSections } from './pr-sections.mjs';
import { readReleaseNote } from './release-notes.mjs';

const headings = ['Summary', 'Closes', 'Changes', 'Testing', 'Checklist', 'Release note'];
const branch = /^(feat|fix|refactor|perf|test|docs|build|ci)\/\d+-[a-z0-9]+(-[a-z0-9]+)*$/;
const choreBranch = /^chore\/[a-z0-9]+(-[a-z0-9]+)*$/;
const exemptAuthors = new Set(['graciegould', 'dependabot[bot]']);
const marker = '<!-- pr-rules -->';

export function ruleProblems(pr, rollout) {
  if (exemptAuthors.has(pr.user.login.toLowerCase())) return [];
  const problems = [];
  if (pr.base.ref !== 'staging') {
    const wrong = pr.base.ref === 'main' ? ', not `main`' : '';
    problems.push(
      `**Base:** Pull requests go to \`staging\`${wrong}. Click **Edit** next to the PR title and change the base branch to \`staging\`.`
    );
  }
  const chore = pr.head.ref.startsWith('chore/');
  const cutoff = Date.parse(rollout);
  const created = Date.parse(pr.created_at);
  if (!Number.isFinite(cutoff) || !Number.isFinite(created))
    throw new Error('Missing rollout or PR creation date');
  if (created >= cutoff && !(chore ? choreBranch : branch).test(pr.head.ref)) {
    const example = chore ? 'chore/update-dependencies' : 'fix/123-short-description';
    problems.push(
      `**Branch name:** Open a new PR from a correctly named branch, for example \`${example}\`; the source branch of this PR cannot be changed.`
    );
  }
  if (chore) return problems;
  const sections = prSections(pr.body);
  if (
    sections.length !== headings.length ||
    headings.some((name, i) => sections[i]?.name !== name)
  ) {
    problems.push(
      `**Template:** Use exactly these six level-two headings in order: ${headings.join(', ')}.`
    );
  }
  if (
    !sections
      .find(({ name }) => name === 'Closes')
      ?.lines.some((line) => /\bCloses[ \t]+#[1-9]\d*\b/i.test(line))
  ) {
    problems.push(
      '**Closes:** Add the issue this fixes to `## Closes`, for example `Closes #123`.'
    );
  }
  if (['missing', 'empty'].includes(readReleaseNote(pr.body).status)) {
    problems.push(
      '**Release note:** In `## Release note`, write what users will notice, or `None`.'
    );
  }
  return problems;
}

export async function reportRules(github, context, rollout) {
  const repo = context.repo;
  const number = context.payload.pull_request.number;
  // A queued job or manual rerun must not restore an old verdict after an edit.
  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number });
  const runUrl = `${context.serverUrl}/${repo.owner}/${repo.repo}/actions/runs/${context.runId}`;
  const status = (state, description) =>
    github.rest.repos.createCommitStatus({
      ...repo,
      sha: pr.head.sha,
      context: 'PR rules',
      state,
      description,
      target_url: runUrl,
    });
  await status('pending', 'Checking the PR description and branches');
  const problems = ruleProblems(pr, rollout);
  const issue = { ...repo, issue_number: number };
  const comments = await github.paginate(github.rest.issues.listComments, {
    ...issue,
    per_page: 100,
  });
  const owned = comments.filter(
    (c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(`${marker}\n`)
  );
  const [first, ...duplicates] = owned;
  if (problems.length) {
    const guide = `${context.serverUrl}/${repo.owner}/${repo.repo}/blob/staging/docs/contributing.md#pull-requests`;
    const body = `${marker}\nHi @${pr.user.login}, thanks for the pull request! Please fix the following before review:\n\n${problems.map((p) => `- ${p}`).join('\n')}\n\nThe check re-runs when you edit the PR or push changes. See the [pull request guide](${guide}).`;
    if (!first) await github.rest.issues.createComment({ ...issue, body });
    else if (body !== first.body)
      await github.rest.issues.updateComment({ ...repo, comment_id: first.id, body });
  }
  for (const c of problems.length ? duplicates : owned) {
    await github.rest.issues.deleteComment({ ...repo, comment_id: c.id });
  }
  await status(
    problems.length ? 'failure' : 'success',
    problems.length ? 'See the PR comment for fixes' : 'PR rules passed'
  );
  return !problems.length;
}
