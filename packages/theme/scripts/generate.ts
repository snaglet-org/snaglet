/** Writes @snaglet/theme's stylesheets and JSON palette to dist/theme from src/. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultTheme } from '../src/index';
import { renderThemeCss, renderTokensScss } from '../src/stylesheet';

const OUTPUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../dist/theme'
);

/** Every generated file, by name, with its content. */
export function renderThemeFiles(): Record<string, string> {
  return {
    'theme.css': renderThemeCss(),
    'tokens.scss': renderTokensScss(),
    // The desktop shell reads this at compile time (apps/desktop/src-tauri/src/theme.rs).
    'defaultTheme.json': `${JSON.stringify(defaultTheme, null, 2)}\n`,
  };
}

function main(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const files = renderThemeFiles();
  for (const [file, content] of Object.entries(files))
    writeFileSync(path.join(OUTPUT_DIR, file), content);
  console.log(`@snaglet/theme: wrote ${Object.keys(files).join(', ')} to dist/theme.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
