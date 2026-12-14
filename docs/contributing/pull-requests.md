# Pull requests

These rules are required for outside contributors, not suggestions. A PR that doesn’t meet them may be closed without review. Maintainers (people with write access) are exempt. Before you start, check the [issue](./issues.md#picking-up-an-issue) and [open PRs](https://github.com/snaglet-org/snaglet/pulls) for related work.

## Branches

Branch from `staging` and open your PR against `staging`, not `main`. Don't use `main` or `staging` as your source branch. Name it `<type>/<issue>-<short-description>`, for example `fix/123-release-run-lock`. Use lowercase letters, numbers, hyphens and slashes. See [Conventions](../../CONTRIBUTING.md#conventions) for the types and title format.

Chore PRs are maintenance with no user-facing change, such as version bumps, dependency updates or release prep. Chores still target `staging`. For the source branch, use `chore/<short-description>`, for example `chore/update-dependencies`. No issue, template or release note is required for a chore.

## Filling in the template

For every other PR, use the [PR template](../../.github/PULL_REQUEST_TEMPLATE.md). If you open the PR from the CLI, copy the template into the description. Keep only these sections, in this order:

1. **Summary:** Say what changed and why. For a breaking change, explain the impact and what users need to do differently.
2. **Closes:** Link the issue this PR fixes with `Closes #123`, replacing `123` with the issue number.
3. **Changes:** List the notable code or docs changes.
4. **Testing:** List the commands and manual checks you ran and their results. If you skipped a relevant check, explain why.
5. **Checklist:** Work through the checks. The AI box is optional; if you tick it, list the tools used.
6. **Release note:** Write what users will notice, as it would read in the changelog. Use one line per change; write `None` if the change isn't significant to users. Include any breaking change here as well as in Summary. Don't edit the changelog in your PR.

## Review and merge

Bring your branch up to date with `staging` and [check your change](../dev-environment.md#checks) before requesting review. Maintainers review as soon as they can, in order or by importance. Push fixes to the same branch so reviewers can follow the conversation. Approved PRs are squash-merged into `staging`. At release, the PR from `staging` to `main` uses a merge commit; see [Release process](../release-process.md#branches).
