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
- Only an `index.ts` may re-export. Every other file exports only what it
  defines.
- In an `index.ts`, list names one by one, and only those used outside the
  folder. Don't use `export *`.
- Inside a folder, import from the file that defines the name, not from the
  folder's own index. Going through the index can create a circular import.
- Import tables from `@snaglet/db/tables/<table>`, not `@snaglet/db`.
- Don't create circular imports, where two files import each other directly or
  through other files. Move what both need to a third file.
- A package's `exports` point at its source, and its build writes to
  `dist/<package>`, which is never committed. Do not commit generated files
  into a package folder.
- `@snaglet/theme` is a workspace package, not an alias. Import theme data from
  `@snaglet/theme` and the stylesheet renderer from `@snaglet/theme/stylesheet`.
  In SCSS, load the color layer with `@use '@snaglet/theme/tokens.scss'`; the
  UI's Vite config points that at the built file in `dist/theme`.
- `packages/theme/src/index.ts` imports no other file in its package, and the
  package's other source files import it as `@snaglet/theme`. Node loads this
  source directly, for example when Vite reads its config, and Node cannot
  resolve an extensionless TypeScript import.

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

What to re-export, and where to import it from:

```ts
// good
export { capitalize } from './strings'; // packages/shared/utils/index.ts
import { capitalize } from '../strings'; // inside packages/shared/utils/
import { getDb } from '@snaglet/db';
import { Threads } from '@snaglet/db/tables/threads';

// bad
export { capitalize } from '../strings'; // in a file that isn't an index
export * from './strings';
import { capitalize } from '@snaglet/shared/utils'; // inside packages/shared/utils/
import { Threads, getDb } from '@snaglet/db';
```

ESLint checks `export … from` outside an index and `export *`.
Older cases are listed in `eslint-suppressions.json`. Don't add to that file.
After you fix a listed case, run `pnpm exec eslint . --prune-suppressions`.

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

Before adding a helper, style token or component, check its directory for one
you can reuse.

| Code                                              | Where it goes                             | Example                                                                       |
| ------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------- |
| Routes, services and types for one server feature | `apps/server/src/domains/<domain>/`       | [Calendar routes](../apps/server/src/domains/calendar/calendar.routes.ts)     |
| Service shared across server features             | `apps/server/src/services/`               | [AgentService](../apps/server/src/services/AgentService.ts)                   |
| Business logic                                    | A domain service or a `packages/db` model | [createEvent](../apps/server/src/domains/calendar/calendarService.ts)         |
| Database queries                                  | `packages/db` models                      | [CalendarEvents](../packages/db/tables/calendar_events/CalendarEventModel.ts) |
| Local type                                        | Next to the code that uses it             | [UpdateCheckState](../apps/server/src/services/UpdateCheckService.ts)         |
| App-wide type                                     | The app's `src/types/`                    | [ServerEnvironmentVariables](../apps/server/src/types/environment.ts)         |
| Type shared across apps or packages               | `packages/shared/types/`                  | [CalendarEvent](../packages/shared/types/calendar.ts)                         |
| Reusable helper                                   | `packages/shared/utils/`                  | [getErrorMessage](../packages/shared/utils/errors.ts)                         |
| SCSS token                                        | `apps/desktop-ui/src/styles/`             | [`--font-body`](../apps/desktop-ui/src/styles/_tokens.scss)                   |
| UI component                                      | `apps/desktop-ui/src/components/`         | [Spinner](../apps/desktop-ui/src/components/Spinner/Spinner.tsx)              |
| Hex color, theme key label and description        | `packages/theme/src/index.ts`             | [defaultTheme](../packages/theme/src/index.ts)                                |

Everywhere outside that theme file, use a theme token: `var(--color-…)` in
styles, and `defaultTheme`, `fixedColors` or the workspace palette in code.

## When to create a directory

Keep a standalone service like
[`UpdateCheckService.ts`](../apps/server/src/services/UpdateCheckService.ts)
in a single file. When several files work together on one feature, group them
in the same directory. Reuse an existing directory if it fits. Name a new
directory after the feature in lower camel case.

For example, `apps/server/src/services/archive/` keeps the
[archive and restore logic](../apps/server/src/services/archive/ArchiveService.ts)
alongside the [cleanup job](../apps/server/src/services/archive/ArchiveTtlSweeper.ts)
that deletes expired items.

## Routes and database access

Keep route handlers small. Access data through `packages/db` models and
`getDbClient()` from `@snaglet/db`. Only `packages/db` imports `pg`.

## Unused code

`pnpm lint:baseline` compares ESLint and Knip findings with
`quality-baseline.json`. Fix new findings instead of raising the limits, and
lower a limit when you clear existing findings.

Run `pnpm exec knip --include exports,types` to list unused exports by name.
In the shared, db and theme packages, Knip reports an export that no other
module imports, even when an index file re-exports it. It does not check:

- Files that package scripts run directly, including `packages/db/db.ts` and
  `packages/db/migrations.ts`.
- The SDK, whose exports are public API, and the CLI package.

The Snaglet website also uses `@snaglet/theme`, so a theme export listed as
unused may still have a caller outside this repo.

An unused export can still be used inside its own file. Before you delete one,
check its callers, tests, package entry points and dynamically loaded modules.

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
