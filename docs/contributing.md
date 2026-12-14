# Discussions, issues and pull requests

## Discussions

Use [GitHub Discussions](https://github.com/snaglet-org/snaglet/discussions) to ask questions or talk through an idea before anyone builds it.

| Category      | What belongs here                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Announcements | Project news from maintainers; only maintainers start these threads.                                                                             |
| Ideas         | New features, changes to existing behavior, approaches to a large implementation, and UI/UX designs or mockups (images and Figma links welcome). |
| Polls         | A question with options people can vote on.                                                                                                      |
| Q&A           | Help with installation, usage or development.                                                                                                    |
| Show and tell | Something you made with Snaglet that you'd like to share.                                                                                        |
| General       | A one-off topic that doesn't fit elsewhere.                                                                                                      |

[Ideas](../.github/DISCUSSION_TEMPLATE/ideas.yml), [Q&A](../.github/DISCUSSION_TEMPLATE/q-a.yml) and [Show and tell](../.github/DISCUSSION_TEMPLATE/show-and-tell.yml) have forms; General and Polls are free-form.

A discussion first is encouraged, not required, for new features, behavior changes and large implementations. Once people agree on the change, [open an issue](#issues) and link the discussion so someone can pick it up. Maintainers may convert a feature issue back to a discussion if the idea needs more input. For bugs and small, clear fixes, go straight to an issue. Report [security problems](../SECURITY.md) privately.

## Issues

Open an issue for a bug, a small, clear improvement or an idea agreed on in [Discussions](#discussions). Questions and rough ideas belong in Discussions; [security problems](../SECURITY.md) belong in a private report.

[Search existing issues](https://github.com/snaglet-org/snaglet/issues) first. If someone has already reported it, react with 👍 rather than adding a “+1” comment. Add a comment if you have new information, such as a way to reproduce the bug.

### Opening an issue

[Choose a form](https://github.com/snaglet-org/snaglet/issues/new/choose) or open a blank issue. You don't need to choose labels: the forms add `bug` or `enhancement`.

| Form                                                             | Required                                                                  | Optional                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Bug report](../.github/ISSUE_TEMPLATE/bug_report.yml)           | What happened, steps to reproduce, expected behavior, how you run Snaglet | Snaglet version or commit, environment, logs, related PRs, additional context |
| [Feature request](../.github/ISSUE_TEMPLATE/feature_request.yml) | What problem this solves, proposed solution                               | Alternatives considered, related PRs, additional context                      |

### Picking up an issue

Any open issue can be started. Check the comments and linked PRs, then leave a comment to claim the work; you don't need an assignment. If several PRs fix the same issue, any open PR can be reviewed. If none has been reviewed yet, the first person who commented is usually reviewed first. Once one PR merges, the others may be closed.

[`good first issue`](https://github.com/snaglet-org/snaglet/labels/good%20first%20issue) is for newcomers. You can take more than one, but leave some for others. After your first merged PR, move on to other issues. If one person takes many at once, their PRs may be closed.

## Pull requests

These rules are required for outside contributors, not suggestions. A PR that doesn’t meet them may be closed without review. Maintainers (people with write access) are exempt. Before you start, check the [issue](#picking-up-an-issue) and [open PRs](https://github.com/snaglet-org/snaglet/pulls) for related work.

A bot checks each outside PR when it's opened, edited or updated. If the base branch or the description doesn't follow these rules, it comments on the PR with what to fix. The comment is removed once everything passes.

### Branches

Branch from `staging` and open your PR against `staging`, not `main`. Don't use `main` or `staging` as your source branch. Name it `<type>/<issue>-<short-description>`, for example `fix/123-release-run-lock`. Use lowercase letters, numbers, hyphens and slashes. See [Commits](./conventions.md#commits) for the types and title format. The name isn't checked automatically and a different one won't block your PR, but please follow the pattern.

Chore PRs are maintenance with no user-facing change, such as version bumps, dependency updates or release prep. Chores still target `staging`. For the source branch, use `chore/<short-description>`, for example `chore/update-dependencies`. No issue, template or release note is required for a chore.

### Filling in the template

For every other PR, use the [PR template](../.github/PULL_REQUEST_TEMPLATE.md). If you open the PR from the CLI, copy the template into the description. Keep only these sections, in this order:

1. **Summary:** Say what changed and why. For a breaking change, explain the impact and what users need to do differently.
2. **Closes:** Link the issue this PR fixes with `Closes #123`, replacing `123` with the issue number. If there isn't an issue yet, open one first.
3. **Changes:** List the notable code or docs changes.
4. **Testing:** List the commands and manual checks you ran and their results. If you skipped a relevant check, explain why.
5. **Checklist:** Work through the checks. The AI box is optional; if you tick it, list the tools used.
6. **Release note:** Write what users will notice, as it would read in the changelog. Use one line per change; write `None` if the change isn't significant to users. Include any breaking change here as well as in Summary. Don't edit the changelog in your PR.

### Review and merge

Bring your branch up to date with `staging` and [check your change](./dev-environment.md#checks) before requesting review. Maintainers review as soon as they can, in order or by importance. Push fixes to the same branch so reviewers can follow the conversation. Approved PRs are squash-merged into `staging`. At release, the PR from `staging` to `main` uses a merge commit; see [Release process](./release-process.md#branches).
