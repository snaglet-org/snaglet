/**
 * Type definitions for tools and per-agent tool resolution.
 */

import type {
  ToolAvailability,
  ToolExecutionMetadata,
  ToolRow as SharedToolRow,
} from '@snaglet/shared/types';

/**
 * Tool row as the list/describe and tool-workspace save/deploy payloads
 * deliver it: the shared persisted row (packages/shared/types/tools.ts)
 * decorated server-side with `availability` and the static
 * ToolExecutionMetadata fields (contextRequirement / destructive /
 * dispatchOnly — absent for MCP/external tools and unmarked builtins; treat
 * absence as 'none' / false).
 */
export interface ToolRow extends SharedToolRow, ToolExecutionMetadata {
  availability: ToolAvailability;
}
