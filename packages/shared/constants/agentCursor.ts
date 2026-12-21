/**
 * Agent cursor: the events, timings and sizes the server tool, the cursor
 * overlays and the approval prompts share. Each agent's flower is drawn from
 * its `cursorSpec` (packages/shared/cursor).
 */

import type { EmotionId } from '../cursor/emotions';

export type AgentCursorState = 'idle' | 'move' | 'click' | 'drag' | 'waiting' | 'hidden';

/**
 * Realtime event the server broadcasts so the overlay can draw an agent's
 * cursor. Coordinates are screen pixels (top-left origin, logical points).
 */
export interface AgentCursorEvent {
  agentId: string;
  name: string;
  state: AgentCursorState;
  x: number;
  y: number;
  /** One-line reason shown beside the flower. */
  label?: string;
  /** Who holds the real cursor right now (agent id), or null when free. */
  holderAgentId: string | null;
  /** True while the system-wide overlay is running; the in-app overlay then stands down. */
  systemOverlay?: boolean;
  /** Face to show while the event is fresh (the overlay reverts to neutral after ~3.5s). */
  emotion?: EmotionId;
  /**
   * Set only by CursorEmotionService emissions (never by action events); tells the
   * renderer who owns the visible label. `start` supplies the narration (e.g. an Ask's
   * question) and takes ownership of it; `renew` refreshes the face without replacing
   * a newer action event; `settle` clears the face and clears the narration only while
   * it is still owned by the emotion.
   */
  emotionUpdate?: 'start' | 'renew' | 'settle';
  /** One-shot visual animation; never moves the real pointer. */
  animation?: AvatarEmote;
  animationId?: string;
  /** Visual glide for this move, in ms, with linear easing (scripted choreography). Absent = default ease. */
  glideMs?: number;
  /** Cursor session this event belongs to; the person's hide/park choice lasts one session. */
  session?: string;
  /** The person hid this flower for the rest of the session (its × or dragged off the edge). */
  dismissed?: true;
  /** The person parked this flower here (screen points, like x/y); it stops following the pointer. */
  parkedAt?: { x: number; y: number };
}

export const AGENT_CURSOR_EVENT = 'agent:cursor';

/**
 * Broadcast when the person hides or parks a flower, so every overlay (the in-app one and
 * the system-wide page) applies it at once. Later cursor events of the same session carry
 * the same choice, so an overlay that opens mid-session still applies it.
 */
export const AGENT_CURSOR_FLOWER_EVENT = 'agent:cursor-flower';

export interface AgentCursorFlowerEvent {
  agentId: string;
  session: string;
  dismissed: boolean;
  parkedAt: { x: number; y: number } | null;
}

/** One live session's choice, as GET /api/computer/cursor/flowers lists it for a resync. */
export interface AgentCursorFlowerState extends AgentCursorFlowerEvent {
  /** The session's last event went to the system-wide overlay (the in-app one stands down). */
  systemOverlay: boolean;
}

/**
 * A cursor session ends after this long without an event for the agent, and every overlay
 * drops the flower then. A flower never takes the mouse once its last event is this old.
 */
export const CURSOR_SESSION_IDLE_MS = 120_000;

/**
 * Every flower takes the mouse (hover ×, drag) only once no flower has moved for this long:
 * one agent's action makes all flowers click-through, so a still flower is never under
 * another agent's next click, and a flower still gliding or left behind by a jump never
 * sits under its own agent's.
 */
export const FLOWER_SETTLE_MS = 1000;

/**
 * The part of a flower that takes the mouse, relative to its anchor (the click point), in
 * px (= screen points): the 80 px avatar box, which starts 62 up-left of the anchor, cut
 * off 8 px above the anchor so it never covers the spot the agent clicks. The × sits in its
 * top-right corner. The overlays draw it from these numbers and the server mirrors them.
 */
export const FLOWER_GRIP = { left: -62, top: -62, right: 18, bottom: -8 } as const;

/** Waiting flowers line up from the bottom-right corner (anchor positions, px). */
export const FLOWER_CORNER = { margin: 28, spacing: 36, rise: 40 } as const;

/**
 * Before posting mouse input while a flower may be taking the mouse at that point, the
 * server emits the cursor event and waits this long, so every overlay (including the native
 * overlay's 100 ms page poll) has made every flower click-through again. Keep it well under
 * FLOWER_SETTLE_MS.
 */
export const FLOWER_HANDOFF_MS = 400;

/** How long an event's flower must stay still before it takes the mouse: settle time plus its glide. */
export function flowerSettleMs(event: Pick<AgentCursorEvent, 'glideMs'>): number {
  const glide = Number.isFinite(event.glideMs) ? Math.max(0, event.glideMs as number) : 0;
  return FLOWER_SETTLE_MS + glide;
}

/**
 * Whether an event restarts the flower's settle time. Every event does except the
 * emotion service's face refreshes, which keep the flower where it is and never come
 * before input.
 */
export function resetsFlowerSettle(event: Pick<AgentCursorEvent, 'emotionUpdate'>): boolean {
  return !event.emotionUpdate;
}

/**
 * Cursor approval — before an agent's first `claim` the user is asked in the
 * app. The server broadcasts a request, the app answers over HTTP
 * (POST /api/computer/approval), and the server broadcasts the resolution.
 */
export const AGENT_CURSOR_REQUEST_EVENT = 'agent:cursor-request';
export const AGENT_CURSOR_REQUEST_RESOLVED_EVENT = 'agent:cursor-request-resolved';

export type CursorApprovalDecision = 'allow' | 'allow-session' | 'deny';

export interface AgentCursorRequestEvent {
  requestId: string;
  /** What is being approved. Absent means the desktop cursor. */
  kind?: 'cursor' | 'browser' | 'handoff';
  /** For kind 'handoff': `reason` is the step the user should finish in the browser window. */
  /** For kind 'browser': the browser profile the agent wants to use. */
  profile?: string;
  agentId: string;
  name: string;
  reason?: string;
  /** Epoch ms after which the request times out and the agent is told no answer came. */
  expiresAt: number;
}

export interface AgentCursorRequestResolvedEvent {
  requestId: string;
  decision: CursorApprovalDecision | 'timeout';
}

export const AVATAR_EMOTES = ['spin', 'hyper', 'laugh', 'cry', 'celebrate', 'angry'] as const;
export type AvatarEmote = (typeof AVATAR_EMOTES)[number];
