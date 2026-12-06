/**
 * How a tool-access rule entry names a tool: narrow allow, broad deny.
 *  - An entry naming a tool's id applies to that tool.
 *  - A tool's display name (`Shell`) names the tool on both sides: an allow
 *    only when it matches exactly, a deny in any case (see ruleNamesTool).
 *  - A tool's definition names (`aliases` on its definition, e.g. shell's
 *    `bash`/`terminal`) count on the deny side only (see isPlainNameAlias).
 */
import { parseRule } from './toolRules';

/** The param every merged tool uses to select its operation. */
export const TOOL_OP_PARAM = 'op';

export interface RuleNameOptions {
  /** Ids that are live catalog rows; they keep their exact meaning. */
  activeToolIds?: ReadonlySet<string>;
}

/**
 * True when `id` is one of a tool's own definition names (its definition's
 * `aliases`, e.g. shell's `bash`) and not a live tool id. Such a name denies
 * the tool it names everywhere and never allows it, so it can only narrow
 * access.
 */
export function isPlainNameAlias(
  id: string,
  definitionAliases: readonly string[] | null | undefined,
  options: RuleNameOptions = {}
): boolean {
  if (!definitionAliases || definitionAliases.length === 0) return false;
  const lower = id.toLowerCase();
  if (!definitionAliases.some((alias) => alias.toLowerCase() === lower)) return false;
  return !options.activeToolIds?.has(id);
}

/** Which list a rule entry sits in. */
export type ToolRuleSide = 'allow' | 'deny';

/**
 * True when a rule entry's tool id `id` names `tool` by its own id or its
 * display name (`ToolRow.name`, e.g. `Shell` for shell). Every access path
 * reads entries through this one rule: tool visibility, chat dispatch, the
 * action gateway, `/api/tools/execute` and the tool-access editor. Narrow
 * allow, broad deny:
 *  - an allow entry names the tool only when it is the id or the display name
 *    exactly (`allow: Shell` grants shell, `allow: SHELL` grants nothing);
 *  - a deny entry names it by either in any case (`deny: SHELL` blocks shell).
 * Definition names (`bash`) are not read here: they only ever deny
 * (isPlainNameAlias). A live tool id keeps its own meaning.
 */
export function ruleNamesTool(
  id: string,
  tool: { readonly id: string; readonly name?: string | null },
  side: ToolRuleSide,
  options: RuleNameOptions = {}
): boolean {
  if (id === tool.id) return true;
  if (options.activeToolIds?.has(id)) return false;
  const name = tool.name ?? '';
  if (side === 'allow') return name !== '' && id === name;
  const lower = id.toLowerCase();
  return lower === tool.id.toLowerCase() || (name !== '' && lower === name.toLowerCase());
}

export type BareDenyVerdict =
  | { decision: 'allow' }
  | { decision: 'deny'; rule: string; reason: string };

/**
 * Deny when a bare deny entry names `toolId`. An entry with a specifier
 * (`shell(rm:*)`) is left to the guard engine, which matches the command.
 */
export function evaluateBareDeny(denyList: readonly string[], toolId: string): BareDenyVerdict {
  const entry = denyList.find((candidate) => {
    const rule = parseRule(candidate);
    return rule.toolId === toolId && rule.specifier === null;
  });
  if (entry === undefined) return { decision: 'allow' };
  return {
    decision: 'deny',
    rule: entry,
    reason: `Blocked by tool-access policy: \`${toolId}\` is denied for you (rule \`${entry}\`).`,
  };
}

/** Read the op a call's input selects. */
export function readToolOp(input: Record<string, unknown>): string | null {
  const value = input[TOOL_OP_PARAM];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
