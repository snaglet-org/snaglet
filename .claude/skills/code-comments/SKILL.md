---
name: code-comments
description: Rules for code comments in this repository, and how to clean up comments that break them. Use this skill whenever you write or edit code here (TypeScript, TSX, Rust, SQL, shell, CSS), before you add any comment, and whenever you review a diff, prepare a pull request, or are asked to tidy, simplify, or make code look more professional. Also use it when asked to remove, shorten, or audit comments, even if the request does not say "comments" (for example "this is hard to review" or "clean this up").
---

# Code comments

Comments here are short, few, and written for a stranger reading the file a year from now. A
reviewer should be able to read a diff without wading through prose. Most code needs no comment:
names, types and tests carry the meaning.

A comment earns its place only when it tells the reader something the code cannot: a reason, a
constraint, or a hazard.

## The four allowed forms

Every comment must fit one of these. If it fits none, delete it or rewrite it until it does.

### 1. Doc line on a symbol

At most two lines of text, directly above a function, type, constant or field. Say what it is or
does for the caller. Start functions with a verb ("Returns", "Parses") and types or constants
with a noun phrase. A third line is allowed only for a contract the signature cannot show: what
it throws, mutates, or returns in an edge case.

```ts
/** Returns overflow details when a provider error means the prompt exceeded the context window. */
export function classifyContextOverflow(raw: unknown): ContextOverflowInfo | null {
```

Skip it when the name and signature already say it. This holds for most private helpers, for
standard HTML and ARIA props, and for fields whose name is their meaning. A field needs a doc
line only when its meaning or unit is not obvious (`/** In estimated tokens. */`).

A file may open with one doc line, followed by a blank line, when the file name does not say what
the file holds. That is the only file header.

### 2. Reason line inside a function

One line, at most two, above the code it explains, stating why the code is the way it is. Write
it as a plain present-tense statement. When the code guards against a specific failure, name the
failure: that is what stops someone from removing the guard.

```ts
// The reply shares the window with the prompt. Reserve at most half for it.
const outputReserve = Math.min(Math.floor(limitTokens / 2), requested);
```

### 3. Example lines for a pattern

A real input shown next to a regular expression, parser rule, or format string. One line per
distinct case, three at most, either above the pattern or in the doc comment of the parser.

```ts
// Anthropic: "prompt is too long: 1000123 tokens > 1000000 maximum"
```

### 4. Required annotations

Lint and compiler directives with their reason on the same line, `// SAFETY:` above Rust `unsafe`,
license headers, and generated-file banners. Leave these as they are.

```ts
// eslint-disable-next-line no-control-regex -- strips ANSI color codes
```

## What to delete

Delete a comment, or the offending part of it, when it does any of the following.

| Kind                    | Looks like                                                                                                                                  | Why it goes                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Restates the code       | `// increment the counter`, `/** The user's id. */ userId`                                                                                  | Adds reading time and no information                                                        |
| Narrative               | Paragraphs that tell the story of the code: "When old tools merge into one… the rule is…", "This module does not fold anything itself: it…" | Reads like an article. The design belongs in `docs/`, the code should show the rest         |
| History                 | "used to", "previously", "no longer", "now", "was renamed", "legacy", "after the refactor"                                                  | Git holds history. A comment describes the code as it is                                    |
| Inside sources          | Issue or PR numbers, people, agents, conversations, audits, reviews, dates, "as discussed", "per the owner", "the audit found"              | A reader cannot see the source, and the reference goes stale                                |
| First person or address | "we", "I", "you", "our", "let's", "note that", "remember", or instructions to the reader ("Pass nothing for…")                              | Comments state facts about code                                                             |
| Step narration          | "First… then… finally", numbered walk-throughs of the next lines                                                                            | The code already has an order                                                               |
| Cross-references        | "used by X", "see the test in Y", "called from Z"                                                                                           | They rot when code moves. Symbols and search find callers                                   |
| Section banners         | `// ---------- Helpers ----------`, `/* ===== */`                                                                                           | Split the file or leave it                                                                  |
| Commented-out code      | Any disabled code                                                                                                                           | Git keeps it                                                                                |
| Tone                    | Jokes, apologies, hedges ("hopefully", "should probably"), emphasis in capitals, exclamation marks                                          | Not professional                                                                            |
| Markers                 | `TODO`, `FIXME`, `HACK`, `XXX`                                                                                                              | Open an issue instead. This repository has none and keeps it that way                       |
| File headers            | A block at the top of a file describing the module at length                                                                                | Only the one-line form above is allowed                                                     |
| Doc tags                | `@param`, `@returns`, `@throws`                                                                                                             | Types already say it. Keep them only where a published package generates API docs from them |

Test files follow the same rules. The test title carries the meaning, so a test file needs no
header and almost no comments; keep a reason line only for setup that would otherwise look wrong.

## Rewrite instead of delete

Some bad comments contain one real fact: an invariant, a security rule, a provider quirk, a unit.
Keep the fact and drop the rest. Rewrite it as a reason line or doc line in the forms above.

Before:

```ts
/**
 * Shared so the server permission engine (ToolService/lib/toolPermission) and
 * the UI tool-access editor agree on which tools are guarded, what kind of
 * specifier each accepts, and how an entry parses/formats. Drift here would be a
 * security bug (the UI could mislabel which tools are constrained), so both sides
 * import from this one place.
 */
```

After:

```ts
/** Tool access rules shared by the server and the UI. A mismatch between them is a security bug. */
```

If a comment is needed only because a name is unclear, a better name is the real fix. Rename when
you are already changing that code; otherwise leave the name and keep a short reason line.

Keep the strongest reason. If the original said why something matters (security, data loss, a
provider quirk), the rewrite must still say it.

Do not rewrite a comment that already follows the rules just to change its wording.

## Limits

- Two lines of text per comment. A doc comment may have a third line for a contract. The `/**`
  and `*/` lines do not count.
- Lines stay within the formatter's width of 100 characters.
- One or two sentences. Plain words, present tense, a full stop at the end.
- No blank comment lines and no Markdown lists or headings inside comments.
- American spelling, as elsewhere in the repository.

## When writing code

Write the code first, with names that explain it. Then add only the comments the four forms call
for. Before you finish, reread every comment you added and delete each one that a competent
reader would not miss.

Do not copy the comment density of the file you are editing. Many older files here are heavily
commented; new and changed code follows this skill regardless.

## When cleaning up

1. **Scope.** Work on the files in the current change unless asked for more. To see where the
   change stands, run the checker on it:

   ```bash
   node .claude/skills/code-comments/scripts/check-comments.mjs            # lines changed vs origin/staging
   node .claude/skills/code-comments/scripts/check-comments.mjs --all      # every comment in the changed files
   node .claude/skills/code-comments/scripts/check-comments.mjs path/a.ts  # whole files
   ```

   It flags comments over the line and width limits, banned phrasing, inside sources, markers,
   banners, doc tags and likely commented-out code, and prints comment density per file. It is a
   guide, not a gate: read each hit and decide. It cannot tell whether a comment restates the
   code or tells a story, so read the rest yourself.

2. **Change comments only.** A cleanup must not change behavior. Do not rename, reorder or
   reformat code in the same commit, apart from what the formatter does.

3. **Keep comment-only changes in their own commit**, so a reviewer can skim it. In files you were
   not otherwise changing, clean only what you were asked to.

4. **Check.** Run the formatter and the type checker. If a comment you removed was the only place
   a real constraint was written down, keep it as a reason line unless you have confirmed that a
   test or a type holds it.

5. **Report** the number of comment lines before and after, and list any comment you kept that
   breaks the limits, with the reason.
