// The user-customizable palette as the app lists it. Keys, default colors,
// labels and descriptions all come from @snaglet/theme.
import {
  defaultTheme,
  THEME_TOKEN_KEYS,
  themeTokenInfo,
  type ThemeTokenGroup,
  type ThemeTokenKey,
} from '@snaglet/theme';

export interface ColorToken {
  name: ThemeTokenKey; // CSS variable name without --
  label: string;
  defaultValue: string;
  /** Shown under the color in the Theme view and to agents in change_color_theme. */
  description: string;
  category: ThemeTokenGroup;
}

export const workspaceColorTokens: ColorToken[] = THEME_TOKEN_KEYS.map((name) => {
  const { label, description, group } = themeTokenInfo[name];
  return { name, label, defaultValue: defaultTheme[name], description, category: group };
});

const inGroup = (group: ThemeTokenGroup): ColorToken[] =>
  workspaceColorTokens.filter((token) => token.category === group);

export const baseColorTokens = inGroup('base');
export const containerColorTokens = inGroup('container');
export const nodeColorTokens = inGroup('node');

export const defaultWorkspaceColors: Record<string, string> = Object.fromEntries(
  workspaceColorTokens.map((token) => [token.name, token.defaultValue])
);
/**
 * The saved-theme change that resets tokens (every token when `names` is left
 * out): each one null, which removes its saved color, so it follows the
 * shipped default from then on, including a later change to that default.
 * The Theme view's resets and change_color_theme's reset both send this.
 * Throws on a name that is not a token.
 */
export function workspaceColorResetPatch(names?: readonly string[]): Record<string, null> {
  const tokens = names ?? Object.keys(defaultWorkspaceColors);
  const unknown = tokens.filter(
    (name) => !Object.prototype.hasOwnProperty.call(defaultWorkspaceColors, name)
  );
  if (unknown.length) throw new Error(`Unknown theme tokens: ${unknown.join(', ')}`);
  return Object.fromEntries(tokens.map((name) => [name, null]));
}
// Renamed tokens and their successors, so a saved theme using an old key still
// loads. 'panel' covered the sidebar, activity bar and status bar too, so it
// seeds all of them.
export const LEGACY_WORKSPACE_COLOR_KEYS: Record<string, readonly string[]> = {
  bg: ['disabled'],
  canvas: ['disabled'],
  fg: ['background'],
  panel: ['foreground', 'sidebar', 'activity-bar', 'status-bar'],
  'color-node-agent': ['agent'],
  // No successor: a saved status-container color is dropped rather than rejected.
  'color-container-status': [],
};
export function migrateWorkspaceColors(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, color] of Object.entries(input)) {
    const successors = LEGACY_WORKSPACE_COLOR_KEYS[key];
    if (!successors) {
      out[key] = color;
      continue;
    }
    for (const next of successors) if (!(next in input) && !(next in out)) out[next] = color;
  }
  return out;
}
export function parseWorkspaceColors(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Theme colors must be an object');
  const result: Record<string, string> = {};
  for (const [key, color] of Object.entries(migrateWorkspaceColors(value) as object)) {
    if (
      !Object.prototype.hasOwnProperty.call(defaultWorkspaceColors, key) ||
      typeof color !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(color)
    )
      throw new Error('Theme colors must use known tokens and six-digit hex values');
    result[key] = color.toLowerCase();
  }
  return result;
}
/**
 * A saved theme as the palette reads it today: renamed tokens carried over to
 * their successors, tokens the palette does not declare dropped rather than
 * failing the whole theme, colors lowercased. Throws when a known token holds
 * anything but six-digit hex.
 */
export function readSavedWorkspaceColors(value: unknown): Record<string, string> {
  const migrated = migrateWorkspaceColors(value);
  if (!migrated || typeof migrated !== 'object' || Array.isArray(migrated))
    return parseWorkspaceColors(migrated);
  return parseWorkspaceColors(
    Object.fromEntries(
      Object.entries(migrated).filter(([name]) =>
        Object.prototype.hasOwnProperty.call(defaultWorkspaceColors, name)
      )
    )
  );
}
