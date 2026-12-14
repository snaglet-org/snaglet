import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const APP_DEVICE_ENTITLEMENTS = [
  'com.apple.security.device.camera',
  'com.apple.security.device.audio-input',
];

/** Refuse a mislabeled artifact before any archive or publication is created. */
export function assertReleaseVersion(tag, sourceVersion, bundleVersion) {
  if (!tag || tag !== `v${sourceVersion}` || bundleVersion !== sourceVersion) {
    throw new Error(
      `Release version mismatch: tag=${tag}, source=${sourceVersion}, bundle=${bundleVersion}. Rebuild the matching version before publishing.`
    );
  }
}

/**
 * The body of one version's section in CHANGELOG.md, without its heading.
 * Throws when the version has no section or the section is empty, so a release
 * never ships notes with nothing under "What's new".
 */
export function changelogSection(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const sections = changelog.split(/^## /m).slice(1);
  const section = sections.find((text) => text.startsWith(`[${wanted}]`));
  const body = section?.slice(section.indexOf('\n') + 1).trim();
  if (!body) throw new Error(`CHANGELOG.md has no entries under [${wanted}]`);
  return body;
}

export function releaseHighlights(root, repository, tag, override) {
  const version = tag.replace(/^v/, '');
  const report = `release-notes/${version}.md`;
  if (!statSync(join(root, report), { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Missing release report: ${report}`);
  }
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const heading = datedHeading(changelog, version, 'CHANGELOG.md');
  if (datedHeading(readFileSync(join(root, report), 'utf8'), version, report) !== heading) {
    throw new Error(`CHANGELOG.md and ${report} give different dates for ${version}`);
  }
  const notes = override ?? changelogSection(changelog, tag);
  assertReleaseReportLink(notes, repository, tag);
  return notes;
}

/** The version's `## [1.2.3] - YYYY-MM-DD` heading, which the changelog and the report share. */
function datedHeading(text, version, file) {
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`## [${version}]`));
  if (!line || !/^## \[[^\]]+\] - \d{4}-\d{2}-\d{2}$/.test(line.trimEnd())) {
    throw new Error(`${file} needs the heading "## [${version}] - YYYY-MM-DD"`);
  }
  return line.trimEnd();
}

export function assertReleaseReportLink(notes, repository, tag) {
  const url = `https://github.com/${repository}/blob/${tag}/release-notes/${tag.slice(1)}.md`;
  if (!notes.includes(`](${url})`) && !notes.includes(`<${url}>`)) {
    throw new Error(`Release notes must link to ${url}`);
  }
}

const PLACEHOLDER = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;

/**
 * Fill each `{{NAME}}` in a release-notes template from `values`. Throws when
 * any placeholder is left, so a typo or a new placeholder never ships as text.
 */
export function renderReleaseNotes(template, values) {
  const rendered = template.replace(PLACEHOLDER, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match
  );
  const left = [...new Set(rendered.match(PLACEHOLDER) ?? [])];
  if (left.length > 0) {
    throw new Error(`Release notes still contain unfilled placeholders: ${left.join(', ')}`);
  }
  return rendered;
}

/**
 * A published release ships every required native helper. A local build on an
 * SDK older than a helper needs skips it (apps/server/scripts/lib/
 * nativeHelpers.mjs); that build runs, but publishing it would hand users an
 * app without Apple's on-device dictation.
 */
export function assertReleaseNativeHelpers(manifest) {
  const missing = Object.entries(manifest?.helpers ?? {})
    .filter(([, entry]) => entry?.policy === 'required' && entry?.status !== 'bundled')
    .map(([name, entry]) => `${name} (${entry?.reason ?? 'skipped'})`);
  if (missing.length > 0) {
    throw new Error(
      `This build is missing required native helpers: ${missing.join(', ')}. It was built ` +
        `with the macOS ${manifest?.macosSdk ?? 'unknown'} SDK; build releases with the ` +
        'macOS 26 SDK (Xcode or Command Line Tools 26).'
    );
  }
}

export function assertAppEntitlements(entitlements) {
  for (const key of APP_DEVICE_ENTITLEMENTS) {
    if (entitlements?.[key] !== true) {
      throw new Error(`Signed app is missing required entitlement: ${key}`);
    }
  }
}

/** Inspect the final signature, not merely the plist supplied to codesign. */
export function verifyAppEntitlements(app) {
  const xml = execFileSync('codesign', ['-d', '--entitlements', ':-', app], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const json = execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], {
    input: xml,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  assertAppEntitlements(JSON.parse(json));
}
