import { spawnSync } from 'node:child_process';

const suites = [
  'tests/build/build-profiles.test.ts',
  'tests/build/native-helpers.test.ts',
  'tests/build/packaged-app-smoke.test.ts',
  'tests/build/desktop-build-sdk.test.ts',
  'tests/build/rust-toolchain.test.ts',
  'tests/build/desktop-bundle-no-console.test.ts',
  'tests/build/no-colocated-jest-tests.test.ts',
  'tests/build/preview-scratch.test.ts',
  'tests/build/ensure-dev-env.test.ts',
  'tests/build/release-contracts.test.ts',
  'tests/build/release-updater.test.ts',
  'tests/build/release-tags.test.ts',
  'tests/build/release-notes.test.ts',
  'tests/build/pr-rules.test.ts',
  'tests/build/docs-gate.test.ts',
  'tests/build/db-chain.test.ts',
  'tests/build/install-app.test.ts',
];

const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', ...suites, ...process.argv.slice(2)],
  {
    stdio: 'inherit',
  }
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
