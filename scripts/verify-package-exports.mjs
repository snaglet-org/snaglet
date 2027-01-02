#!/usr/bin/env node
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packages = [
  { directory: 'shared', name: '@snaglet/shared' },
  { directory: 'db', name: '@snaglet/db' },
  { directory: 'snaglet-sdk', name: '@snaglet/sdk' },
  { directory: 'theme', name: '@snaglet/theme' },
];
const tempRoot = join(repoRoot, 'dist', '.package-exports-smoke');
const tempModules = join(tempRoot, 'node_modules', '@snaglet');

await rm(tempRoot, { recursive: true, force: true });

try {
  await mkdir(tempModules, { recursive: true });
  for (const packageInfo of packages) {
    const sourceManifest = JSON.parse(
      await readFile(join(repoRoot, 'packages', packageInfo.directory, 'package.json'), 'utf8')
    );
    const compiledDirectory = join(repoRoot, 'dist', packageInfo.directory);
    const stagedDirectory = join(tempModules, packageInfo.name.split('/')[1]);
    await cp(compiledDirectory, stagedDirectory, { recursive: true });
    const compiledTarget = (target) =>
      (typeof target === 'string' ? target : target.default)
        .replace(/^\.\/src\//, './')
        .replace(/\.ts$/, '.js');
    const exportsMap = Object.fromEntries(
      Object.entries(sourceManifest.exports).map(([specifier, target]) => [
        specifier,
        compiledTarget(target),
      ])
    );
    await writeFile(
      join(stagedDirectory, 'package.json'),
      JSON.stringify({ name: packageInfo.name, type: 'module', exports: exportsMap }, null, 2)
    );
  }
  const entry = join(tempRoot, 'verify.mjs');
  await writeFile(
    entry,
    [
      "await import('@snaglet/shared/constants');",
      "await import('@snaglet/shared/cursor');",
      "await import('@snaglet/shared/types');",
      "await import('@snaglet/shared/utils');",
      "await import('@snaglet/db');",
      "await import('@snaglet/db/db');",
      "await import('@snaglet/db/actorMember');",
      "await import('@snaglet/db/adapters/postgres');",
      "await import('@snaglet/db/migrations');",
      "await import('@snaglet/db/runtime/postgres/binaries');",
      "await import('@snaglet/db/runtime/postgres/runtime');",
      "await import('@snaglet/db/runtime/postgres/version');",
      "await import('@snaglet/sdk');",
      "const theme = await import('@snaglet/theme');",
      "if (theme.defaultTheme.background !== '#0a0a0a') throw new Error('@snaglet/theme default');",
      "await import('@snaglet/theme/stylesheet');",
      "console.log('compiled package exports verified');",
    ].join('\n')
  );
  await import(pathToFileURL(entry).href);
  // The workspace resolves @snaglet/theme to its TypeScript source, which Node loads as is.
  for (const source of ['index.ts', 'stylesheet.ts']) {
    await import(pathToFileURL(join(repoRoot, 'packages', 'theme', 'src', source)).href);
  }
  console.log('theme source exports verified');
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
