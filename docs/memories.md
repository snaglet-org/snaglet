# Memories

A memory is a short, lasting fact an agent saves and recalls later. Each agent has its own store,
which teammates can't read. Knowledge to share belongs in a doc.

## Using it

- On every wake, Snaglet hands the agent up to five memories that match the incoming message. It
  skips a memory the agent already has in front of it in the conversation.
- Facts about you that an agent picks up at compaction are saved straight away, in any thread where
  you are the only person who has written. Patty looks for useful
  facts about how you work in any conversation, not just onboarding. If she spots a connection you
  haven’t confirmed, she should check with you before treating it as fact.
- Agent page → **Memories** lists every memory the agent holds, newest first, with its thread.
- An agent's avatar above the composer → **Memories** lists what it remembered in this thread,
  with facts about you marked **About you**. **Export all memories** saves all of the agent's
  memories as a Markdown file.
- Deleting a memory (its trash button) can't be undone.
- A memory outlives its thread. Archiving a thread leaves its memories active, and deleting a thread
  keeps them, unless you choose to delete them with the thread or clear them with its history.
- A memory can be associated with a project or be global to the whole workspace. A memory saved in
  a project thread goes with that project unless the agent saves it as global (preferences, facts
  about you, general lessons) or under another project. It comes back in its project (and the
  projects nested with it); a global one comes back everywhere. Moving or deleting its thread
  doesn't move it.
- Archiving or deleting a project keeps its memories but stops agents recalling them, in every
  thread. They don't become global. An agent's search and browse still show them, marked with the project's
  name: "from removed project Travel (archived)", or "(deleted)" once it is gone. A memory whose
  project was deleted before names were kept reads "from a removed project". Restoring the project
  brings them back, and an agent can move one to another project or make it global.

### Summaries and compaction

Long threads are folded: older turns become a summary so the model can keep going.

- An agent's avatar above the composer: **Summaries** is a timeline of its summaries in the thread,
  newest first, and **Open full summary** shows one whole. **Compact** folds right away: the
  agent's next turn starts from the new summary, and memories are saved from the folded turns.
