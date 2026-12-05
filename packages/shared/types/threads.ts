/** Thread types and limits shared by the server and the desktop UI. */

export type ThreadDispatchMode = 'all' | 'mentioned';

/**
 * Longest a thread title may be. A fork prefills the title from the source
 * (agent name + date), and a pasted or edited title could run long, so the
 * fork route clamps to this and the dialog's input stops typing past it.
 */
export const THREAD_TITLE_MAX_LENGTH = 200;
