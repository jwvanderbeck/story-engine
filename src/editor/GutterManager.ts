/**
 * GutterManager.ts — CM6 gutter marker system for persistent annotation icons.
 *
 * Uses CM6's GutterMarker API so markers live in the actual gutter column,
 * alongside Obsidian's fold/line-number indicators — not in document flow.
 *
 * Currently supports:
 *   - Flag markers: colored dot, tooltip = category name
 *
 * The gutterField StateField tracks all active markers with document positions
 * mapped forward through every transaction automatically.
 *
 * gutterReconstructPlugin scans the document on editor creation and restores
 * gutter entries for any annotations already stored in the file, so markers
 * survive close/reopen without any external database.
 *
 * Export gutterExtensions (all three) to registerEditorExtension().
 */

import { StateField, StateEffect, RangeSet } from '@codemirror/state';
import type { Range, Extension, Text } from '@codemirror/state';
import { gutter, GutterMarker, EditorView, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate, PluginValue } from '@codemirror/view';
import { setIcon } from 'obsidian';
import { scanAnnotations, type FlagAnnotation } from './AnnotationStore';

// ---------------------------------------------------------------------------
// Default category colors
// Used at write-time when the annotation is created. The resolved color is
// stored in the annotation itself so reconstruction never needs this map.
// ---------------------------------------------------------------------------

export const CATEGORY_COLORS: Record<string, string> = {
  todo:       '#f59e0b',
  continuity: '#ef4444',
  pacing:     '#8b5cf6',
  research:   '#3b82f6',
  none:       '#6b7280',
};

/** Resolve a category name to its display color. Falls back to "none". */
export function categoryColor(category: string): string {
  return CATEGORY_COLORS[category.toLowerCase()] ?? CATEGORY_COLORS['none'];
}

// ---------------------------------------------------------------------------
// Position helper
// ---------------------------------------------------------------------------

/**
 * Given the document position of an annotation's opening `<!--` tag, return
 * the document position that should receive the gutter marker, or null if no
 * suitable position can be found.
 *
 * We place the marker on the nearest non-empty PROSE line above the annotation
 * rather than on the annotation itself because:
 *   1. The annotation comment is hidden by AnnotationHidePlugin (Decoration.replace).
 *      Placing the gutter marker inside a replaced range causes CM6 to throw
 *      "Trying to find position for a DOM position outside of the document".
 *   2. Visually, the flag belongs to the prose it was written beneath.
 *
 * Walking upward we must skip any preceding annotation HTML comment blocks,
 * because their attribute lines (e.g. `  id="..."`) are non-empty text that
 * would otherwise be mistaken for prose. We detect block boundaries by
 * recognising `-->` (end, walking up = first line we see) and `<!--` (start).
 *
 * Returns null if no prose line exists above the annotation.
 * The caller should skip adding the marker in that case.
 */