- The **Summary model** (agent page **Overview**, or per thread on the agent's avatar) writes summaries. By
  default the agent's own model does.
- An agent new to a thread sees only the newest history that fits 30% of its context window, never
  a summary of what it missed.
- If the summary model can't run, Snaglet never switches models. It stops the run, names the model
  and reason in the chat, and blocks the thread until a working summary model is set (a different
  one, if it failed). `[summary model restored · …]` means the thread works again.

## How it's built

Paths are relative to `apps/server/src/services/` unless they start with `apps/`.

- Table `memories`: owner is exactly one of `agent_id` or `member_id` (a fact about a person);
  `status` is `active` or `proposed`; optional `project_id` is the project container it's
  associated with (`NULL` is workspace-wide), defaulting to the thread's project on save.
  `project_removed_at` is set by database triggers when that project is archived or deleted and
  cleared when it is restored; deleting the project also sets `project_id` to `NULL`, so a flagged
  row with no project is a deleted project's memory, never a workspace-wide one. Recall and the
  near-duplicate check skip flagged rows; the `memory` tool's search and browse, and workspace
  search, include and label them. `project_name` holds that project's name, set and cleared with the flag; deleting
  the project keeps it, and renaming an archived project renames it there too. Setting `project_id`
  through `Memories.update` clears both. `source_thread_id` is provenance only, set to `NULL` when
  the thread is deleted (the memory stays). Compaction extraction files `user` and `agent` kinds
  workspace-wide. Vectors live in `embeddings`. Summaries and compactions are `thread_summaries`
  rows.
- `MemoryService.ts`, `apps/server/src/domains/memories/memories.routes.ts`, and the `memory` tool
  (`ToolService/tools/workspace/memory/memory/`). Creating with a key this owner already uses returns
  the existing memory, its ID and location (`status: 'key_conflict'`), even across projects or after
  project removal. Only `update` changes the original. Use its ID to edit it or move it, or pass
  `force: true` on create to keep both under the same key. An edit or a delete requires the ID when
  several memories share a key. `update` can also rename a memory (`new_key`). A move or rename onto a key
  used in the destination project or workspace-wide changes nothing and returns that memory, unless
  `force: true`; a workspace-wide destination checks workspace-wide memories only.
  `PATCH /api/memories/:id` answers 409 when a new key is taken the same way. A new memory whose
  embedding is over 0.95 similar to one of the owner's active memories is not saved: `store` returns
  that memory (`status: 'similar'`) and the caller chooses to append, overwrite, or save it anyway
  with `force: true`. A project memory is compared with that project's and the workspace-wide
  ones. A workspace-wide memory is compared with workspace-wide ones only.
  `POST /api/memories` returns 200 with the existing memory for either kind of conflict and 201
  for a new save.
- Recall: `summary/memoryRecallSegment.ts` queries with the thread title and latest inbound
  message, and adds nothing when no match stands out. Each line shows the memory's id and names
  its project unless it is workspace-wide. A fact about the person shows no id, because an agent
  can't change it. Alongside vector matches, a memory without a vector score can
  still be recalled on a strong keyword match. It runs only for agents holding `memory`.
  `summary/memoryRecallScope.ts` limits a project thread to its project family plus projects the
  query names.
  `summary/memoryRecallInContext.ts` leaves out a memory the turn's payload already shows in full:
  in an earlier turn's recall block, in a `memory` tool call or result, or as a `search` hit. It
  matches by id and current text, or by text alone for a fact about the person in a recall block.
  An edited memory, or one whose earlier appearance was condensed or folded away, is sent again.
- The `search` tool returns the same memories: never another agent's, never a proposal
  (`ToolService/handlers/search/workspaceSearch/memoryScope.ts`).
- Compaction: `compaction/compactionService.ts` is the only thing that writes a summary. It
  summarizes the oldest whole turns into a compaction record that later turns replay from, embeds
  it for search, and mines the folded turns for memories. A turn past the fold threshold calls it
  through `SocketService/handlers/chatPhases/historyCompactor.ts`; **Compact** calls it from
  `POST /threads/:id/compact`. One compaction runs at a time per thread and agent.
- In-run compaction: `contextWindow/runCompaction.ts` squeezes a long run's tool exchanges into a
  short task state. It writes no `thread_summaries` row.
- Newcomers: `SocketService/handlers/chatPhases/newcomerCut.ts`.
- Summary model: `summary/UtilityModelResolver.ts` (thread override, agent override, agent's own
  model). Thread content never reaches a cloud provider the agent doesn't already use unless the
  user chose it. Failures: `summary/summaryHalt.ts`.
- `COMPACT_CONVERSATIONS=false` turns compaction off.

### Extraction

- After a fold, a second utility-model call reads the folded span and saves at most three
  memories (`summary/memoryExtraction.ts`). Facts about the person are saved for that person,
  marked **About you**, with no approval step.
- The person is the thread's human (`summary/threadHuman.ts`): its one human participant, or, in
  a thread with no human participant row (any thread made in the app), the one user who wrote its
  user messages. Automation prompts and event rows don't count as anyone's writing. Two users, a
  message from an external client or an unmatched `from` label, or no human message at all means
  there is no single human: facts about a person are dropped with a log line, and recall and
  `search` return only the agent's own memories.
- Keys are dotted paths from general to specific, kebab-case inside a segment
  (`user.preferences.reply-tone`), at any depth; the `memory` tool and extraction share the rule
  in `memoryKey.ts`. An extracted key with no dot gets its kind as the first segment. Compaction skips a key
  already used in the same project or workspace-wide, and near matches, without changing the
  existing memory. A key used only in another project, live or removed, doesn't block it: the fact
  is saved as its own memory under the same key.
- The compaction service runs extraction in the background, once per saved fold.

## Related

- [Agents](./agents.md)
- [Threads](./threads.md)
- [Search](./search.md)
- [Architecture](./architecture.md#search-and-embeddings)
