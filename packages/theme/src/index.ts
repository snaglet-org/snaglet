/**
 * @snaglet/theme: Snaglet's color theme as data.
 *
 * `defaultTheme` is the single source of truth for the app's default palette.
 * CSS and SCSS outputs are generated from this file by `scripts/generate.ts`.
 *
 * No runtime dependencies, so the app, the server and the website can all
 * read the same values.
 */

/**
 * The palette's token keys, in the Theme view's order: the base palette, the
 * two container colors, then the node kinds. They are the keys a saved theme
 * uses (`appearance.colors`), the keys of the `change_color_theme` tool, and
 * the names of the CSS custom properties that paint them (`--<key>`).
 */
export const THEME_TOKEN_KEYS = [
  'disabled',
  'background',
  'foreground',
  'activity-bar',
  'sidebar',
  'status-bar',
  'raised',
  'chrome',
  'field',
  'selected',
  'text',
  'text-muted',
  'line',
  'border',
  'detail',
  'detail-2',
  'color-container-project',
  'color-container-default',
  'color-node-doc',
  'color-node-thread',
  'agent',
  'color-node-tool',
  'color-node-memory',
  'color-node-image',
  'color-node-file',
  'color-node-folder',
] as const;

export type ThemeTokenKey = (typeof THEME_TOKEN_KEYS)[number];

/** The Theme view's three sections. */
export type ThemeTokenGroup = 'base' | 'container' | 'node';

export interface ThemeTokenInfo {
  label: string;
  /** What the color paints on screen, in plain words, most visible first. */
  description: string;
  group: ThemeTokenGroup;
}

/** The name, description and section of every theme token, as people and agents read them. */
export const themeTokenInfo: Readonly<Record<ThemeTokenKey, ThemeTokenInfo>> = {
  disabled: {
    label: 'Disabled',
    description:
      'The dim veil behind dialogs, the search palette and image previews. Also blended into faded text (placeholders, disabled buttons) and soft shadows.',
    group: 'base',
  },
  background: {
    label: 'Background',
    description:
      'The main page inside every pane, behind docs, chats, tables and the calendar. Also the text on accent-colored buttons and tooltips.',
    group: 'base',
  },
  foreground: {
    label: 'Foreground',
    description:
      'Fill of pop-up panels, menus and cards: right-click menus, the search palette, date pickers, dialogs, your own chat bubbles, table header rows in docs and chats, and board columns.',
    group: 'base',
  },
  'activity-bar': {
    label: 'Activity Bar',
    description:
      'Background of the narrow strip of icons on the far left edge of the window. The icons themselves use Detail 2.',
    group: 'base',
  },
  sidebar: {
    label: 'Sidebar',
    description:
      'Background of the panel beside the activity bar that holds the workspace tree and the other sidebar lists. Its header strip mixes in some Selected.',
    group: 'base',
  },
  'status-bar': {
    label: 'Status Bar',
    description:
      'Background of the thin strip along the bottom of the window that shows connection, agent and notification status. Its text uses Text Muted.',
    group: 'base',
  },
  raised: {
    label: 'Raised',
    description:
      'Fill of ordinary buttons, the box you type chat messages into, the find bar and small badges. Also blended into every hover highlight.',
    group: 'base',
  },
  chrome: {
    label: 'Chrome',
    description:
      "The title bar across the top of each pane, with the back and forward buttons and the item's path. The focused pane's bar mixes in Selected.",
    group: 'base',
  },
  field: {
    label: 'Field',
    description:
      'Inside of text boxes, dropdowns and date fields. Also chat code blocks, the code editor, switches turned off and the pale fill of error and warning notes.',
    group: 'base',
  },
  selected: {
    label: 'Selected',
    description:
      'Highlight for chosen things: the selected sidebar row, active tabs, switches turned on, pressed buttons, highlighted text and the spot a dragged item will land. Also tints hover highlights.',
    group: 'base',
  },
  text: {
    label: 'Text',
    description:
      'The color of almost all words: doc and chat text, headings, names in the sidebar tree, button and menu labels, and pane titles.',
    group: 'base',
  },
  'text-muted': {
    label: 'Text Muted',
    description:
      "Secondary words and small icons: timestamps, hints, labels, status bar text, the item's path in pane title bars, and close, copy and add buttons.",
    group: 'base',
  },
  line: {
    label: 'Line',
    description:
      'The thin lines everywhere: the edges of the sidebar, status bar and each pane, and the outlines of inputs, buttons, cards, menus and table cells.',
    group: 'base',
  },
  border: {
    label: 'Border',
    description:
      'Strong outlines: the thick frame around the focused pane in a split view, the line between split panes, the shaded edge of buttons, and most other scrollbars.',
    group: 'base',
  },
  detail: {
    label: 'Detail',
    description:
      "Main accent: main buttons, links, checkboxes, the hovered right-click menu item, tooltips, focus outlines (including the focused pane's), find highlights, warnings, and scrollbars in the sidebar, docs and chats.",
    group: 'base',
  },
  'detail-2': {
    label: 'Detail 2',
    description:
      'Second accent: the activity bar icons, table icons and expand arrows in the sidebar tree, sidebar section titles, and tab labels that are not selected.',
    group: 'base',
  },
  'color-container-project': {
    label: 'Project',
    description:
      "Project icons in the sidebar tree, container views and pane title bars, the small 'project' badge, and the top stripe of a focused project pane.",
    group: 'container',
  },
  'color-container-default': {
    label: 'Default',
    description:
      'Icons of plain containers (not projects) in the sidebar tree, container views and pane title bars.',
    group: 'container',
  },
  'color-node-doc': {
    label: 'Doc',
    description:
      'Doc icons in the sidebar tree, container views, pane title bars and search results, and the colored doc links (chips) in docs and chats.',
    group: 'node',
  },
  'color-node-thread': {
    label: 'Thread',
    description:
      'Thread icons and thread links (chips) across the app. Also the error and delete color: error messages, failed runs, delete buttons and memory chips.',
    group: 'node',
  },
  agent: {
    label: 'Agent',
    description:
      "The little mood bubble on agents' flower pictures (like … or ?), the frame behind an uploaded agent picture, and @-mention chips for agents and people.",
    group: 'node',
  },
  'color-node-tool': {
    label: 'Tool',
    description:
      "Tool icons in the sidebar's Tools list. Also the 'red' option color in table select fields.",
    group: 'node',
  },
  'color-node-memory': {
    label: 'Memory',
    description:
      "Used in only a few spots: one of the automatic calendar colors and some agents' flower pictures. Memory chips use the Thread color instead.",
    group: 'node',
  },
  'color-node-image': {
    label: 'Image',
    description:
      "Image icons in the sidebar tree, container views and pane title bars. Also the 'red' calendar color.",
    group: 'node',
  },
  'color-node-file': {
    label: 'File',
    description:
      'File chips in docs and chats, and file icons in the sidebar tree, search results and pane title bars.',
    group: 'node',
  },
  'color-node-folder': {
    label: 'Folder',
    description:
      'Folder chips in docs and chats, and folder icons in the sidebar tree and search results.',
    group: 'node',
  },
};

