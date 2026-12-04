#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const USAGE = `Usage: check-comments.mjs [--base <ref>] [--all] [--strict] [files...]
With no files, checks the lines changed against --base (default origin/staging),
including uncommitted changes. --all reports every comment in those files.
With files, checks each file in full. --strict exits 1 when anything is flagged.`;

const SLASH = /\.(ts|tsx|js|jsx|mjs|cjs|rs|scss|css)$/;
const HASH = /\.(sh|ya?ml|toml)$/;
const DASH = /\.sql$/;
const MAX_DOC_LINES = 3;
const MAX_LINE_COMMENT_LINES = 2;
const MAX_WIDTH = 100;

const DIRECTIVE =
  /eslint-|@ts-(expect-error|ignore|nocheck)|prettier-ignore|biome-ignore|(istanbul|c8|v8) ignore|SAFETY:|^#!|<reference /i;
const BANNER_BLOCK = /copyright|license|spdx|generated file|do not edit|@generated/i;

const RULES = [
  ['marker', /\b(TODO|FIXME|HACK|XXX)\b/],
  ['banner', /[-=*#~]{6,}/],
  ['doc tag', /^@(param|returns?|throws|type|typedef)\b/],
  [
    'history',
    /\b(used to|previously|no longer|formerly|was renamed|legacy|after the refactor|before this change|originally)\b/i,
  ],
  [
    'inside source',
    /(^|\s)#\d+\b|\b(PR|pull request|issue|ticket)\s*#?\d+|\b(as discussed|per the|the audit|the review|the owner|asked for|requested by)\b|\b20\d\d-\d\d-\d\d\b/i,
  ],
  ['first person', /\bI\b|\bI'm\b|\b(we|we're|we've|our|let's|you|your|note that|remember)\b/i],
  ['step narration', /^\W*(first|then|next|finally|step \d+)\b[,:]?/i],
  ['cross-reference', /\b(used by|called (from|by)|see (the )?test|tested in)\b/i],
  [
    'tone',
    /!\s*$|\b(hopefully|should probably|sorry|ugly|hack|magic|obviously|simply|for free)\b/i,
  ],
  [
    'commented-out code',
    /^\s*(const|let|var|if|for|while|return|import|export|await|function|fn|pub|use)\b.*[;{(]\s*$|^[\w.]+\(.*\);?\s*$/,
  ],
];

function parseArgs(argv) {
  const out = { base: 'origin/staging', strict: false, all: false, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else if (arg === '--strict') out.strict = true;
    else if (arg === '--all') out.all = true;
    else if (arg === '--base') out.base = argv[(i += 1)];
    else out.files.push(arg);
  }
  return out;
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function changedFiles(base) {
  const committed = git(['diff', '--name-only', '--diff-filter=AM', `${base}...HEAD`]);
  const working = git(['diff', '--name-only', '--diff-filter=AM', 'HEAD']);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  return [...new Set([...committed, ...working, ...untracked])];
}

function changedLines(base, file) {
  const changed = new Set();
  for (const range of [`${base}...HEAD`, 'HEAD']) {
    for (const line of git(['diff', '-U0', range, '--', file])) {
      const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))?/.exec(line);
      if (!hunk) continue;
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i += 1) changed.add(start + i);
    }
  }
  return changed;
}

function readComments(lines, file) {
  const comments = [];
  let inBlock = false;
  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (SLASH.test(file)) {
      if (inBlock) {
        const closes = trimmed.includes('*/');
        const text = trimmed
          .replace(/\*\/.*$/, '')
          .replace(/^\*\s?/, '')
          .trim();
        comments.push({ line, text, kind: 'doc', width: raw.length });
        if (closes) inBlock = false;
        return;
      }
      const open = /^\{?\/\*[*!]?(.*)$/.exec(trimmed);
      if (open) {
        const closes = open[1].includes('*/');
        const text = open[1].replace(/\*\/.*$/, '').trim();
        comments.push({ line, text, kind: 'doc', width: raw.length });
        inBlock = !closes;
        return;
      }
      const own = /^\/\/[/!]?(.*)$/.exec(trimmed);
      if (own) {
        comments.push({ line, text: own[1].trim(), kind: 'line', width: raw.length });
        return;
      }
      const trailing = /\S\s+\/\/\s(.*)$/.exec(raw);
      if (trailing && !/['"`].*\/\/.*['"`]/.test(raw)) {
        comments.push({ line, text: trailing[1].trim(), kind: 'trailing', width: raw.length });
      }
      return;
    }
    const prefix = HASH.test(file) ? '#' : '--';
    if (trimmed.startsWith(prefix)) {
      comments.push({
        line,
        text: trimmed.slice(prefix.length).trim(),
        kind: 'line',
        width: raw.length,
      });
    }
  });
  return comments;
}

function groupBlocks(comments) {
  const blocks = [];
  for (const comment of comments) {
    const last = blocks[blocks.length - 1];
    const joins =
      last &&
      comment.kind !== 'trailing' &&
      last.kind === comment.kind &&
      last.entries[last.entries.length - 1].line === comment.line - 1;
    if (joins) last.entries.push(comment);
    else blocks.push({ kind: comment.kind, entries: [comment] });
  }
  return blocks;
}

function checkFile(file, onlyLines) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const comments = readComments(lines, file);
  const findings = [];

  for (const block of groupBlocks(comments)) {
    if (onlyLines && !block.entries.some((entry) => onlyLines.has(entry.line))) continue;
    const text = block.entries.filter((entry) => entry.text.length > 0);
    if (text.length === 0) continue;
    if (BANNER_BLOCK.test(text[0].text)) continue;
    const limit = block.kind === 'doc' ? MAX_DOC_LINES : MAX_LINE_COMMENT_LINES;
    if (text.length > limit && !text.some((entry) => DIRECTIVE.test(entry.text))) {
      findings.push([block.entries[0].line, 'long', `${text.length} lines; the limit is ${limit}`]);
    }
    for (const entry of text) {
      if (DIRECTIVE.test(entry.text)) continue;
      if (entry.width > MAX_WIDTH) {
        findings.push([entry.line, 'wide', `${entry.width} characters; the limit is ${MAX_WIDTH}`]);
      }
      const unquoted = entry.text.replace(/"[^"]*"?|`[^`]*`?/g, '""');
      for (const [kind, pattern] of RULES) {
        if (pattern.test(unquoted)) findings.push([entry.line, kind, entry.text.slice(0, 100)]);
      }
    }
  }

  findings.sort((a, b) => a[0] - b[0]);
  return { findings, commentLines: comments.length, totalLines: lines.length };
}

const options = parseArgs(process.argv.slice(2));
const explicit = options.files.length > 0;
const files = (explicit ? options.files : changedFiles(options.base)).filter(
  (file) => (SLASH.test(file) || HASH.test(file) || DASH.test(file)) && existsSync(file)
);

let flagged = 0;
for (const file of files) {
  const untracked = git(['ls-files', '--error-unmatch', file]).length === 0;
  const scope = explicit || options.all || untracked ? null : changedLines(options.base, file);
  const { findings, commentLines, totalLines } = checkFile(file, scope);
  const density = totalLines > 0 ? Math.round((commentLines / totalLines) * 100) : 0;
  console.log(`${file}: ${commentLines} comment lines of ${totalLines} (${density}%)`);
  for (const [line, kind, detail] of findings) console.log(`  ${file}:${line} ${kind}: ${detail}`);
  flagged += findings.length;
}
console.log(`\n${files.length} files checked, ${flagged} comments flagged.`);
if (options.strict && flagged > 0) process.exit(1);
