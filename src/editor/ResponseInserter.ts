/**
 * ResponseInserter.ts — Document transaction handling for inline responses.
 *
 * Replaces a // WA comment line with Claude's response text.
 * All document mutations go through view.dispatch() — never direct text mutation.
 *
 * Position safety: reads {from, to} from the StateField rather than from a
 * captured variable. The StateField has been mapping positions forward through
 * every transaction since the comment was detected, so the positions here
 * reflect wherever the comment line currently sits in the document.
 */

import type { EditorView } from '@codemirror/view';
import { removeProcessingEffect, getPendingComment } from './DecorationManager';

/**
 * Inserts Claude's response into the document at the current position of the
 * pending comment identified by `id`, replacing the comment line entirely.
 *
 * Called from the async bridge callback — safely outside the CM6 update cycle.
 */
export function insertResponse(view: EditorView, id: string, text: string): void {
  const mark = getPendingComment(view.state, id);

  if (!mark) {
    // Comment was already removed (e.g. user deleted it before response arrived).
    console.warn(`[ResponseInserter] No pending mark for id ${id} — response discarded.`);
    return;
  }

  // Single dispatch: replace the comment text AND remove the decoration atomically.
  view.dispatch({
    changes: { from: mark.from, to: mark.to, insert: text },
    effects: removeProcessingEffect.of({ id }),
  });
}
