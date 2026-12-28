# Changelog

Release highlights and counts. The reports for 1.0.1–1.0.3 were written after those tags, so their links open the backfilled files here.

## [Unreleased]

## [1.0.4] - 2026-12-27

- PRs: 44
- Contributors: 10
- New contributors: 8
- Lines added: 17,060
- Lines deleted: 7,781
- Files changed: 569

### Added

- **Web search:** Claude, OpenAI, Codex and Gemini agents can search the web through their own provider and link their sources. Turn it off for any agent under Capabilities.
- **Memory keys:** agents can rename a memory without losing its history, or delete one by its key.
- **Memory projects:** recalled memories show the agent which project they belong to.
- **Doc sections:** preview a document's sections from the left margin and click a marker to copy a link.
- **Line numbers:** selecting text shows its Markdown line range, and **123** keeps line numbers visible.
- **Theme colors:** choose separate colors for files and folders.
- **Models:** GPT-6.3 Astra is in the built-in list for OpenAI and Codex.
- **Project details:** agents can read a container's or project's properties, such as its linked folder.

### Changed

- **Built-in web search tool removed:** use provider web search, or connect a search MCP server such as Firecrawl.
- **Removed projects:** agents no longer automatically recall memories from archived or deleted projects. You can still search for them.
- **Safer saves:** saving, moving or renaming a memory onto a key already in use no longer overwrites or duplicates it without asking the agent.
- **Remembered preferences:** agents follow preferences and decisions they remember without asking again, and check facts that may have changed.
- **Code blocks:** the language and Copy button show while you edit docs and messages.
- **Theme:** agent cursors, blush, confetti and tears follow your theme colors.
- **Integrations:** tool descriptions start with a plain summary, and the provider icon is gone from the detail header.
- **Thread tool:** it no longer accepts `max_agent_dispatches`, which had no effect.
- **Developers:** Node.js 22.18 or newer is required.

### Fixed

- **Wipe everything:** it keeps the Home page and a working user, and Home comes back if an earlier wipe removed it.
- **Deleted threads:** archiving or deleting a thread keeps the memories agents formed in it. Memories already archived with a thread are restored.
- **New memories:** agents with only a few memories can recall one they just saved when its words clearly match.
- **Repeated memories:** agents aren't given a memory that is already in the conversation.
- **Compaction:** facts are no longer skipped because another project uses the same key.
- **Claude threads:** they no longer fail after an earlier Gemini turn searched the web and called a tool.
- **Model list:** agents asked for a provider's models see your custom ones, without models you haven't set up.
- **Retired models:** old Codex and Anthropic models are gone from the model list.
- **File edits:** new text containing `$&` or `$$` is no longer garbled.
- **Folder indexing:** it no longer fails when two passes reach the same new file at once.
- **Trimmed threads:** outdated summaries no longer show up in search.
- **Tables in docs:** the expand and × buttons sit above the table, clear of the last column heading.
- **Run time limit:** the number box is normal size, with its unit picker on the same line.
- **API:** updating a thread with an unknown field returns an error that names it.

Full details and credits: [1.0.4](https://github.com/snaglet-org/snaglet/blob/v1.0.4/release-notes/1.0.4.md)

## [1.0.3] - 2026-12-10

- PRs: 32
- Contributors: 10
- New contributors: 9
- Lines added: 6,016
- Lines deleted: 11,643
- Files changed: 447

Copy code from Markdown, talk to each agent in its home thread, and compact its context from its avatar. Group threads wake idle agents when a helper finishes.

Full details and credits: [1.0.3](release-notes/1.0.3.md)

## [1.0.2] - 2026-12-06

- PRs: 28
- Contributors: 1
- New contributors: 0
- Lines added: 24,662
- Lines deleted: 24,678
- Files changed: 856

Preview files from chat, manage agents from the thread composer, and choose which project folders to index. Long threads use less memory and benefit from better prompt caching.

Full details and credits: [1.0.2](release-notes/1.0.2.md)

## [1.0.1] - 2026-12-01

- PRs: 15
- Contributors: 1
- New contributors: 0
- Lines added: 9,440
- Lines deleted: 1,979
- Files changed: 293

Check for in-app updates, open web links from docs, and get started with five optional questions from Patty. Shell deny rules now cover every command in a line.

Full details and credits: [1.0.1](release-notes/1.0.1.md)

## [1.0.0] - 2026-11-18

First public release of Snaglet, for macOS 14 or later on Apple Silicon: a desktop app where you and a team of AI agents share one workspace on your own computer.
