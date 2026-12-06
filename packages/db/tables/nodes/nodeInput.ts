/**
 * Up-front input checks for the node-backed model write paths. Each throws a
 * 400 AppError before any statement runs, so a bad value reaches the caller as
 * a clear client error instead of a PostgreSQL failure part-way through a
 * multi-statement write.
 */

import { AppError } from '@snaglet/shared/utils';
import { ErrorCode } from '@snaglet/shared/types';

export function nodeInputError(message: string): AppError {
  return new AppError(message, ErrorCode.VALIDATION_ERROR, 400);
}

/** Reject a present sort order the integer `nodes.sort_order` column would refuse. */
export function assertSortOrderInput(value: unknown): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw nodeInputError(`sortOrder must be an integer, got ${JSON.stringify(value)}`);
  }
}
