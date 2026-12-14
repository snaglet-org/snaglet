/**
 * Release notes from pull request descriptions, so pull requests don't each
 * edit CHANGELOG.md and conflict under `[Unreleased]`.
 *
 *   node scripts/release/release-notes.mjs draft [--from <tag>] [--to <ref>]
 *     Prints a draft CHANGELOG section from the pull requests merged between
 *     two refs (default: the last release tag `vX.Y.Z` and `origin/staging`),
 *     grouped as Added / Changed / Fixed by Conventional Commit type. Needs
 *     `git` and an authenticated `gh`. The output is a draft to edit into
 *     CHANGELOG.md, not a finished changelog.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prSections } from './pr-sections.mjs';

/** `None`, `None.`, `None (internal only)`, `N/A`, `NA`, alone: the author says users won't notice. */
const NONE = /^(?:none|n\/?a)\.?(?:\s*\([^)]*\)\.?)?$/i;

/**
 * The release note in a pull request body.
 * @param {string | null | undefined} body
 * @returns {{ status: 'missing' | 'empty' | 'none' | 'note', text: string }}
 *   `missing`: no `## Release note` heading; `empty`: the section holds only
 *   the template's comment or nothing; `none`: the author wrote `None` or
 *   `N/A` on the first line (optionally followed by more, such as
 *   `None (internal only)` or a reason on later lines).
 */
export function readReleaseNote(body) {
  const section = prSections(body).find(({ name }) => name.toLowerCase() === 'release note');
  if (!section) return { status: 'missing', text: '' };
  const lines = section.lines
    .map((line) => line.replace(/^\s*[-*][ \t]+/, '').trim())
    .filter(Boolean);
  if (lines.length === 0) return { status: 'empty', text: '' };
  if (NONE.test(lines[0])) return { status: 'none', text: '' };
  return { status: 'note', text: lines.join('\n') };
}

/**
 * The changelog group for a Conventional Commit title: `feat` → Added,
 * `fix` → Fixed, anything else (including no type) → Changed.
 * @param {string} title
 * @returns {'Added' | 'Changed' | 'Fixed'}
 */
export function changeType(title) {
  const type = /^([a-z]+)(?:\([^)]*\))?!?:/i.exec(title.trim())?.[1]?.toLowerCase();
  if (type === 'feat') return 'Added';
  if (type === 'fix') return 'Fixed';
  return 'Changed';
}

/**
 * Pull request numbers from first-parent commit subjects: squash merges end in
 * `(#123)`, merge commits start `Merge pull request #123`. Oldest first, no repeats.
 * @param {string[]} subjects newest first, as `git log` prints them
 * @returns {number[]}
 */
export function pullRequestNumbers(subjects) {
  const numbers = [];
  for (const subject of [...subjects].reverse()) {
    const match = /\(#(\d+)\)\s*$/.exec(subject) ?? /^Merge pull request #(\d+)\b/.exec(subject);
    const number = match ? Number(match[1]) : null;
    if (number && !numbers.includes(number)) numbers.push(number);
  }
  return numbers;
}

/**
 * A draft CHANGELOG section body from merged pull requests.
 * @param {Array<{ number: number, title: string, body?: string | null, url: string }>} pulls
 * @returns {string}
 */
export function draftReleaseNotes(pulls) {
  /** @type {Record<'Added' | 'Changed' | 'Fixed', string[]>} */
  const groups = { Added: [], Changed: [], Fixed: [] };
  const unwritten = [];
  for (const pull of pulls) {
    const note = readReleaseNote(pull.body);
    if (note.status === 'none') continue;
    const link = `([#${pull.number}](${pull.url}))`;
    if (note.status === 'note')
      for (const line of note.text.split('\n'))
        groups[changeType(pull.title)].push(`- ${line} ${link}`);
    else unwritten.push(`- ${pull.title} ${link}`);
  }
  const parts = Object.entries(groups)
    .filter(([, lines]) => lines.length > 0)
    .map(([group, lines]) => `### ${group}\n\n${lines.join('\n')}`);
  if (unwritten.length > 0)
    parts.push(
      `### Needs a note\n\nMerged without a release note. Write a line or drop each one.\n\n${unwritten.join('\n')}`
    );
  return parts.length > 0 ? `${parts.join('\n\n')}\n` : 'No user-facing changes.\n';
}

/**
 * The newest release tag (`vX.Y.Z`, no pre-release suffix) by version. Release
 * tags sit on main's merge commits, which staging doesn't contain, so this is
 * picked by version rather than by `git describe` from staging; `tag..staging`
 * still leaves out everything that release shipped.
 * @param {string[]} tags
 * @returns {string | null}
 */
export function latestReleaseTag(tags) {
  const parse = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);
  /** Negative, zero or positive as version `a` is older than, equal to or newer than `b`. */
  const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  let best = null;
  let bestVersion = null;
  for (const tag of tags) {
    const version = parse(tag);
    if (version && (!bestVersion || compare(version, bestVersion) > 0)) {
      best = tag;
      bestVersion = version;
    }
  }
  return best;
}

/** Flag values from argv: `--from v1.0.2` → `{ from: 'v1.0.2' }`. */
function flags(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const match = /^--([a-z]+)$/.exec(args[i]);
    if (match && args[i + 1] !== undefined) out[match[1]] = args[++i];
  }
  return out;
}

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'draft') {
    const { from: fromFlag, to = 'origin/staging' } = flags(rest);
    const from = fromFlag ?? latestReleaseTag(run('git', ['tag', '--list', 'v*']).split('\n'));
    if (!from) {
      console.error('No release tag (vX.Y.Z) found. Pass --from <ref>.');
      process.exit(2);
    }
    const subjects = run('git', ['log', '--first-parent', '--format=%s', `${from}..${to}`])
      .split('\n')
      .filter(Boolean);
    const pulls = pullRequestNumbers(subjects).map((number) =>
      JSON.parse(run('gh', ['pr', 'view', String(number), '--json', 'number,title,body,url']))
    );
    console.error(`${pulls.length} pull requests merged between ${from} and ${to}.`);
    process.stdout.write(draftReleaseNotes(pulls));
  } else {
    console.error(
      'usage: node scripts/release/release-notes.mjs draft [--from <tag>] [--to <ref>]'
    );
    process.exit(2);
  }
}
