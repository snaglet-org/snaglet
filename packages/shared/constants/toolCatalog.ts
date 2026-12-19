/**
 * The stable, every-turn tool catalog.
 *
 * Tool definitions still carry a `tier` for display and migration
 * compatibility, but provider advertisement is governed by this one explicit
 * set. Keep changes deliberate: every entry adds its full JSON schema to each
 * model request.
 *
 * The array order is the order core tools are sent to the model, most-used
 * first. Non-core tools follow in catalog order.
 *
 * ON_DEMAND_BUILTIN_TOOL_ORDER lists the other built-in tools, used on
 * demand: their schemas are not sent, but the system prompt names each one in
 * one line (builtinToolsBlock), so an agent reaches it in two calls, `tool` op schema then the `action` gateway. An agent
 * without `action` gets them advertised natively instead (AgentToolResolver).
 */
export const CORE_TOOL_ORDER: readonly string[] = Object.freeze([
  'action',
  'search',
  'file',
  'shell',
  'doc',
  'table',
  'memory',
  'get_current_datetime',
  'tool',
  'ask',
  'web_fetch',
  // Advertised only to agents with a skill assigned (AgentToolResolver).
  'skill',
]);

/**
 * Built-in tools named in the system prompt's "More built-in tools" block
 * instead of sent as schemas, in the order the block lists them. Disjoint
 * from CORE_TOOL_ORDER.
 */
export const ON_DEMAND_BUILTIN_TOOL_ORDER: readonly string[] = Object.freeze([
  'thread',
  'subagent',
  'calendar',
  'automation',
  'node',
  'container',
  'agent',
  'hook',
  'custom_tool',
  'mcp',
  'model',
  'update_plan',
  'resolve_path',
  'orient',
]);

/** Membership view of ON_DEMAND_BUILTIN_TOOL_ORDER. */
export const ON_DEMAND_BUILTIN_TOOL_IDS: ReadonlySet<string> = new Set(
  ON_DEMAND_BUILTIN_TOOL_ORDER
);

/**
 * Membership view of CORE_TOOL_ORDER. Order lives only in CORE_TOOL_ORDER:
 * the advertised set is sorted by it, so the cached tools prefix is
 * the same for every agent regardless of DB `sort_order`.
 */
export const CORE_TOOL_IDS: ReadonlySet<string> = new Set(CORE_TOOL_ORDER);

/**
 * Tools every tool-capable agent always has, whatever its allow or deny list:
 * `tool` (search and schema) to find tools and `get_current_datetime` to tell the time.
 * No allow or deny entry gates them, by id or any other name: tool
 * visibility, the call-time permission check and chat dispatch all exempt
 * them (server `alwaysAvailableTools.ts`), and the tool-access editor shows
 * them as always available.
 */
export const ALWAYS_AVAILABLE_TOOL_IDS: ReadonlySet<string> = new Set([
  'tool',
  'get_current_datetime',
]);

/**
 * Powerful process/filesystem primitives are core only when the agent's
 * effective access policy grants them. The other core tools remain visible in
 * allow-list mode and follow the existing call-time escalation behavior.
 */
export const ACCESS_GATED_CORE_TOOL_IDS: ReadonlySet<string> = new Set(['shell']);

/**
 * Tools a subagent helper (agents.parent_agent_id set) never gets,
 * whatever its access mode: no nesting, no memory writes, no questions to a
 * user who may not be watching its hidden thread. Removed at tool
 * resolution, so neither the advertised catalog nor allow-list escalation
 * can reach them.
 */
export const SUBAGENT_DENIED_TOOL_IDS: ReadonlySet<string> = new Set([
  'subagent',
  'memory',
  'ask',
  // Helpers are short-lived and hidden; scheduled wakes belong to their orchestrator.
  'automation',
]);
