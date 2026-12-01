import type { OnboardingDocSource } from './types';

/** The "Start here" folder inside the Onboarding folder, in sidebar order. */
export const START_HERE_DOCS: readonly OnboardingDocSource[] = [
  {
    slug: 'welcome-to-snaglet',
    title: 'Welcome to Snaglet',
    folder: 'start',
    body: `# Welcome to Snaglet

Snaglet is a desktop workspace where you and AI agents work together. You share docs, threads and tables, plan on a calendar, and search everything by meaning. It all lives in a database on your computer.

## Your first steps (all optional)

- [ ] **Set your name.** Step 1 of **Get started**, or click your name at the top of **Home**.
- [ ] **Connect a provider.** Open **Settings** in the activity bar on the far left, then **Get started**. Choose how your agents run: a subscription you already have, an API key, or models on this Mac.
- [ ] **Choose a model for [Patty](patty) and [Clio](clio).** In **Get started**, step 3 suggests a model; click **Use for Patty and Clio**, or pick another. To give one of them its own model, open its page from the **Agents** view, go to the **Overview** tab and choose under **Model**.
- [ ] **Say hello to [Patty](patty).** Open the [Onboarding](onboarding-thread:patty) thread and send her a message, or pick one of the suggestions. Patty finds things, keeps your workspace organized and helps you set up.
- [ ] **Meet [Clio](clio) (optional).** She is your planner: calendar, reminders, tasks and your week. Open [Plan my week](onboarding-thread:clio) and ask her something.
- [ ] **Want a starting point?** Try the [Getting Started Worksheet](onboarding:getting-started-worksheet), or talk to Patty directly. Either way, she can draft your [Recommended setup](onboarding:recommended-setup).
- [ ] **Create your first doc, thread and table.** Use the **+** at the top of the Workspace sidebar, or use the hotkeys: **Cmd+Shift+D** creates a doc and **Cmd+Shift+T** starts a thread. See [Keyboard Shortcuts](onboarding:keyboard-shortcuts) for more.
- [ ] **Try the [ideas](onboarding-table:ideas) table.** Add your first idea.
- [ ] **Look around [My First Project (Sample)](onboarding-folder:sample-project).** It shows how a project keeps its docs and its own task table together. Edit it, or delete it when you are done.
- [ ] **Set instructions for every agent.** Open **Home**, find **Instructions for all agents**, and write what every agent should know, such as "Keep answers short." Snaglet adds it to every agent's instructions, in every thread.

## Where things are

The [Onboarding](onboarding-folder:onboarding) folder, under **Docs & context** in the sidebar, has four folders:

- [Start here](onboarding-folder:start): this page, the worksheet and your recommended setup.
- [Features](onboarding-folder:features): a short guide to each feature, from threads, docs and tables to automations, tools and backups. Its first page lists them all.
- [Reference](onboarding-folder:reference): [Using AI Responsibly](onboarding-folder:responsible-ai), a folder of notes on using AI well for each kind of work; data security; where your data lives; how to report a bug or contribute; and [Keyboard Shortcuts](onboarding:keyboard-shortcuts).
- [etc](onboarding-folder:etc): odds and ends, such as The Em Dash Propaganda.

## Getting help

Ask Patty in the [Onboarding](onboarding-thread:patty) thread. She can look things up in these docs and anywhere in your workspace. To find something yourself, press **Cmd+K** and type a few words.

**Ask Patty:** "What should I set up first?"
`,
  },
  {
    slug: 'getting-started-worksheet',
    title: 'Getting Started Worksheet',
    folder: 'start',
    body: `# Getting Started Worksheet

Answer in your own words or talk to Patty. During onboarding she can fill in blanks from what you share. Skip any question, or tell her to leave the worksheet alone.

Patty reads your answers using her configured model. If it is hosted, they go to that provider. See [Data Security](onboarding:data-security).

## 1. Tell me a bit about your goals and interests.

**My answer:**

## 2. What’s one thing you’d like help with first?

**My answer:**

## 3. When you’re learning something new, what helps?

**My answer:**

## 4. What kind of team do you need to meet your goals?

If you’re not sure who you need, just describe the work you’d like help with.

**My answer:**

## 5. Anything else I should know?

**My answer:**
`,
  },
  {
    slug: 'recommended-setup',
    title: 'Recommended setup',
    folder: 'start',
    body: `# Recommended setup

Patty drafts this plan with you. A conversation or a few worksheet answers are enough.

## Goal

*What do you want to build?*

## First step

*What should we make first, who will do what, and how will it help?*

Tell Patty what to change or which part to build.
`,
  },
];
