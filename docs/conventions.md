# Code conventions

The rules every change follows, with a few examples. TypeScript, ESLint
(`eslint.config.js`), Prettier and the tests enforce most of them; review covers
the rest.

## TypeScript

- No `any`; ESLint fails on it. Use `unknown` and narrow it, a precise type, or
  a generic.
- Strict mode is on. Handle `null` and `undefined`; do not silence the compiler
  with a non-null `!`.
- No unused locals or parameters. Prefix a parameter you must keep with `_`.
- Use `interface` for object shapes and `type` for unions and compositions.
- Use `import type` and `export type` for types.

## Imports and exports

Path aliases live in `tsconfig.base.json`:

| Alias                                  | Points at               |
| -------------------------------------- | ----------------------- |
| `@snaglet/shared`, `@snaglet/shared/*` | `packages/shared/`      |
| `@snaglet/db`, `@snaglet/db/*`         | `packages/db/`          |
| `@snaglet/sdk`                         | `packages/snaglet-sdk/` |
| `@server/*`                            | `apps/server/src/`      |
| `@desktop/*`                           | `apps/desktop-ui/src/`  |

- Use an alias when an import leaves the current feature folder. Relative
  imports are for nearby files only.
- No file extensions in import or export paths; the build adds them. ESLint
  enforces this.
- No `/index` at the end of an import path.
- Shared components use named exports and are imported from their group
  barrel. Use a default export only when a framework requires one.
- Add a folder `index.ts` only when the folder has several public exports.

```ts
// good
import { logger } from '@server/config/logger';
import { getErrorMessage } from '@snaglet/shared/utils';
import { Agents } from '@snaglet/db/tables/agents';
import { Button, TextInput } from '@desktop/components';
import { FieldLabel } from './FieldLabel';

// bad
import { logger } from '../../../config/logger';
import { TextInput } from '@desktop/components/controls/TextInput/TextInput';
import { Chip } from './Chip/index.ts';
export default Chip;
```

## Errors and logging

- Get an error's message with `getErrorMessage(err)` from `@snaglet/shared/utils`,
  not `String(err)` or `err.message`.
- Parse untrusted JSON with `safeJsonParse(json, fallback)`, not a bare
  `JSON.parse` inside `try`.
- Services throw the typed errors in `packages/shared/utils/errors.ts`
  (`AppError`, `AuthError`, `ConflictError`, `RateLimitError`). Routes and
  socket handlers catch them and send a structured response.
- Never swallow an error. ESLint rejects an empty `catch` block and
  `.catch(() => {})`.
- Server code logs with the winston logger in
  `apps/server/src/config/logger.ts`, not `console`.

```ts
import { logger } from '@server/config/logger';
import { AppError, ConflictError, getErrorMessage } from '@snaglet/shared/utils';

// service
if (existing) throw new ConflictError(`Table ${name} already exists`);

// route
try {
  res.json(await service.create(input));
} catch (err) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: getErrorMessage(err) });
  }
  logger.error('Unexpected error', { error: getErrorMessage(err) });
  return res.status(500).json({ error: 'Internal server error' });
}
```

## Where code goes

| Code                                | Where it goes                                                                                     | Example                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One server feature                  | Keep its routes, services and types in `apps/server/src/domains/<domain>/`.                       | [Calendar routes](../apps/server/src/domains/calendar/calendar.routes.ts)                                                                                          |
| Service shared across features      | `apps/server/src/services/`                                                                       | [AgentService](../apps/server/src/services/AgentService.ts)                                                                                                        |
| Standalone service                  | Keep it in a single file.                                                                         | [UpdateCheckService](../apps/server/src/services/UpdateCheckService.ts)                                                                                            |
| Related files for one feature       | Reuse the feature folder or create one named for the feature in lower camel case.                 | [Archive service](../apps/server/src/services/archive/ArchiveService.ts) and [cleanup job](../apps/server/src/services/archive/ArchiveTtlSweeper.ts) in `archive/` |
| Business logic                      | Use a domain service or a `packages/db` model. Keep route handlers small.                         | [createEvent](../apps/server/src/domains/calendar/calendarService.ts)                                                                                              |
| Database access                     | Use `packages/db` models and `getDbClient()` from `@snaglet/db`. Only `packages/db` imports `pg`. | [CalendarEvents](../packages/db/tables/calendar_events/CalendarEventModel.ts)                                                                                      |
| Local type                          | Next to the code that uses it                                                                     | [UpdateCheckState](../apps/server/src/services/UpdateCheckService.ts)                                                                                              |
| App-wide type                       | The app's `src/types/`                                                                            | [ServerEnvironmentVariables](../apps/server/src/types/environment.ts)                                                                                              |
| Type shared across apps or packages | `packages/shared/types/`                                                                          | [CalendarEvent](../packages/shared/types/calendar.ts)                                                                                                              |
| Reusable helper                     | Check `packages/shared/utils/` before writing a new helper.                                       | [getErrorMessage](../packages/shared/utils/errors.ts)                                                                                                              |
| SCSS token                          | Check `apps/desktop-ui/src/styles/` for existing tokens.                                          | [`--font-body`](../apps/desktop-ui/src/styles/_tokens.scss)                                                                                                        |
| UI component                        | Check `apps/desktop-ui/src/components/` for existing components.                                  | [Spinner](../apps/desktop-ui/src/components/Spinner/Spinner.tsx)                                                                                                   |

