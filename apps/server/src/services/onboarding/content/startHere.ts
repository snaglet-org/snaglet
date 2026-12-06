import type { OnboardingDocSource } from './types';

/** Opening guide at the top of the Onboarding folder. */
export const START_HERE_DOCS: readonly OnboardingDocSource[] = [
  {
    slug: 'welcome-to-snaglet',
    title: 'Welcome to Snaglet',
    folder: 'onboarding',
    body: `# Welcome to Snaglet

Snaglet is a desktop workspace where you and AI agents share docs, threads, tables, calendars, and local project folders. Everything lives in a database on your computer.

## First three steps

1. **Connect a model provider** in **Settings → Get started** and choose a model for [Patty](patty) and [Clio](clio).
2. **Tell [Patty](patty) what you want to work on** in [Onboarding](onboarding-thread:patty). She can set up your first project, table, or specialist agent with you.
3. **Plan your week with [Clio](clio)** in [Plan my week](onboarding-thread:clio) for tasks, events, reminders, and recurring check-ins.

## What is in this workspace

- [Features](onboarding:features): a single-page overview of everything Snaglet does.
- [Using AI & Privacy](onboarding:using-ai-and-privacy): what stays on your Mac, what goes to providers, and checking AI output.
- [Where your data lives](onboarding:where-your-data-lives): what lives in \`~/.snaglet\`.
- [Keyboard Shortcuts](onboarding:keyboard-shortcuts) and [Contributing](onboarding:contributing).
- [My First Project (Sample)](onboarding-folder:sample-project): an example project with docs and its own task table — edit it or delete it anytime.
- [ideas](onboarding-table:ideas): a starter table for quick ideas.

Press **Cmd+K** anytime to search everything by keyword or meaning.

**Ask Patty:** "What should I set up first?"
`,
  },
];
