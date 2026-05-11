/**
 * InlineCommentPlugin.ts — CM6 ViewPlugin for // comment interception.
 *
 * Detects `// <comment>` lines on Enter (newline insertion only, not every
 * keystroke or paste). Applies a processing decoration and hands the comment
 * to ClassificationRouter, which determines category, runs the appropriate
 * pipeline, and resolves the decoration when done.
 *
 * This file is responsible only for detection and triggering.
 * All routing, Claude calls, and document mutations live in ClassificationRouter.
 *
 * Dependency injection: router is captured via factory function closure so
 * CM6 can instantiate the ViewPlugin class normally (it only passes EditorView).
 */

import { ViewPlugin, EditorView } from '@codemirror/view';
import type { ViewUpdate, PluginValue } from '@codemirror/view';
import type { Extension, Text } from '@codemirror/state';
import { addProcessingEffect } from './DecorationManager';
import type { ClassificationRouter } from './ClassificationRouter';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Matches any `// <non-empty text>` line. Captures the comment body. */
const COMMENT_PATTERN = /^\/\/\s*(.+)$/;

/** Monotonically increasing ID for pending requests. */
let nextId = 0;

// ---------------------------------------------------------------------------
// Prose extraction
// ---------------------------------------------------------------------------

/**
 * Return the prose block immediately above a given line number, stopping at
 * the first empty line. This is the context block the comment refers to.
 *
 * @param doc            CM6 document.
 * @param commentLineNo  1-based line number of the comment line itself.
 */
function extractProseAbove(doc: Text, commentLineNo: number): string {
  const lines: string[] = [];
  for (let n = commentLineNo - 1; n >= 1; n--) {
    const line = doc.line(n);
    if (line.text.trim() === '') break;
    lines.unshift(line.text);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Returns a CM6 Extension that intercepts // comment lines.
 * Call once during plugin onload() and pass to registerEditorExtension().
 */
export function createInlineCommentPlugin(router: ClassificationRouter): Extension {
  return ViewPlugin.fromClass(
    class implements PluginValue {
      private readonly view: EditorView;

      constructor(view: EditorView) {
        this.view = view;
      }

      update(update: ViewUpdate): void {
        if (!update.docChanged) return;

        // Collect any // comment lines completed in this update.
        // We accumulate first, then schedule a deferred dispatch, because
        // calling view.dispatch() synchronously inside update() would cause
        // a re-entrant update cycle (CM6 disallows this).
        const hits: Array<{
          id:         string;
          from:       number;
          to:         number;
          comment:    string;
          proseAbove: string;
        }> = [];

        for (const tr of update.transactions) {
          if (!tr.docChanged) continue;

          tr.changes.iterChanges((_fA, _tA, fromB, _tB, inserted) => {
            // Only trigger on a single newline insertion (Enter key).
            // inserted.length === 1 rules out pastes; inserted.lines === 2
            // confirms the one character is a newline.
            if (inserted.length !== 1 || inserted.lines !== 2) return;
            if (fromB === 0) return;

            // The completed line sits just before the inserted newline.
            const line  = update.state.doc.lineAt(fromB - 1);
            const match = line.text.match(COMMENT_PATTERN);
            if (!match) return;

            hits.push({
              id:         String(++nextId),
              from:       line.from,
              to:         line.to,
              comment:    match[1].trim(),
              proseAbove: extractProseAbove(update.state.doc, line.number),
            });
          });
        }

        if (hits.length === 0) return;

        // Defer dispatch out of the current update cycle.
        Promise.resolve().then(() => {
          for (const hit of hits) {
            // Apply processing decoration.
            this.view.dispatch({
              effects: addProcessingEffect.of({ id: hit.id, from: hit.from, to: hit.to }),
            });
            // Fire the async pipeline — writer keeps typing while this runs.
            void router.route(this.view, hit.id, hit.comment, hit.proseAbove);
          }
        });
      }

      destroy(): void {
        // Nothing to tear down — bridge lifecycle is owned by ClaudeCodeBridge.
      }
    }
  );
}
