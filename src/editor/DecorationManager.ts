/**
 * DecorationManager.ts — CM6 StateField and decoration set management.
 *
 * Owns the StateField that tracks active // WA comments being processed.
 * Positions are automatically mapped forward through document changes so
 * ResponseInserter always has the current location, even if the writer has
 * typed paragraphs since the comment was fired.
 *
 * Visual states:
 *   wa-processing — italic + muted, shown while Claude is working
 *   (decoration removed once response is inserted)
 */

import { StateField, StateEffect } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PendingComment {
  /** Unique ID assigned at dispatch time. */
  id: string;
  /** Current document position of comment start (kept mapped). */
  from: number;
  /** Current document position of comment end (kept mapped). */
  to: number;
}

// ---------------------------------------------------------------------------
// StateEffects — the only way to communicate with the StateField
// ---------------------------------------------------------------------------

/** Fired when a // WA comment line is detected and dispatched to Claude. */
export const addProcessingEffect = StateEffect.define<PendingComment>();

/** Fired when Claude's response is ready to be inserted. */
export const removeProcessingEffect = StateEffect.define<{ id: string }>();

// ---------------------------------------------------------------------------
// Decoration
// ---------------------------------------------------------------------------

/** Applied to the comment line while Claude is processing. */
const processingMark = Decoration.mark({ class: 'wa-processing' });

// ---------------------------------------------------------------------------
// StateField
// ---------------------------------------------------------------------------

interface ProcessingState {
  decorations: DecorationSet;
  /** Live list of pending comments with positions kept in sync. */
  pending: PendingComment[];
}

/**
 * StateField that tracks all in-flight // WA comments.
 *
 * On every transaction it does two things:
 *   1. Maps the DecorationSet through document changes (keeps visual position correct).
 *   2. Maps each pending {from, to} pair via changes.mapPos() (keeps insertion position correct).
 */
export const processingField = StateField.define<ProcessingState>({
  create() {
    return { decorations: Decoration.none, pending: [] };
  },

  update(state, tr) {
    // Map existing decorations and pending positions through any document changes.
    // This is the core of position tracking — CM6 handles the math automatically.
    let decorations = state.decorations.map(tr.changes);
    const pending: PendingComment[] = state.pending.map(p => ({
      ...p,
      from: tr.changes.mapPos(p.from),
      to:   tr.changes.mapPos(p.to),
    }));

    for (const effect of tr.effects) {
      if (effect.is(addProcessingEffect)) {
        const { id, from, to } = effect.value;
        pending.push({ id, from, to });
        decorations = decorations.update({
          add:  [processingMark.range(from, to)],
          sort: true,
        });
      }

      if (effect.is(removeProcessingEffect)) {
        const idx = pending.findIndex(p => p.id === effect.value.id);
        if (idx !== -1) {
          const { from, to } = pending[idx];
          pending.splice(idx, 1);
          // Remove the decoration at this exact range.
          decorations = decorations.update({
            filter: (f, t) => !(f === from && t === to),
          });
        }
      }
    }

    return { decorations, pending };
  },

  // Provide the decoration set to the editor view.
  provide: field => EditorView.decorations.from(field, s => s.decorations),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns the current (mapped) position of a pending comment by ID.
 * Returns null if the ID is not found (already resolved or never registered).
 */
export function getPendingComment(state: EditorState, id: string): PendingComment | null {
  const fieldState = state.field(processingField, false);
  return fieldState?.pending.find(p => p.id === id) ?? null;
}
