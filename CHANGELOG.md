# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and version
numbers follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Completed helpers wake an idle orchestrator in a parallel group thread while peers are still running.

## [1.0.1] - 2026-12-01

A security fix for shell command rules, table links, a simpler first run and smaller agent
requests.

### Security

- A shell deny rule applies to every command in a line. A rule such as `shell(rm -r:*)` was
  checked only against the start of the line, so a chained command, `sudo`, a full path, another
  flag order or an `sh -c` script got past it.

### Added

- Right-click a web link in a doc and pick **Open link** to open it in your browser.
- A table's id, `table-*`, becomes a link wherever a doc or thread id does: typed, pasted or
  written as a link. Links in the `(table:table-*)` form keep working.
- An [Uninstall](docs/uninstall.md) page, and a flow chart in [Tools](docs/tools.md) of how a shell
  command is allowed or denied.

### Changed

- First-run setup with Patty is a conversation with five optional questions, not a long
  worksheet. This applies to new workspaces; docs you have edited are left alone.
- Each agent request sends 12 tool definitions instead of 27, which makes requests smaller.
  The other 15 built-in tools, such as `thread`, `subagent` and `calendar`, are named in the
  system prompt and called through `action`; they show as **On demand** under **Tools**.
- Voice mode is marked as early beta.

### Fixed

- Renaming or creating two tables with the same name at the same moment gives the second one
  a "name already exists" message, not a database error.

### Upgrading

- This release updates the database. Snaglet backs it up first, and a database opened by 1.0.1
  cannot be opened by 1.0.0.

## [1.0.0] - 2026-11-18

First release of Snaglet: a desktop app where you and a team of AI agents share one workspace,
kept in a PostgreSQL database that Snaglet runs on your machine. macOS 14 or later on Apple Silicon
only; Windows and Linux support are still in progress.

- Threads with one or more agents: routing and @mentions, direct messages between agents,
  helper subagents, and approval before risky tool calls.
- Markdown docs with saved versions, and your own tables with grid and board views, relations
  and repeating dates.
- A calendar with events, table dates and reminders; automations that wake an agent on a
  schedule; hooks that run TypeScript scripts on workspace events.
- Keyword and semantic search with a local embedding model, including linked project folders.
- Model providers picked per agent, hosted or local (Ollama, LM Studio), with credentials
  encrypted at rest.
- Snaglet as an MCP server for Claude Code, Cursor and other MCP clients.
- A managed PostgreSQL 17 database with pgvector, snapshots and restore.