/** A six-digit, lowercase hex color: `#rrggbb`. */
export type HexColor = `#${string}`;

/** A color for every theme token. */
export type ThemePalette = Readonly<Record<ThemeTokenKey, HexColor>>;

/** The default theme's name, as the Theme view shows it. */
export const DEFAULT_THEME_NAME = 'Soft Pastel Garden';

/**
 * The default theme: what a fresh install shows and what every reset returns
 * to. Dark, whatever the operating system's light or dark setting.
 */
export const defaultTheme: ThemePalette = Object.freeze({
  disabled: '#2a2a2a',
  background: '#0a0a0a',
  foreground: '#1a1a1a',
  'activity-bar': '#0f0f0f',
  sidebar: '#0f0f0f',
  'status-bar': '#0f0f0f',
  raised: '#1a1a1a',
  chrome: '#0f0f0f',
  field: '#1e1e1e',
  selected: '#f5b398',
  text: '#f5f5f5',
  'text-muted': '#a1a1a1',
  line: '#f5d5e8',
  border: '#e291b5',
  detail: '#e291b5',
  'detail-2': '#d4a5d6',
  'color-container-project': '#b8e6d5',
  'color-container-default': '#d4e8e1',
  'color-node-doc': '#9ed4d1',
  'color-node-thread': '#f5b398',
  agent: '#e291b5',
  'color-node-tool': '#e8c4a6',
  'color-node-memory': '#d4a5d6',
  'color-node-image': '#f5b398',
  'color-node-file': '#ff80b7',
  'color-node-folder': '#fceee8',
});

/**
 * Colors a saved theme cannot change, keyed like the palette: the CSS custom
 * property without its `--`.
 */
export const fixedColors = Object.freeze({
  'color-success': '#8ab99a',
  'color-status-online': '#ffffff',
  'color-node-container': '#25778b',
  'color-select-pink': '#f982b0',
  'color-select-gray': '#b6afb3',
  'color-select-yellow': '#ffdb57',
  'color-select-orange': '#f9a658',
  'color-select-purple': '#8a79c7',
} as const satisfies Record<string, HexColor>);

