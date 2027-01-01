# memory

Your long-term memory, owner-scoped (you only ever see and change your own).
Pick the operation with `op`:

- `search` — recall by relevance (vector + keyword). `query`, optional `limit`.
  Check here before asking the user for something you may already know. Each hit
  shows its id, to pass as `memory_id` to `update` or `delete`. A hit marked
  `from removed project <name> (archived)` or `(deleted)`, or
  `from a removed project` when no name was kept, belongs to a project that was
  archived or deleted: it is kept but no longer comes back on its own. If it
  still matters, move it with `update` and `project_id`.
- `browse` — list your key tree one level at a time. No `path` gives the top
  level (`user (12)`, `tools (4)`); `path: "user"` gives what is under
  it. Each memory shows its id, and memories that share a key also show their
  project. A removed project's memory is marked as in `search`. Use it to see what you hold on a
  subject and to find the branch a new fact belongs on.
- `create` — save a verified, durable, reusable fact. `content`, optional `key`;
  an existing key returns the memory, its id and its location without changing it.
  This includes other projects and removed projects. Write the key as
  a dot-separated path from general to specific, kebab-case inside a segment:
  `user.preferences`, `user.preferences.reply-tone`, `tools.shell.timeout-errors`.
  Use as many levels as the fact needs and reuse the leading segments of related
  memories. A single kebab-case key is fine for a one-off fact. The reply names
  the branches beside the new key: if one of them is where the fact belonged,
  save it there and delete the stray.
  - `project_id` — optional project to associate it with. Leave it out for the project of
    the thread you are in (workspace-wide in a thread outside any project);
    `null` for global to the whole workspace (the user's preferences, facts about
    them, general lessons); another project's id for a memory about that project.
  - A new memory with the same key or nearly the same text is **not
    saved**: the reply shows that memory. `update` it (`append` to add,
    `overwrite` to replace its text, `replace` for part of it) by id, choose another
    key, or `create` again with `force: true` to keep both.
    `force` is unlisted: see `tool({op: "schema", name: "memory"})`.
- `update` — change one existing memory. Target it with `memory_id` **or** `key`
  (exactly one). If several memories share a key, use `memory_id`. Choose a `mode`:
  - `overwrite` — replace the content with `content`.
  - `append` — add `content` to the end, joined by `separator` (default newline).
  - `replace` — swap the literal `find` text for `replace_with` (first occurrence
    unless `all: true`). A `find` that is absent is an error, not a no-op.
    `update` never creates or blanks a memory.
  - `project_id` moves it (`null` for workspace-wide); on its own, with no
    `mode`, it moves the memory without changing its text.
  - `new_key` renames it, keeping its id and text. It works with a move, an edit
    or on its own.
  - A move or rename onto a key already used in that project or workspace-wide
    changes nothing and shows that memory. Update it and delete this one, repeat
    with a free `new_key`, or repeat with `force: true` to keep both.
- `delete` — remove one memory by `memory_id` or exact `key`, or every memory
  whose key/content matches the substring `query`. Pass exactly one. If several
  memories share the key, nothing is deleted: use `memory_id`.
