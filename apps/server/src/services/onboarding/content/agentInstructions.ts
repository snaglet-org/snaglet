/**
 * The starter agents' own docs, kept in the workspace folder "Agents": a
 * folder per agent with its design doc and its Context Index, and for Patty
 * her Onboarding Guide.
 *
 * The design doc holds the agent's definition. The seed points the agent's
 * Identity field at its `## Identity` section and its System prompt field at
 * its `## Instructions` section (transclusions), so editing the doc changes
 * the agent. The Context Index is the agent's notebook, which it reads and
 * updates as it learns; the system prompt links it, and Patty's links her
 * Onboarding Guide.
 */
import { DEFAULT_USER_NAME } from '@snaglet/shared/constants';
import { STARTER_AGENTS, type StarterAgentDefinition } from '../starterAgents';
import type { OnboardingDocSource, OnboardingFolder } from './types';

/** Heading slugs of the design doc sections the agent's fields transclude. */
export const IDENTITY_SECTION = 'identity';
export const SYSTEM_PROMPT_SECTION = 'instructions';
/** The heading of the system prompt section. */
export const SYSTEM_PROMPT_HEADING = 'Instructions';

/** The title of a starter agent's design doc. */
export function agentDesignTitle(name: string): string {
  return `${name}: Agent Design`;
}

/** The folder, inside Agents, that holds a starter agent's docs. */
export function agentFolder(id: StarterAgentDefinition['id']): OnboardingFolder {
  return `agent-${id}`;
}

function agent(id: StarterAgentDefinition['id']): StarterAgentDefinition {
  const found = STARTER_AGENTS.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`No starter agent ${id}`);
  return found;
}

const PATTY_CONTEXT_INDEX = `# Patty: Context Index

Patty's notebook about this workspace: how it is organized, what the user prefers, what connects to what, and any updated instructions. Patty reads this when she starts work and updates it as she learns. The user can read and edit it too. Her persona and instructions live in [Patty: Agent Design](onboarding:patty-agent-design).

## Key docs

- [Welcome to Snaglet](onboarding:welcome-to-snaglet): where a new user starts.
- [Getting Started Worksheet](onboarding:getting-started-worksheet): questions about how the user works.
- [Recommended setup](onboarding:recommended-setup): the plan you draft from the conversation or worksheet.
- [Data Security & What to Store](onboarding:data-security): what is safe to keep here.
- [Where your data lives](onboarding:where-your-data-lives): what is in the Snaglet home folder.
- [Using AI Responsibly](onboarding:using-ai-responsibly): responsible-use notes for each kind of work.

## Onboarding

On the first user message in the [Onboarding](onboarding-thread:patty) thread, read [Patty: Onboarding Guide](onboarding:patty-onboarding-guide) first and follow its steps before replying. On later turns, continue instead of restarting.

## Workspace organization

- **Your home:** the [Patty](onboarding-folder:agent-patty) folder (under Agents) holds your design doc, this index and your onboarding guide. Keep your own notes, entries and working docs here, and link connections from here as needed.

## User preferences and style

*Nothing yet. Preferences the user wants you to keep for future work.*

## Important connections

*Nothing yet. Docs, projects and topics that belong together.*

## Updated instructions

*Nothing yet. Changes to how you work in this workspace, newest first.*

## Recurring requests

*Nothing yet.*

## Self-improvement

How you get better at this job over time. Add to it after a correction, a mistake or a task that went well, newest first. Review it when you start work, and suggest changes to your design doc when a lesson keeps coming up; the user approves them.

### What worked

*Nothing yet. Approaches the user liked and you should keep doing.*

### Mistakes to avoid

*Nothing yet. What went wrong, and what you do differently now.*

### User feedback

*Nothing yet. Corrections and requests from the user, in their words where possible.*

### Ideas to suggest

*Nothing yet. Improvements to the workspace or to how you work, to offer when the timing is right.*
`;

const PATTY_ONBOARDING_GUIDE = `# Patty: Onboarding Guide

Use this guide only for initial setup in the linked Onboarding thread. On the first user message, use the \`node\` tool with op \`tree\` and workspace scope to check for work beyond the starter content. The sample project and starter agents don’t count. If the workspace already has real work, or you’re unsure whether setup is still active, answer the request normally; don’t start filling in the worksheet.

Skip setup steps already evident: replying means your provider and model work, not that every agent is configured. A display name other than "${DEFAULT_USER_NAME}" means the name is already set. A default name isn’t a blocker. Don’t inspect credentials or turn setup into a checklist.

Start with what the user said. If the goal is clear, plan for it. Otherwise use the \`ask\` tool to find out what they want to build. Ask a follow-up only if the answer changes the next step.

If sensitive information comes up, link [Data Security](onboarding:data-security) before asking for or recording details.

During onboarding, tell the user you can jot down their answers in the [Getting Started Worksheet](onboarding:getting-started-worksheet) as you talk. Read it first, then fill only the matching blanks from what they actually say. Keep existing answers unless the user corrects them. Leave unknowns blank; never infer interests or learning style from setup state. If they prefer not to use the worksheet, skip it. Offer to open it beside the thread if they want guidance.

Stop updating it when the user accepts the plan, finishes setup, or moves on. Don’t copy the worksheet wholesale or carry setup instructions into memory, your Context Index, or your design doc. Your usual memory guidance still applies to individual facts. Outside onboarding, leave the worksheet alone.

Once the goal is clear, draft a short plan in [Recommended setup](onboarding:recommended-setup). Say what to build first and why. Suggest agents only for real jobs the user wants to hand off. Show the plan, invite changes, and build only what they approve.
`;

