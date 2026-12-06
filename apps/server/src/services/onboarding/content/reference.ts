import type { OnboardingDocSource } from './types';

/** Reference docs inside the Onboarding folder, in sidebar order. */
export const REFERENCE_DOCS: readonly OnboardingDocSource[] = [
  {
    slug: 'using-ai-and-privacy',
    title: 'Using AI & Privacy',
    folder: 'onboarding',
    body: `# Using AI & Privacy

Snaglet keeps your workspace on your computer, while your agents send context to whichever model provider you connect. Keep these ground rules in mind.

## What stays local vs what leaves your Mac

- **Stored locally:** All docs, threads, messages, tables, memories, images, and backups stay in [Where your data lives](onboarding:where-your-data-lives) (\`~/.snaglet\`). Snaglet has no account, no Snaglet cloud, and no telemetry. Keys you enter in provider or MCP settings are encrypted at rest.
- **Sent outside when you use hosted tools:** Messages and context read by an agent go to that agent's model provider (local models keep them on your Mac). Web searches, browser pages, and external MCP servers also talk to the services they connect to.

## What to keep out

- Passwords, API keys, and tokens in docs, tables, or messages — agents read them as plain text. Keep secrets in a password manager.
- Government IDs, bank or card numbers, raw financial statements, and identifying medical records.
- Other people's private details or records unless you have permission and your provider setup fits the rules that apply.

## Checking agent work

- **Verify important facts:** Agents can invent quotes, citations, and numbers. Check primary sources before publishing or relying on them.
- **Don't treat AI as a doctor, lawyer, or financial advisor:** Agents can help organize notes and prepare questions, not replace a licensed professional.
- **Treat outside content as untrusted:** Web pages, search snippets, and external MCP results are marked untrusted to guard against prompt injection — review before acting on them.

**Ask Patty:** "What should I avoid storing in Snaglet?"
`,
  },
  {
    slug: 'where-your-data-lives',
    title: 'Where your data lives',
    folder: 'onboarding',
    body: `# Where your data lives

Everything Snaglet stores is in one folder, the Snaglet home: \`~/.snaglet\` for the app. Its name starts with a dot, so Finder hides it. To open it, choose **Go → Go to Folder…** in Finder and type \`~/.snaglet\`.

## What is inside

| Item | What it holds |
| --- | --- |
| \`postgres\` | The database: docs, threads, messages, tables, memories, agents and settings |
| \`backups\` | Snapshots of the database |
| \`images\` | Images you add and pictures agents take |
| \`skills\` | Your skills, one folder each |
| \`hooks\` | Your hooks, one folder each |
| \`tools\` | Your custom tools |
| \`projects\` | One shortcut per project to the folder it links |
| \`models\` | Downloaded models for search and voice |
| \`logs\` | Logs, including \`server.log\` |
| \`credential.key\` | The key that encrypts your saved provider and MCP credentials |
| \`pg-password\` and the other \`pg-…-password\` files | Passwords for the database |
| Everything else | Files Snaglet manages for itself |

## Leave these alone

- Don't edit or move anything in \`postgres\` while Snaglet runs.
- Never delete \`credential.key\`: saved credentials can't be read without it.

## Back it up and move it

- Create and restore snapshots in **Settings → Backups** (keep \`credential.key\` with any copy).
- **Settings → Local storage** moves the Snaglet home (\`~/.snaglet.json\` records where it is).
- Folders you link to projects stay where they are.
- Don't keep the Snaglet home in a cloud-sync folder: syncing a running database can damage it.
- What agents send to hosted model providers leaves your Mac; see [Using AI & Privacy](onboarding:using-ai-and-privacy).

**Ask Patty:** "What is in my Snaglet home folder?"
`,
  },
  {
    slug: 'keyboard-shortcuts',
    title: 'Keyboard Shortcuts',
    folder: 'onboarding',
    body: `# Keyboard Shortcuts

On Windows and Linux, use Ctrl for Cmd and Alt for Option.

## Getting around panes

Each pane keeps its own history of the places you opened in it. These keys act on the focused pane: the one you last clicked or moved to.

| Shortcut | What it does in the focused pane |
| --- | --- |
| **Cmd+[** / **Cmd+]** | Back / forward, also while you type |
| **Cmd+Y** | Open Recently visited (not while typing: there Cmd+Y is redo) |
| **Cmd+Up** | Open the folder or project holding the item (not while typing) |
| **Cmd+Option+Left/Right/Up/Down** | Move to the pane on that side; focus returns to where it was in it |
| **Ctrl+Tab** / **Ctrl+Shift+Tab** | Move to the next / previous pane |

In **Recently visited**: **Up** and **Down** (or **Home** and **End**) move, **Enter** opens the place in this pane, **Cmd+Enter** or Cmd-click opens it in a new pane beside this one, **1** to **9** open that row, typing a name jumps to it, and **Esc** closes the menu and puts you back where you were.

## Create

| Shortcut | What it does |
| --- | --- |
| **Cmd+Shift+D** | Create a doc and open it (works while you type, too) |
| **Cmd+Shift+C** | Create a container and open it |
| **Cmd+Shift+T** | Start a thread: pick its agents, then it opens |

All three are made at the workspace level, outside any project. In a browser tab, where the browser keeps some of these keys, use **Ctrl** instead of **Cmd**.

## Search and find

| Shortcut | What it does |
| --- | --- |
| **Cmd+K** | Search everything |
| **Cmd+F** | Find in the open doc or thread. In a doc it can also replace; in a table it jumps to the table's search box |

In **Cmd+K**, type a prefix to narrow the search: \`doc:\`, \`thread:\`, \`message:\`, \`table:\`, \`entry:\` (table rows), \`agent:\`, \`memory:\`, \`tool:\`, \`image:\`, \`container:\` or \`project:\`, \`summary:\` (thread summaries), and \`file:\` or \`folder:\` (linked project folders).

## App

| Shortcut | What it does |
| --- | --- |
| **Cmd+R** | Reload the interface, the same as **Reload UI** in the status bar. Your data and running work are untouched |
| **Cmd+B** | Show or hide the sidebar (not while typing) |
| **Cmd+=** / **Cmd+-** | Zoom in / out |
| **Cmd+0** | Reset zoom to 100% |

## Docs

| Shortcut | Turns the selection into |
| --- | --- |
| **Cmd+Option+0** | Text |
| **Cmd+Option+1** to **3** | Heading 1 to 3 |
| **Cmd+Shift+8** | Bullet list |
| **Cmd+Shift+7** | Numbered list |
| **Cmd+Shift+9** | Task list |
| **Cmd+Shift+B** | Quote |
| **Cmd+Option+C** | Code block |
| **Cmd+B** | Bold |
| **Cmd+I** | Italic |
| **Cmd+Shift+S** | Strikethrough |
| **Cmd+E** | Inline code |

| Shortcut | What it does |
| --- | --- |
| **Shift+Enter** | Start a new line inside the same paragraph |
| **Backspace** or **Cmd+Z** | Right after Snaglet formats what you typed: undo the formatting, keep your text |
| **/** | Block commands |
| **@** | Link a doc, thread, table, row, agent or file |

## Tables

| Shortcut | What it does |
| --- | --- |
| **Cmd+Shift+N** | Add a row |
| **Cmd+C**, then **Cmd+V** | Duplicate the checked rows |
| **Cmd+Z** / **Cmd+Shift+Z** | Undo / redo your table changes |
| **Escape** | Undo the edit in the cell you are changing |

## Calendar

| Shortcut | What it does |
| --- | --- |
| **Cmd+Z** | Undo your last change while the Calendar is active |
| **Cmd+scroll** or pinch | Zoom in and out in Week and Day views |

## Images

| Shortcut | What it does |
| --- | --- |
| **F2** | Rename the image selected in the Workspace tree |

**Ask Patty:** "Which shortcuts should I learn first?"
`,
  },
  {
    slug: 'contributing',
    title: 'Contributing',
    folder: 'onboarding',
    body: `# Contributing

Snaglet is open source. Bug reports, ideas and code are all welcome.

## Report a bug

Open an issue on [the issue tracker](https://github.com/snaglet-org/snaglet/issues). It helps to include:

- your macOS version and your Snaglet version (**Settings → Updates** shows it)
- the steps that cause the problem
- what you expected, and what happened instead
- the relevant lines of \`logs/server.log\` in your Snaglet home (\`~/.snaglet\` for the app)

Check the log for anything private before you paste it.

## Suggest an idea

Open an issue on [the issue tracker](https://github.com/snaglet-org/snaglet/issues) and describe what you are trying to do. A real example of the work you want to get done is more useful than a feature name.

## Contribute code or docs

The source is at [github.com/snaglet-org/snaglet](https://github.com/snaglet-org/snaglet). Read [CONTRIBUTING.md](https://github.com/snaglet-org/snaglet/blob/main/CONTRIBUTING.md) first: it covers setup, the checks to run and how to open a pull request.

## Report a security problem

Do not open a public issue. Follow [SECURITY.md](https://github.com/snaglet-org/snaglet/blob/main/SECURITY.md).

**Ask Patty:** "How do I report a bug in Snaglet?"
`,
  },
];
