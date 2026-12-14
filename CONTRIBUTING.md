# Contributing to Snaglet

Thank you for your interest in contributing! Snaglet is a new, open source AI app where people and agents work together in one workspace on your own computer. It's early, so there's room to shape where it goes, and every kind of contribution is welcome.

We'd love help with new ideas, UI/UX and design, search and RAG, agents and tools, Linux and Windows support, bug fixes, docs and testing. Really, any improvement anywhere is welcome.

Not sure where to start? Look for issues labeled [`good first issue`](https://github.com/snaglet-org/snaglet/labels/good%20first%20issue), or ask in [Discussions](https://github.com/snaglet-org/snaglet/discussions).

By taking part, you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md). By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

Contributors are credited in the release notes, with their name and pull request.

[Getting started](#getting-started) · [Conventions](#conventions) · [Issues, pull requests and discussions](#issues-pull-requests-and-discussions) · [Using AI and vibe coding](#using-ai-and-vibe-coding) · [Security](#security) · [Maintainers](#maintainers)

## Getting started

| Platform               | Status                         | Help wanted                                                                          |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------------------------ |
| macOS on Apple Silicon | Supported; the version we ship | Bug fixes and features                                                               |
| macOS on Intel         | Not supported yet              | Getting it to build and run                                                          |
| Windows x64            | Beta; not release-verified     | Improving [Windows support](docs/windows-development.md)                             |
| Linux                  | Not supported yet              | [Linux support](docs/linux-development.md) is a big goal; help is especially welcome |

Fork the repository, clone your fork and [branch from `staging`](docs/contributing.md#branches), never `main`. On macOS 14 or later on Apple Silicon, you need Node.js 22 or newer, pnpm through Corepack, and Apple's Command Line Tools (`xcode-select --install`). From your checkout:

```bash
corepack enable
pnpm install
pnpm dev
```

Open <http://localhost:3001>. For first-run details or help with setup, see [Development environment](docs/dev-environment.md).

## Conventions

- **Code:** Use strict TypeScript, no `any`, `getErrorMessage(err)` in catch blocks, `safeJsonParse` for untrusted JSON and path aliases across packages. See [Code conventions](docs/conventions.md).
- **PR titles and commits:** Use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`, with a lowercase, imperative subject, e.g. `fix(socket): release the run lock on abort`. Titles and branches use `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci` or `chore`. For a breaking change, add `!` before the colon (`refactor(threads)!: …`) and explain the impact in Summary and Release note. The title becomes the squash commit; commits on your branch need not follow this format.
- **Tests:** Test in proportion to the behavior you change. Create the rows and files your tests check; use [neutral fixtures](docs/conventions.md#test-fixtures) like `Test User` and `user@example.com`.
- **Comments:** Explain why, not what. Leave out history, dates and PR numbers. See [Comments](docs/conventions.md#comments).
- **Docs:** If your change affects how something works, update the doc that explains it (see the [docs index](docs/INDEX.md)). Write docs about how things work now, not what changed. Put what changed in your PR's Release note instead of editing the changelog.
- **Checks before you push:** Run `pnpm verify:changed` and `pnpm format:check`. See [Checks](docs/dev-environment.md#checks) for the full list.
- **Repo layout:** See [Architecture](docs/architecture.md#repository-layout) for the directory tree and [Where to start](docs/architecture.md#where-to-start) for where common changes go.

## Issues, pull requests and discussions

|                                                                   | Use it for                                                                                                                            | Details                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Discussions](https://github.com/snaglet-org/snaglet/discussions) | Feature ideas, polls, show and tell, or one-off topics. For a new feature or larger change, start here before opening an issue or PR. | [Discussion categories](docs/contributing.md#discussions)      |
| [Issues](https://github.com/snaglet-org/snaglet/issues)           | Bug reports, feature requests or anything else that needs tracking. Any open issue can be picked up.                                  | [Reporting and picking up issues](docs/contributing.md#issues) |
| [Pull requests](https://github.com/snaglet-org/snaglet/pulls)     | Code or docs changes. Link the issue the PR fixes and fill in the template, except for chore PRs.                                     | [Pull request rules](docs/contributing.md#pull-requests)       |

## Using AI and vibe coding

Snaglet is an AI app, so contributions made with coding agents are welcome, vibe coding included. We just want a person behind the work as much as possible.

### Build Snaglet with Snaglet

We encourage you to use Snaglet to work on Snaglet: let your agents help with your checkout of the repo. If you hit a bug along the way, open an issue.

### Say when AI did a lot of the work

For bigger changes, tick the optional AI box in the pull request template and list the tools you used. It tells us whether we're talking with a person or an agent. Small changes don't need it.

### Keep a human in the loop

- Try the change and run the checks before you submit it.
- Be ready to answer questions about it yourself.
- Pull request descriptions can be generated, but please write review replies and discussion comments in your own words. We value a person-to-person back and forth.
- If you share AI output in a comment, put it in a quote block and keep it short.
- Pull requests opened by an agent with nobody behind them will be closed.
- Agents working in the repo should follow [AGENTS.md](AGENTS.md).

### No slopware

Slopware is code that's generated and submitted without the author checking it. It often looks fine at first glance, but doesn't work, ignores how Snaglet already does things, or changes something nobody asked for. It takes seconds to generate and hours to review. Please refrain from submitting anything of that nature.

We may close these without review:

- Large, unfocused or untested pull requests.
- Issues or pull requests opened in bulk.
- Automated comments that claim many issues at once.

### AI in our reviews

We may use AI review bots. Their reviews are marked as AI, and a maintainer always makes the final call.

### Writing in another language

We encourage international contributions. Feel free to write in your native language and add an English translation underneath; using AI to translate is fine.

## Security

**Found a security problem?** Please don't open a public issue, discussion or pull request for it. Report it privately through a [GitHub security advisory](https://github.com/snaglet-org/snaglet/security/advisories/new). See [SECURITY.md](SECURITY.md) for what to include and what to expect.

- **Check it yourself first.** If an AI tool found the problem, confirm it's real before you report it.
- **Keep secrets out of issues.** Don't paste API keys, tokens, `.env` files or private data into issues, logs or screenshots.

## Maintainers

Snaglet is maintained by [@graciegould](https://github.com/graciegould).

Maintainers sort and label issues, approve CI runs on pull requests from forks, review and merge pull requests, and make releases. Changes merge into `staging` and go to `main` at each release; see [Release process](docs/release-process.md).

**Want to help maintain Snaglet?** It's a new project and we're always open to new maintainers. Email [info@snaglet.com](mailto:info@snaglet.com).

For anything else (other than security), ask in [Discussions](https://github.com/snaglet-org/snaglet/discussions) or on the issue you're working on.
