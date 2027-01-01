/** Top-level tool categories, in the order the Tools sidebar lists them. */
export const TOOL_CATEGORY_ROOTS = [
  'workspace',
  'system',
  'custom',
  'integrations',
  'media',
  'web',
] as const;

/** The root that holds user-created tools. No built-in tool folder lives under it. */
export const CUSTOM_TOOL_CATEGORY_ROOT = 'custom';

/** Nests a custom tool's declared category beneath the Custom root. */
export function customToolCategoryPath(declared: unknown): string {
  const segments =
    typeof declared === 'string'
      ? declared
          .split('/')
          .map((segment) => segment.trim())
          .filter(Boolean)
      : [];
  if (segments[0]?.toLowerCase() === CUSTOM_TOOL_CATEGORY_ROOT) segments.shift();
  return [CUSTOM_TOOL_CATEGORY_ROOT, ...segments].join('/');
}
