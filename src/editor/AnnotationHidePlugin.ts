/**
 * AnnotationHidePlugin.ts — StateField that replaces story-engine annotation
 * HTML comments with a styled block widget showing the flag's icon and text.
 *
 * IMPORTANT: Must be a StateField, not a ViewPlugin.
 * CM6 prohibits Decoration.replace() across \n boundaries when provided via
 * a ViewPlugin. StateField-provided decorations are allowed to span lines.
 *
 * Mode behaviour:
 *   Live Preview — annotation replaced by a colored block widget (icon + text).
 *   Source Mode  — block decorations suppressed; raw HTML comment is visible.
 *                  This is automatic via editorLivePreviewField; no command needed.
 *
 * The "Toggle annotation visibility" command overrides the Live Preview default —
 * useful for inspecting or manually editing a specific annotation.
 *
 * Reading View: handled natively by Obsidian (HTML comments are hidden).
 *
 * Block widget strategy:
 *   Decoration.replace({ widget: AnnotationBlockWidget, block: true })
 *   covers [line.from, line.to] (excludes trailing \n).
 *   CM6 renders the widget in the annotation line's slot with a known height
 *   (estimatedHeight). The gutter marker (if used) sits on the prose line above,
 *   so there is no CM6 gutter boundary misattribution.
 *
 * Colors and icons are resolved from settings at render time — not stored in the
 * annotation — so that settings changes apply retroactively to all existing flags.
 */

