import { spawn, type ChildProcess } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(PACKAGE_DIR, 'src');

let debounceTimer: NodeJS.Timeout | undefined;
let generation: ChildProcess | undefined;
let rerunRequested = false;

function runGenerator(): void {
  if (generation) {
    rerunRequested = true;
    return;
  }

  // Windows installs pnpm as a .cmd shim, which only a shell can run.
  generation = spawn('pnpm', ['run', 'generate'], {
    cwd: PACKAGE_DIR,
    env: process.env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  generation.on('error', (error) => {
    generation = undefined;
    process.exitCode = 1;
    console.error(`@snaglet/theme: could not run the generator: ${error.message}`);
  });

  generation.on('exit', (code) => {
    generation = undefined;
    process.exitCode = code ?? 1;
    if (rerunRequested) {
      rerunRequested = false;
      runGenerator();
    }
  });
}

runGenerator();

const watcher = watch(SOURCE_DIR, { recursive: true }, (_eventType, filename) => {
  if (!filename || !filename.endsWith('.ts')) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runGenerator, 75);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    watcher.close();
    if (!generation?.killed) generation?.kill(signal);
  });
}

console.log('@snaglet/theme: watching src/.');
