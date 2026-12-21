import { resolveHelperToolPolicy } from '@server/services/subagents/helperInheritance';
import { ThreadParticipants } from '@snaglet/db/tables/thread_participants';
import { AgentActivityLog } from '@snaglet/db/tables/agent_activity_log';
import { parseRule } from '@snaglet/shared/utils/toolRules';
import type { ToolAccessConfig } from '@snaglet/shared/types';
import { GHOST_AGENT_ID } from '@snaglet/shared/constants/systemAgents';
import { MAX_WEB_SEARCH_ACTIONS, WEB_SEARCH_PERMISSION } from '@snaglet/shared/constants/webSearch';
import type {
  WebSearchAction,
  WebSearchData,
  WebSearchMode,
} from '@snaglet/shared/types/webSearch';
import { grantedWebSearchMode } from '@snaglet/shared/utils/webSearch';
import type { SnagletAgent } from '@server/services/AgentService';
import {
  evaluateHeadlessToolCall,
  identifiersMatch,
} from '@server/services/ToolService/lib/toolVisibility';
import { wsService } from '@server/services/WebSocketService';
import { LogsService } from '@server/services/LogsService';

const searchTool = {
  ...WEB_SEARCH_PERMISSION,
  aliases: [],
  parametersSchema: {},
  type: 'builtin' as const,
};
const activeToolIds = new Set([searchTool.id]);

function permitsSearch(access: ToolAccessConfig): boolean {
  // The provider chooses the query after authorization, so scoped rules cannot be enforced.
  for (const entry of [...access.allowList, ...access.denyList]) {
    const { toolId, specifier } = parseRule(entry);
    if (specifier !== null && identifiersMatch(toolId, searchTool, activeToolIds, 'deny'))
      return false;
  }
  return evaluateHeadlessToolCall(access, searchTool, {}, { activeToolIds }).decision === 'allow';
}

export async function resolveWebSearchMode(
  agent: SnagletAgent,
  threadId: string
): Promise<WebSearchMode> {
  const requested = grantedWebSearchMode(
    agent.webSearchMode ?? 'off',
    agent.provider,
    agent.modelId
  );
  if (requested === 'off' || agent.id === GHOST_AGENT_ID) return 'off';

  // A helper searches under its orchestrator's grant in the thread that started it.
  let agentId = agent.id;
  if (agent.parentAgentId) {
    const helper = await resolveHelperToolPolicy(agent.id);
    if (!helper || !permitsSearch(helper.access)) return 'off';
    agentId = helper.orchestrator.id;
    threadId = helper.parentThreadId;
  }
  // Hosted calls cannot pause for approval, so every applicable policy must allow them.
  const policy = await ThreadParticipants.webSearchPolicy(threadId, agentId);
  if (!policy || policy.mode === 'off' || !policy.policies.every(permitsSearch)) return 'off';
  // The stored level, or a helper's orchestrator's, can be lower than this run's copy.
  return policy.mode === 'live'
    ? requested
    : grantedWebSearchMode('cached', agent.provider, agent.modelId);
}

export function createSearchActivity(context: {
  threadId: string;
  sessionId: string;
  agentId: string;
  runId: string;
}) {
  let pending: WebSearchAction[] = [];
  const finished = new Set<string>();
  const open = new Map<string, WebSearchAction>();
  const writes: Promise<void>[] = [];
  function onWebSearch(action: WebSearchAction) {
    if (finished.has(action.id)) return;
    if (action.status === 'in_progress') open.set(action.id, action);
    else open.delete(action.id);
    wsService.broadcastToChannel(context.threadId, {
      type: 'socket:web_search',
      payload: { ...context, action },
    });
    if (action.status === 'in_progress') return;
    finished.add(action.id);
    writes.push(
      AgentActivityLog.logActivity({
        agentId: context.agentId,
        runId: context.runId,
        actionType: 'browse_web',
        triggerType: 'chat_nudge',
        tool: 'provider_web_search',
        toolInput: { id: action.id },
        toolOutput: { ...action, ...(action.status === 'failed' ? { error: true } : {}) },
      }).then(
        () => undefined,
        (error) => {
          LogsService.warn('Failed to log provider search', { error, runId: context.runId });
        }
      )
    );
  }
  // Tool-only replies carry their actions forward until an utterance is saved.
  function forReply(data?: WebSearchData): WebSearchData | undefined {
    if (data?.actions.length) pending = pending.concat(data.actions);
    if (!pending.length) return data;
    return {
      actions: pending,
      citations: data?.citations ?? [],
      ...(data?.searchSuggestions ? { searchSuggestions: data.searchSuggestions } : {}),
    };
  }
  /** Nothing will complete these unfinished actions, or any of them when none are named. */
  function failOpen(ids: Iterable<string> = [...open.keys()]) {
    for (const id of ids) {
      const action = open.get(id);
      if (!action) continue;
      const failed: WebSearchAction = { ...action, status: 'failed' };
      onWebSearch(failed);
      pending.push(failed);
    }
  }
  return {
    onWebSearch,
    forReply,
    markPersisted() {
      pending = [];
    },
    remaining: () => Math.max(0, MAX_WEB_SEARCH_ACTIONS - finished.size),
    /** Actions the provider has started, finished or not. */
    started: () => finished.size + open.size,
    openIds: () => [...open.keys()],
    failOpen,
    flush: () => Promise.all(writes.splice(0)),
  };
}

/** Trimming and pass markers can shift a citation. Never attach it to unrelated text. */
export function visibleWebSearch(
  data: WebSearchData | undefined,
  raw: string,
  visible: string
): WebSearchData | undefined {
  if (!data || raw === visible) return data;
  const offset = raw.indexOf(visible);
  const citations = data.citations.flatMap((citation) => {
    const label = raw.slice(citation.start, citation.end);
    const start = offset >= 0 ? citation.start - offset : visible.indexOf(label);
    if (
      !label ||
      start < 0 ||
      start + label.length > visible.length ||
      (offset < 0 && visible.lastIndexOf(label) !== start)
    )
      return [];
    return [{ ...citation, start, end: start + label.length }];
  });
  return {
    actions: data.actions,
    citations,
    ...(data.searchSuggestions ? { searchSuggestions: data.searchSuggestions } : {}),
  };
}