/** Ink for a mark on a color that neither the theme's text nor its background reads on. */
export const contrastInk = Object.freeze({
  light: '#ffffff',
  dark: '#111111',
} as const satisfies Record<string, HexColor>);

const lightDefaults: ThemePalette = Object.freeze({
  ...defaultTheme,
  'color-node-file': '#28649b',
  'color-node-folder': '#885715',
});

function colorScheme(background: string, text: string): 'dark' | 'light' {
  return relativeLuminance(background) < relativeLuminance(text) ? 'dark' : 'light';
}

/** Defaults for missing colors, including themes saved before files and folders had colors. */
export function themeDefaults(colors: {
  background?: string | null;
  text?: string | null;
}): ThemePalette {
  const scheme = colorScheme(
    colors.background ?? defaultTheme.background,
    colors.text ?? defaultTheme.text
  );
  return scheme === 'light' ? lightDefaults : defaultTheme;
}

// Contrast

/** WCAG AA contrast for body text. */
export const TEXT_CONTRAST = 4.5;
/** WCAG AA contrast for UI components (outlines, focus rings, icons). */
export const UI_CONTRAST = 3;

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 to 1) of a `#rrggbb` color. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio (1 to 21) between two `#rrggbb` colors. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * `weight` (0 to 1) of `color` mixed over `base`, per sRGB channel: what
 * `color-mix(in srgb, color weight%, base)` paints.
 */
export function mixHex(color: string, weight: number, base: string): HexColor {
  const a = channels(color);
  const b = channels(base);
  const mixed = a.map((channel, i) =>
    Math.round(channel * weight + b[i]! * (1 - weight))
      .toString(16)
      .padStart(2, '0')
  );
  return `#${mixed.join('')}`;
}

// Derived tokens

/**
 * Values the stylesheet derives from a palette rather than storing: the
 * stylesheet ships them for the default theme, and the app sets them again
 * for a saved theme, so any palette stays readable.
 */
export interface DerivedThemeTokens {
  /** `--on-selected`: text on the Selected color, the palette's text or background, whichever reads better. */
  'on-selected': 'var(--text)' | 'var(--background)';
  /**
   * `--accent-on-selected`: accent glyphs and badges on the Selected color:
   * Detail where it stands out there (3:1), otherwise the on-Selected text.
   */
  'accent-on-selected': 'var(--detail)' | 'var(--on-selected)';
  /** `--hover-mix`: how much Selected tints Raised under a hovered row. */
  'hover-mix': `${number}%`;
  /** `--hover-mix-soft`: the lighter hover tint of large surfaces. */
  'hover-mix-soft': `${number}%`;
  /** The CSS `color-scheme`, for native controls: dark when the background is darker than the text. */
  'color-scheme': 'dark' | 'light';
}

/** The strongest hover tint, and the share of it the soft hover uses. */
const HOVER_MIX_MAX = 58;
const HOVER_MIX_MIN = 12;
const HOVER_SOFT_SHARE = 42 / 58;

/**
 * The derived tokens for `palette`. The hover tint is the strongest one (at
 * most 58 %) under which both Text and Text Muted keep 4.5:1, so a light
 * palette keeps its full tint and a dark one gets a quieter one; it never
 * drops below 12 %, so a hover always shows.
 */
export function deriveThemeTokens(
  palette: Readonly<Record<ThemeTokenKey, string>>
): DerivedThemeTokens {
  const { selected, raised, text, background } = palette;
  const muted = palette['text-muted'];
  const onSelected =
    contrastRatio(background, selected) > contrastRatio(text, selected)
      ? 'var(--background)'
      : 'var(--text)';
  let hover = HOVER_MIX_MAX;
  while (hover > HOVER_MIX_MIN) {
    const surface = mixHex(selected, hover / 100, raised);
    const readable = [text, muted].every((ink) => contrastRatio(ink, surface) >= TEXT_CONTRAST);
    if (readable) break;
    hover -= 2;
  }
  return {
    'on-selected': onSelected,
    'accent-on-selected':
      contrastRatio(palette.detail, selected) >= UI_CONTRAST
        ? 'var(--detail)'
        : 'var(--on-selected)',
    'hover-mix': `${hover}%`,
    'hover-mix-soft': `${Math.round(hover * HOVER_SOFT_SHARE)}%`,
    'color-scheme': colorScheme(background, text),
  };
}