## Unused code

`pnpm lint:baseline` compares ESLint and Knip findings with
`quality-baseline.json`. Fix new findings instead of raising the limits. Before
you delete an export, check its callers, tests, package entry points and
dynamically loaded modules.

## Comments

Comments explain why, not what, and describe the code as it is now.

- No history: no dates, PR numbers, migration numbers cited as history,
  "used to", "no longer" or the story of an old bug. Git keeps the history.
  Naming a migration file the code depends on is fine.
- No process notes: no review findings, tracker codes or names of the people
  and agents who wrote the code.
- No banners, box drawing or ALL-CAPS emphasis. A section label is one line.
- No commented-out code, and no comment that repeats the next line.
- Use brief JSDoc on APIs consumed outside their module when the types leave
  behavior unstated: units, who owns a resource, what cancellation stops, or
  which side effects callers can expect. Skip obvious JSDoc and tags that
  repeat TypeScript types.
- Use inline comments to explain why a workaround is needed or which security,
  data-loss or ordering invariant the code protects.
- Test names describe behavior in sentence case.
- Spelling: American English in code, comments, docs and UI text (color,
  behavior, canceled, gray). `americanSpelling.guard.test.ts` enforces it.

For example, two comments on the same indexing guard:

```ts
// Bad: Skip indexing if the revision changed.
if (file.revision !== queuedRevision) return;
```

```ts
// Good: An older indexing job must not overwrite a newer revision’s search results.
if (file.revision !== queuedRevision) return;
```

## Test fixtures

- Tests rely only on what a fresh install creates: the migrations and the
  starter agents Snaglet seeds on first boot. A test creates every other row, node
  or file it checks.
- Fixture values are neutral placeholders that fit any user and any machine:
  `Test User`, `user@example.com`, `test-agent-a`. Placeholder ids repeat one
  digit, such as `doc-1111111111111-aaaaaaaaa`. Never use real people, personal
  paths or real-looking ids.
- No test may need a custom database seed or someone's local workspace.

## Documentation

Docs explain how Snaglet works now. Keep proposals, plans and notes in issues, discussions and pull requests. When behavior changes, update the doc that covers it, and link any new doc from the [index](./INDEX.md).

`pnpm lint:docs` (part of `pnpm lint`) checks tracked markdown files and new, non-ignored ones. It fails on:

| Rule                    | What it means                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| Personal paths          | No home-folder paths with a real user name                                                          |
| Real-looking node ids   | Use obvious placeholder ids that repeat one digit, like `doc-1111111111111-aaaaaaaaa`               |
| Placeholder words       | No `TODO` or similar markers in prose                                                               |
| Plan or history wording | Describe what is, not what changed or what's planned                                                |
| Broken links            | Relative links and heading anchors must resolve                                                     |
| Unlisted docs           | Link every doc under `docs/` from `docs/INDEX.md`                                                   |
| Plans or notes folders  | No tracked files under `docs/plans/` or `docs/notes/`                                               |
| Unused assets           | Link every asset under `docs/` from a doc                                                           |
| Unknown `pnpm` scripts  | When a `pnpm` command runs a package script, the script must exist in the applicable `package.json` |

The rules live in [scripts/lib/docsGate.ts](../scripts/lib/docsGate.ts).

## Commits

- PR titles use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`, with a lowercase, imperative subject. The scope is optional. Example: `fix(socket): release the run lock on abort`.
- Use one of these types for PR titles and branch names: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`.
- For a breaking change, add `!` before the colon (`refactor(threads)!: …`) and explain the impact in Summary and Release note.
- The PR title becomes the squash commit; commits on your branch don't need to follow this format.
- Keep commits small and on one theme, and leave the tree green after each one.

## Check before you push

Run the checks in [Development environment → Checks](./dev-environment.md#checks).