export function gutterPosForAnnotation(doc: Text, annotationStartPos: number): number | null {
  const annLine = doc.lineAt(annotationStartPos);
  let insideAnnotationBlock = false;

  for (let n = annLine.number - 1; n >= 1; n--) {
    const line    = doc.line(n);
    const trimmed = line.text.trim();

    // Walking upward: `-->` signals we are entering a preceding annotation block.
    if (trimmed === '-->') {
      insideAnnotationBlock = true;
      continue;
    }

    // `<!--` signals we have passed all the way through that annotation block.
    if (trimmed.startsWith('<!--')) {
      insideAnnotationBlock = false;
      continue;
    }

    // Skip lines that are inside a preceding annotation block.
    if (insideAnnotationBlock) continue;

    // Empty line — no text to attach a gutter dot to, keep searching.
    if (trimmed === '') continue;

    // First non-empty, non-annotation prose line found.
    return line.from;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GutterEntry {
  /** Matches annotation id so markers can be removed by id. */
  id:    string;
  /** Document position, mapped forward on every transaction. */
  pos:   number;
  /** Marker variant — drives which GutterMarker subclass is rendered. */
  kind:  'flag';
  /** Resolved color hex stored at annotation creation time. */
  color: string;
  /** Category name — used for CSS class and tooltip prefix. */
  title: string;
  /** Flag text as written — shown as the gutter tooltip. */
  text:  string;
  /** Optional emoji or Lucide icon name configured in settings. */
  icon?: string;
}

// ---------------------------------------------------------------------------
// StateEffects
// ---------------------------------------------------------------------------

export const addGutterMarkerEffect    = StateEffect.define<GutterEntry>();
export const removeGutterMarkerEffect = StateEffect.define<{ id: string }>();

// ---------------------------------------------------------------------------
// StateField
// ---------------------------------------------------------------------------

export const gutterField = StateField.define<GutterEntry[]>({
  create: () => [],

  update(entries, tr) {
    // Map all positions forward through document changes first.
    let next = entries.map(e => ({ ...e, pos: tr.changes.mapPos(e.pos) }));

    for (const effect of tr.effects) {
      if (effect.is(addGutterMarkerEffect))    next = [...next, effect.value];
      if (effect.is(removeGutterMarkerEffect)) next = next.filter(e => e.id !== effect.value.id);
    }

    return next;
  },
});

// ---------------------------------------------------------------------------
// GutterMarker implementation
// ---------------------------------------------------------------------------

class FlagMarker extends GutterMarker {
  constructor(private readonly entry: GutterEntry) {
    super();
  }

  toDOM(_view: EditorView): Node {
    // Centering is handled by .se-flag-gutter .cm-gutterElement { display:flex } in styles.css.
    const el = document.createElement('div');
    el.className = `se-gutter-flag se-flag-${this.entry.title}`;
    // Tooltip: "category: flag text" (or just category when text is absent).
    el.setAttribute('title', this.entry.text
      ? `${this.entry.title}: ${this.entry.text}`
      : this.entry.title
    );

    el.style.setProperty('--se-marker-color', this.entry.color);

    if (this.entry.icon) {
      // Render as a Lucide icon via Obsidian's setIcon(). The SVG uses currentColor
      // so the category color is applied via the CSS custom property.
      setIcon(el, this.entry.icon);
      el.addClass('se-gutter-icon');
    } else {
      // Default: coloured dot sized relative to the font.
      el.addClass('se-gutter-dot');
    }

    return el;
  }

  eq(other: GutterMarker): boolean {
    if (!(other instanceof FlagMarker)) return false;
    return (
      other.entry.id    === this.entry.id &&
      other.entry.color === this.entry.color &&
      other.entry.title === this.entry.title &&
      other.entry.text  === this.entry.text  &&
      other.entry.icon  === this.entry.icon
    );
  }
}

// ---------------------------------------------------------------------------
// Spacer marker (keeps the gutter column open even when no markers are shown)
// ---------------------------------------------------------------------------

class SpacerMarker extends GutterMarker {
  toDOM(): Node {
    const el = document.createElement('div');
    // 1.4em keeps the column wide enough for a Lucide icon (1em) plus padding.
    el.addClass('se-gutter-spacer');
    return el;
  }
}
const spacer = new SpacerMarker();

// ---------------------------------------------------------------------------
// Gutter extension
// ---------------------------------------------------------------------------

export const flagGutter: Extension = gutter({
  class: 'se-flag-gutter',

  markers(view) {
    const entries = view.state.field(gutterField, false) ?? [];
    const ranges: Range<GutterMarker>[] = [];

    for (const entry of entries) {
      if (entry.pos < 0 || entry.pos > view.state.doc.length) continue;

      if (entry.kind === 'flag') {
        ranges.push(new FlagMarker(entry).range(entry.pos));
      }
    }

    return RangeSet.of(ranges, /* sort */ true);
  },

  initialSpacer: () => spacer,
});

// ---------------------------------------------------------------------------
// Reconstruction ViewPlugin
// ---------------------------------------------------------------------------
//
// Scans the document on editor creation and dispatches addGutterMarkerEffect
// for every annotation already stored in the file. This restores gutter
// markers after close/reopen without any external state.
//
// The dispatch is deferred with Promise.resolve() because CM6 disallows
// dispatching synchronously inside a ViewPlugin constructor.

class GutterReconstructValue implements PluginValue {
  constructor(view: EditorView) {
    Promise.resolve().then(() => this.reconstruct(view));
  }

  // Rescan whenever any deletion occurs — only deletions can remove an annotation.
  // This covers both mid-session annotation removal and full-document replacements
  // (e.g. Obsidian navigating to a different file in the same pane).
  // reconstruct() is idempotent: if nothing changed it emits no effects.
  //
  // Skip transactions that already carry addGutterMarkerEffect — those are
  // annotation-creation transactions handled directly by ClassificationRouter,
  // and an immediate reconstruct would race against the freshly-added entry.
  update(update: ViewUpdate): void {
    if (!update.docChanged) return;
    if (update.transactions.some(tr =>
      tr.effects.some(e => e.is(addGutterMarkerEffect))
    )) return;

    // Reconstruct on any doc change, not just deletions.
    // Insertions at exactly a gutter marker's position cause mapPos (assoc: -1)
    // to keep the marker before the insertion rather than moving it with the
    // shifted prose line. reconstruct() detects the mismatch and corrects it.
    // It is idempotent — if nothing changed it dispatches no effects.
    Promise.resolve().then(() => this.reconstruct(update.view));
  }

  private reconstruct(view: EditorView): void {
    const existing   = view.state.field(gutterField, false) ?? [];
    const existingById = new Map(existing.map(e => [e.id, e]));

    const doc   = view.state.doc;
    const found = scanAnnotations(doc);

    // Build the desired set of entries from the document.
    const fresh: GutterEntry[] = found
      .filter(({ annotation }) => annotation.type === 'flag')
      .flatMap(({ annotation, pos }) => {
        const flag      = annotation as FlagAnnotation;
        const gutterPos = gutterPosForAnnotation(doc, pos);
        if (gutterPos === null) return [];
        return [{ id: flag.id, pos: gutterPos, kind: 'flag' as const, color: flag.color, title: flag.category, text: flag.text, icon: flag.icon }];
      });
    const freshById = new Map(fresh.map(e => [e.id, e]));

    // Collect effects: remove stale/drifted, add missing/corrected.
    const removeEffects = existing
      .filter(e => {
        const f = freshById.get(e.id);
        return !f || f.pos !== e.pos;   // absent from doc or position drifted
      })
      .map(e => removeGutterMarkerEffect.of({ id: e.id }));

    const addEffects = fresh
      .filter(e => {
        const ex = existingById.get(e.id);
        return !ex || ex.pos !== e.pos; // not in field or position drifted
      })
      .map(e => addGutterMarkerEffect.of(e));

    const allEffects = [...removeEffects, ...addEffects];
    if (allEffects.length > 0) {
      view.dispatch({ effects: allEffects });
    }
  }

  destroy(): void {}
}

export const gutterReconstructPlugin: Extension = ViewPlugin.fromClass(GutterReconstructValue);

// ---------------------------------------------------------------------------
// Combined export — pass all three to registerEditorExtension()
// ---------------------------------------------------------------------------

export const gutterExtensions: Extension[] = [
  gutterField,
  flagGutter,
  gutterReconstructPlugin,
];
