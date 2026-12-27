# Frequently asked questions

Snaglet is a local first desktop workspace where people and AI agents share threads, docs, tables and a calendar. This FAQ covers common questions, support reporting and first troubleshooting checks.

## Is Snaglet local first?

Yes. The workspace is designed around local data and local agent work. Check the README and privacy notes for the current details on storage, providers and network access.

## Which tools do I need to run it from source?

Use the Node version in `.nvmrc` and the package manager settings in `package.json`. The repository uses a pnpm workspace, so install dependencies from the repository root.

## Where should configuration go?

Start from `.env.example` and keep real keys in a local environment file that is not committed. Never paste provider keys into issues or pull requests.

## How do I get support?

Search existing issues first. Include your operating system, Snaglet version or commit, the workspace feature involved, the steps to reproduce, and the exact error text. Remove private thread content, document text and calendar details before posting.

## Where do I report a security problem?

Follow `SECURITY.md` instead of posting exploit details in a public issue.

## Troubleshooting

### The app does not start from source

Confirm the Node version matches `.nvmrc`, reinstall workspace dependencies from the root, and check the first error in the terminal rather than the last repeated warning.

### An agent does not respond

Check the configured provider, model name, local key and network access. Try a short thread with no attachments to separate provider failures from workspace data problems.

### Threads, docs or tables do not load

Restart the app, note whether the problem affects one workspace or every workspace, and avoid deleting local data until you have a backup. Include the feature name and any error shown in the interface.

### Calendar items appear at the wrong time

Check the operating system time zone, the calendar time zone setting, and whether the event was created as an all day event. Include the expected and displayed times in your report.

### Tests fail locally

Run the failing test file on its own first, confirm dependencies are current for the branch, and include the command and first failure in your report.
