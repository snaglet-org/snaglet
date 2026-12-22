import type { ToolAccessConfig } from '@snaglet/shared/types';

export function isToolAccessEqual(left: ToolAccessConfig, right: ToolAccessConfig): boolean {
  if (left.mode !== right.mode) return false;
  if (left.allowList.length !== right.allowList.length) return false;
  if (left.denyList.length !== right.denyList.length) return false;

  for (let i = 0; i < left.allowList.length; i += 1) {
    if (left.allowList[i] !== right.allowList[i]) return false;
  }
  for (let i = 0; i < left.denyList.length; i += 1) {
    if (left.denyList[i] !== right.denyList[i]) return false;
  }

  return true;
}