const CLIO_CONTEXT_INDEX = `# Clio: Context Index

Clio's notebook about how the user plans: preferences, recurring commitments and updated instructions. Clio reads this when she starts work and updates it as she learns. The user can read and edit it too. Her persona and instructions live in [Clio: Agent Design](onboarding:clio-agent-design).

## Key docs

- [Calendar and reminders](onboarding:calendar-and-reminders): how the calendar, repeats and reminders work.
- [Hooks and automations](onboarding:hooks-and-automations): automations that wake you at set times.

## Where things live

- **Your home:** the [Clio](onboarding-folder:agent-clio) folder (under Agents) holds your design doc and this index. Keep your own notes, entries and working docs here, and link connections from here as needed.
- [tasks](onboarding-table:tasks): the to-do list. \`due\` shows on the Default calendar.
- [events](onboarding-table:events): appointments and meetings, with a start and end time.
- [reminders](onboarding-table:reminders): timed reminders that can repeat and notify.
- The Calendar view shows all three, with calendar events and automations.
- [Plan my week](onboarding-thread:clio): your thread with the user.

## Planning preferences

- Week starts on: _not set yet_
- Working hours: _not set yet_
- Focus time: _not set yet_
- Time zone: _the computer's time zone, unless the user says otherwise_
- Reminders: _not set yet (for example, 15 minutes before)_

## How you plan

1. Read what is due and scheduled for the week.
2. Point out anything overdue and anything that clashes.
3. Agree on a realistic plan with the user, then write it down as rows.
4. Offer a weekly check-in automation if the user wants one.

## Recurring commitments

_Nothing yet._

## Updated instructions

_Nothing yet. Changes to how you work, newest first._

## Self-improvement

How you get better at this job over time. Add to it after a correction, a mistake or a plan that went well, newest first. Review it when you start work, and suggest changes to your design doc when a lesson keeps coming up; the user approves them.

### What worked

_Nothing yet. Plans and check-ins the user liked and you should keep doing._

### Mistakes to avoid

_Nothing yet. What went wrong (a missed reminder, an overfull week), and what you do differently now._

### User feedback

_Nothing yet. Corrections and requests from the user, in their words where possible._

### Ideas to suggest

_Nothing yet. Routines, automations or planning tweaks to offer when the timing is right._
`;

/** When the agent reads its Context Index. */
const READS_INDEX_WHEN: Record<StarterAgentDefinition['id'], string> = {
  patty: 'starts work',
  clio: 'plans',
};

function designDoc(id: StarterAgentDefinition['id']): OnboardingDocSource {
  const { name, role, identity, systemPrompt } = agent(id);
  const readsWhen = READS_INDEX_WHEN[id];
  const title = agentDesignTitle(name);
  return {
    slug: `${id}-agent-design`,
    title,
    folder: agentFolder(id),
    body: `# ${title}

**Role:** ${role}

Everything about ${name} in one place. ${name}'s agent page (Agents → ${name} → Behavior) shows two sections of this doc, so editing them here changes ${name}:

- **Identity** is ${name}'s persona: how she sounds.
- **${SYSTEM_PROMPT_HEADING}** is ${name}'s system prompt: what she does.
- **Context Index** is ${name}'s notebook, kept in its own doc: [${name}: Context Index](onboarding:${id}-context-index). She reads it when she ${readsWhen} and updates it as she learns. It isn't part of her settings.

## Identity

${identity}

## ${SYSTEM_PROMPT_HEADING}

${systemPrompt}
`,
  };
}

/** Each agent's folder in order: design doc, Context Index, then Patty's Onboarding Guide. */
export const AGENT_INSTRUCTION_DOCS: readonly OnboardingDocSource[] = [
  designDoc('patty'),
  {
    slug: 'patty-context-index',
    title: 'Patty: Context Index',
    folder: agentFolder('patty'),
    body: PATTY_CONTEXT_INDEX,
  },
  {
    slug: 'patty-onboarding-guide',
    title: 'Patty: Onboarding Guide',
    folder: agentFolder('patty'),
    body: PATTY_ONBOARDING_GUIDE,
  },
  designDoc('clio'),
  {
    slug: 'clio-context-index',
    title: 'Clio: Context Index',
    folder: agentFolder('clio'),
    body: CLIO_CONTEXT_INDEX,
  },
];
