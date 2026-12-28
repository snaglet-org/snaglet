export interface FindReplaceResult {
  updated: string;
  occurrences: number;
}

/** Replace `oldText` with `newText`, requiring exactly one match in `content`. */
export function findAndReplace(
  content: string,
  oldText: string,
  newText: string
): FindReplaceResult {
  if (!oldText) {
    throw new Error('old_text is required');
  }
  if (oldText === newText) {
    throw new Error('old_text and new_text must be different');
  }

  const occurrences = content.split(oldText).length - 1;
  if (occurrences === 0) {
    throw new Error('old_text not found in content');
  }
  if (occurrences > 1) {
    throw new Error(
      `old_text appears multiple times. Provide more specific context to match exactly once. Found ${occurrences} matches.`
    );
  }

  // A function replacement keeps `$&`, `$$` and similar in new_text literal.
  return { updated: content.replace(oldText, () => newText), occurrences };
}