import { StateField, StateEffect, RangeSet, EditorState } from '@codemirror/state';
import type { Extension, Text } from '@codemirror/state';
import type { Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { setIcon, editorLivePreviewField } from 'obsidian';
import { scanAnnotations, type FlagAnnotation, type ClassifyAnnotation } from './AnnotationStore';
import type { FlagCategoryConfig } from './ClassificationRouter';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Dispatch this effect on the active EditorView to toggle annotation visibility. */
export const toggleAnnotationVisibility = StateEffect.define<void>();

/** Dispatch this effect on all editors after settings change to force a widget rebuild. */
export const settingsChangedEffect = StateEffect.define<void>();

// ---------------------------------------------------------------------------
// Block widget — renders a colored annotation block with icon and flag text
// ---------------------------------------------------------------------------

interface BlockWidgetData {
  category: string;
  text:     string;
  color:    string;
  fgColor:  string;
  icon?:    string;
  tooltip?: string;  // shown as title attribute on hover
}

class AnnotationBlockWidget extends WidgetType {
  constructor(private readonly data: BlockWidgetData) {
    super();
  }

  toDOM(): HTMLElement {
    const el = document.createElement('div');
    el.className = `se-annotation-block se-annotation-${this.data.category}`;
    el.style.setProperty('--se-ann-bg', this.data.color);
    el.style.setProperty('--se-ann-fg', this.data.fgColor);
    if (this.data.tooltip) el.title = this.data.tooltip;

    if (this.data.icon) {
      const iconEl = document.createElement('span');
      iconEl.className = 'se-annotation-icon';
      setIcon(iconEl, this.data.icon);
      el.appendChild(iconEl);
    }

    const textEl = document.createElement('span');
    textEl.className = 'se-annotation-label';
    textEl.textContent = this.data.text || this.data.category;
    el.appendChild(textEl);

    return el;
  }

  eq(other: WidgetType): boolean {
    if (!(other instanceof AnnotationBlockWidget)) return false;
    return (
      other.data.category === this.data.category &&
      other.data.text     === this.data.text     &&
      other.data.color    === this.data.color     &&
      other.data.fgColor  === this.data.fgColor   &&
      other.data.icon     === this.data.icon      &&
      other.data.tooltip  === this.data.tooltip
    );
  }

  get estimatedHeight(): number {
    return 28;
  }
}

// ---------------------------------------------------------------------------
// Decoration builder
// ---------------------------------------------------------------------------

/** Built-in defaults for pipeline annotation types — used when the category
 *  isn't present in the user's flag settings. */
const PIPELINE_DEFAULTS: Record<string, { color: string; fgColor: string; icon: string }> = {
  draft:  { color: '#7c3aed', fgColor: '#ffffff', icon: 'pencil'         },
  lookup: { color: '#2563eb', fgColor: '#ffffff', icon: 'search'         },
  verify: { color: '#d97706', fgColor: '#ffffff', icon: 'shield-check'   },
  note:   { color: '#059669', fgColor: '#ffffff', icon: 'message-square' },
  thread: { color: '#0891b2', fgColor: '#ffffff', icon: 'git-branch'     },
};

function resolveCategory(
  category: string,
  getCategories: () => FlagCategoryConfig[],
): { color: string; fgColor: string; icon?: string } {
  const key   = category.toLowerCase();
  const match = getCategories().find(c => c.key === key);
  if (match) return { color: match.color, fgColor: match.fgColor, icon: match.icon };
  const pipeline = PIPELINE_DEFAULTS[key];
  if (pipeline) return pipeline;
  return { color: '#6b7280', fgColor: '#ffffff', icon: undefined };
}

function buildDecorations(
  doc:           Text,
  getCategories: () => FlagCategoryConfig[],
): DecorationSet {
  const found  = scanAnnotations(doc);
  const ranges: Range<Decoration>[] = [];

  for (const { annotation, pos } of found) {
    const line = doc.lineAt(pos);
    let widget: AnnotationBlockWidget;

    if (annotation.type === 'flag') {
      const flag = annotation as FlagAnnotation;
      const { color, fgColor, icon } = resolveCategory(flag.category, getCategories);
      widget = new AnnotationBlockWidget({ category: flag.category, text: flag.text, color, fgColor, icon });

    } else if (annotation.type === 'classify') {
      const cl = annotation as ClassifyAnnotation;
      const { color, fgColor, icon } = resolveCategory(cl.category, getCategories);
      widget = new AnnotationBlockWidget({
        category: cl.category,
        text:     cl.comment,
        color,
        fgColor,
        icon,
        tooltip:  `${cl.confidence} confidence — ${cl.reasoning}`,
      });

    } else {
      continue;
    }

    // Cover [line.from, line.to] — annotation content, NOT the trailing \n.
    // block:true instructs CM6 to treat this as a line-level slot replacement.
    ranges.push(
      Decoration.replace({ widget, block: true })
        .range(line.from, line.to)
    );
  }

  return RangeSet.of(ranges, /* sort */ true);
}

// ---------------------------------------------------------------------------
// Factory — creates a StateField and edit guard closed over getCategories.
// Use createAnnotationHidePlugin() instead of importing annotationHidePlugin
// directly so that settings changes are reflected at render time.
// ---------------------------------------------------------------------------

export function createAnnotationHidePlugin(
  getCategories: () => FlagCategoryConfig[],
): Extension {

  interface HideState {
    /** True when the user has manually toggled annotations visible. */
    manualVisible: boolean;
    /** Active decorations (Decoration.none when annotations should show raw). */
    decorations:   DecorationSet;
  }

  function shouldApply(state: typeof EditorState.prototype): boolean {
    // Apply block decorations only in Live Preview and only when not manually revealed.
    const isLivePreview = state.field(editorLivePreviewField, false) ?? true;
    return isLivePreview;
  }

  const hideField = StateField.define<HideState>({
    create(state) {
      const manualVisible = false;
      return {
        manualVisible,
        decorations: (shouldApply(state) && !manualVisible)
          ? buildDecorations(state.doc, getCategories)
          : Decoration.none,
      };
    },

    update(value, tr) {
      let { manualVisible } = value;

      let settingsChanged = false;
      for (const effect of tr.effects) {
        if (effect.is(toggleAnnotationVisibility)) manualVisible = !manualVisible;
        if (effect.is(settingsChangedEffect))      settingsChanged = true;
      }

      const modeChanged =
        tr.startState.field(editorLivePreviewField, false) !==
        tr.state.field(editorLivePreviewField, false);

      if (tr.docChanged || modeChanged || settingsChanged || manualVisible !== value.manualVisible) {
        return {
          manualVisible,
          decorations: (shouldApply(tr.state) && !manualVisible)
            ? buildDecorations(tr.state.doc, getCategories)
            : Decoration.none,
        };
      }

      // No structural change — map positions forward.
      return {
        manualVisible,
        decorations: value.decorations.map(tr.changes),
      };
    },

    provide: (field) => EditorView.decorations.from(field, (s) => s.decorations),
  });

  // -------------------------------------------------------------------------
  // Edit guard — rejects changes that overlap a hidden annotation range.
  // Only active in Live Preview with manual toggle off (same condition as
  // block decorations being applied).
  // -------------------------------------------------------------------------

  const editGuard: Extension = EditorState.transactionFilter.of(tr => {
    if (!tr.docChanged) return tr;

    const hideState = tr.startState.field(hideField, false);
    if (!hideState) return tr;

    // If annotations are visible (source mode or manual toggle), allow all edits.
    if (!shouldApply(tr.startState) || hideState.manualVisible) return tr;

    type Spec = { from: number; to: number; insert: string };
    const newSpecs: Spec[] = [];
    let modified = false;

    const doc = tr.startState.doc;

    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      // Full-document replacements (Trim Whitespace, Ctrl+P) pass through untouched.
      if (fromA === 0 && toA === doc.length) {
        newSpecs.push({ from: fromA, to: toA, insert: inserted.toString() });
        return;
      }

      const raw: Array<[number, number]> = [];
      hideState.decorations.between(fromA, toA, (rFrom, rTo) => {
        // Strict non-overlap.
        if (rTo < fromA || rFrom > toA) return;
        // Zero-length insertions touching a boundary are not true overlaps.
        if (fromA === toA && (rTo === fromA || rFrom === toA)) return;
        const startLine = doc.lineAt(rFrom);
        const endLine   = doc.lineAt(rTo > rFrom ? rTo - 1 : rFrom);
        const bFrom = startLine.from > 0 ? startLine.from - 1 : startLine.from;
        const bTo   = Math.min(endLine.to + 1, doc.length);
        raw.push([Math.max(bFrom, fromA), Math.min(bTo, toA)]);
      });

      // Merge overlapping ranges.
      const blocked: Array<[number, number]> = [];
      for (const range of raw) {
        if (blocked.length > 0 && range[0] <= blocked[blocked.length - 1][1]) {
          blocked[blocked.length - 1][1] = Math.max(blocked[blocked.length - 1][1], range[1]);
        } else {
          blocked.push(range);
        }
      }

      if (blocked.length === 0) {
        newSpecs.push({ from: fromA, to: toA, insert: inserted.toString() });
        return;
      }

      modified = true;
      const insert = inserted.toString();
      let cursor = fromA;
      let insertPlaced = false;

      for (const [bFrom, bTo] of blocked) {
        if (cursor < bFrom) {
          newSpecs.push({ from: cursor, to: bFrom, insert: insertPlaced ? '' : insert });
          insertPlaced = true;
        }
        cursor = bTo;
      }
      if (cursor < toA) {
        newSpecs.push({ from: cursor, to: toA, insert: insertPlaced ? '' : insert });
      }
    });

    if (!modified) return tr;

    return tr.startState.update({
      changes:        newSpecs,
      effects:        tr.effects,
      scrollIntoView: tr.scrollIntoView,
      filter:         false,
    });
  });

  return [hideField, editGuard];
}
