type Input = Record<string, unknown>;

/**
 * Rejects a call that passes a field belonging to a different op, before any
 * handler runs, so a call never half-means another op.
 *
 * `opFields` is the fields each op reads. `sharedFields` are accepted on every
 * op, and a field that two ops both read is foreign to neither.
 */
export function refuseForeignFields(
  toolName: string,
  op: string,
  input: Input,
  opFields: Readonly<Record<string, readonly string[]>>,
  sharedFields: readonly string[] = []
): void {
  const own = new Set([...sharedFields, ...opFields[op]]);
  for (const [otherOp, fields] of Object.entries(opFields)) {
    if (otherOp === op) continue;
    for (const field of fields) {
      if (!own.has(field) && input[field] !== undefined) {
        throw new Error(
          `${toolName} ${op}: \`${field}\` belongs to op ${otherOp}, not ${op}. Nothing was changed.`
        );
      }
    }
  }
}
