/**
 * AnnotationStore.ts — Persistent annotation types, serialization, and document scanning.
 *
 * All resolved comment state is stored as hidden HTML comments in the document.
 * These are invisible in Obsidian's reading mode and survive save/reload, so the
 * document itself is the state store — no external database, no sync problem.
 *
 * Serialization format (from the design document):
 *   <!-- story-engine:flag
 *     id="..."
 *     type="flag"
 *     ...
 *   -->
 *
 * Decoration state is fully reconstructable by scanning these markers on file load.
 */

import type { Text } from '@codemirror/state';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AnnotationType   = 'flag' | 'classify' | 'lookup' | 'verify' | 'draft' | 'note' | 'thread';
export type AnnotationStatus = 'open' | 'resolved' | 'stale';

export interface BaseAnnotation {
  id:           string;
  type:         AnnotationType;
  created:      string;          // ISO 8601
  modified:     string;          // ISO 8601
  file:         string;          // vault-relative path
  line:         number;          // soft reference; position mapping handles drift
  status:       AnnotationStatus;
  context_hash: string;          // hash of surrounding prose at creation time
}

export interface FlagAnnotation extends BaseAnnotation {
  type:     'flag';
  category: string;  // todo | continuity | pacing | research | none | [custom]
  text:     string;  // flag text as written
  // Note: color, fgColor, icon are NOT stored — they are resolved from settings
  // at render time so that settings changes apply retroactively to all annotations.
}

/**
 * Pending pipeline annotation — created when Claude classifies a comment but
 * the target pipeline is not yet implemented (or awaiting execution).
 *
 * Rendered as a colored block showing the original comment text with a tooltip
 * containing Claude's reasoning, so classification can be tested visually
 * before any pipeline is wired up.
 *
 * When the pipeline is implemented it will consume `comment` as its instruction
 * and replace this annotation with the pipeline's result.
 */
export interface ClassifyAnnotation extends BaseAnnotation {
  type:       'classify';
  category:   string;  // draft | lookup | verify | note | thread
  comment:    string;  // original comment text — instruction for the future pipeline
  confidence: string;  // high | medium | low
  reasoning:  string;  // Claude's one-sentence reasoning
}

// Union — extend as pipelines are implemented
export type Annotation = FlagAnnotation | ClassifyAnnotation;

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/** Generate a unique annotation ID. */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback (should not be needed in Electron)
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/** djb2 hash of a string — used for context_hash stale-detection. */
export function hashContext(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = (((h << 5) + h) + text.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/** Escape a string for use as a double-quoted HTML attribute value. */
function escAttr(value: string): string {
  return value
    .replace(/&/g,  '&amp;')
    .replace(/"/g,  '&quot;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

/** Unescape a double-quoted HTML attribute value. */
function unescAttr(value: string): string {
  return value
    .replace(/&#13;/g, '\r')
    .replace(/&#10;/g, '\n')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g,  '&');
}

/**
 * Serialize an annotation to a hidden HTML comment string.
 * Multi-line format matches the design document exactly.
 */
export function serializeAnnotation(ann: Annotation): string {
  const lines: string[] = [`<!-- story-engine:${ann.type}`];
  for (const [key, value] of Object.entries(ann)) {
    if (key === 'type') continue;  // already in the opening tag
    lines.push(`  ${key}="${escAttr(String(value ?? ''))}"`);
  }
  lines.push('-->');
  return lines.join(' ');
}

/**
 * Parse a single HTML comment string back into an Annotation.
 * Returns null if the comment is not a story-engine annotation.
 */
export function deserializeAnnotation(comment: string): Annotation | null {
  const typeMatch = comment.match(/<!--\s*story-engine:(\w+)/);
  if (!typeMatch) return null;

  const type = typeMatch[1] as AnnotationType;
  const attrs: Record<string, unknown> = { type };

  const attrRe = /\s+(\w+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(comment)) !== null) {
    const key   = m[1];
    const value = unescAttr(m[2]);
    // Coerce known numeric fields
    attrs[key] = key === 'line' ? (parseInt(value, 10) || 0) : value;
  }

  return attrs as unknown as Annotation;
}

// ---------------------------------------------------------------------------
// Document scanning
// ---------------------------------------------------------------------------

export interface FoundAnnotation {
  annotation: Annotation;
  /** Character offset of the HTML comment's opening `<` in the document. */
  pos: number;
}

/** Matches any story-engine HTML comment, including multi-line ones. */
const ANNOTATION_RE = /<!--\s*story-engine:\w+[\s\S]*?-->/g;

/**
 * Scan a CM6 document for all story-engine annotations.
 * Returns each annotation paired with its document position.
 * Safe to call on every file open — O(n) in document length.
 */
export function scanAnnotations(doc: Text): FoundAnnotation[] {
  const text = doc.toString();
  const results: FoundAnnotation[] = [];

  ANNOTATION_RE.lastIndex = 0;  // reset since the regex is module-level
  let m: RegExpExecArray | null;
  while ((m = ANNOTATION_RE.exec(text)) !== null) {
    const ann = deserializeAnnotation(m[0]);
    if (ann) results.push({ annotation: ann, pos: m.index });
  }

  return results;
}
