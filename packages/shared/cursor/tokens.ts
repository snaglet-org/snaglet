/** Theme token keys the flower may use per role. */
import { THEME_TOKEN_KEYS, type ThemeTokenKey } from '@snaglet/theme';

export const PETAL_TOKENS = [
  'detail',
  'detail-2',
  'chrome',
  'selected',
  'sidebar',
  'field',
  'foreground',
  'color-container-project',
  'color-container-default',
  'color-node-thread',
  'agent',
  'color-node-tool',
  'color-node-memory',
  'color-node-image',
] as const;

export const CENTER_TOKENS = [
  'activity-bar',
  'status-bar',
  'foreground',
  'background',
  'raised',
  'color-node-tool',
  'color-container-default',
  'agent',
  'selected',
  'disabled',
] as const;

/** Eyes, mouth and brows. */
export const FEATURE_TOKENS = ['text', 'border', 'text-muted', 'detail'] as const;

export const CHEEK_TOKENS = [
  'detail',
  'detail-2',
  'color-node-thread',
  'selected',
  'chrome',
  'color-node-image',
] as const;

export const OUTLINE_TOKENS = ['border', 'text', 'text-muted'] as const;

export type ThemeToken = ThemeTokenKey;

const TOKEN_SET: ReadonlySet<string> = new Set(THEME_TOKEN_KEYS);

export function isThemeToken(value: unknown): value is ThemeToken {
  return typeof value === 'string' && TOKEN_SET.has(value);
}
