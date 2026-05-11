/**
 * ClassificationRouter.ts — Entry point for all // comment processing.
 *
 * Receives a completed // comment and routes it to the appropriate pipeline:
 *
 *   Explicit hints (deterministic, no Claude call):
 *     flag[:[category]] <text>  → Flag pipeline
 *     note <text>               → Note pipeline (stub)
 *     draft <text>              → Draft pipeline (stub)
 *
 *   Everything else → Turn 1 Claude classification → route by result
 *
 * The router owns all document mutations for its pipelines. It reads current
 * positions from processingField so location is always accurate even if the
 * writer has typed elsewhere since the comment was fired.
 */

import type { App } from 'obsidian';
import type { EditorView } from '@codemirror/view';
import { TaskQueue, Priority } from '../core/TaskQueue';
import { getPendingComment, removeProcessingEffect } from './DecorationManager';
import {
  generateId,
  hashContext,
  serializeAnnotation,
  type FlagAnnotation,
  type ClassifyAnnotation,
} from './AnnotationStore';
import { classifyPrompt, initPrompts } from '../prompts';

// ---------------------------------------------------------------------------
// Category configuration type (also imported by main.ts for settings)
// ---------------------------------------------------------------------------

export interface FlagCategoryConfig {
  /** The keyword used in `// flag:<key>`. */
  key:     string;
  /** Block background color, e.g. "#f59e0b". */
  color:   string;
  /** Block text/icon foreground color, e.g. "#ffffff". */
  fgColor: string;
  /** Optional Lucide icon name. */
  icon?:   string;
}

// ---------------------------------------------------------------------------
// Flag parsing
// ---------------------------------------------------------------------------

interface ParsedFlag {
  category: string;
  text:     string;
}

function parseFlag(comment: string): ParsedFlag | null {
  // flag:category <text>
  let m = comment.match(/^flag:(\w+)\s+(.*)/i);
  if (m) return { category: m[1].toLowerCase(), text: m[2].trim() };

  // flag: <text>  (colon, no category keyword)
  m = comment.match(/^flag:\s+(.+)/i);
  if (m) return { category: 'none', text: m[1].trim() };

  // flag <text>  (no colon)
  m = comment.match(/^flag\s+(.+)/i);
  if (m) return { category: 'none', text: m[1].trim() };

  return null;
}

// ---------------------------------------------------------------------------
// Classification response
// ---------------------------------------------------------------------------

interface ClassifyResult {
  category:   'flag' | 'lookup' | 'verify' | 'draft' | 'note' | 'thread';
  confidence: 'high' | 'medium' | 'low';
  reasoning:  string;
}

function parseClassification(raw: string): ClassifyResult | null {
  try {
    // Strip markdown fences if Claude added them despite the prompt
    const json = raw.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim();
    const obj = JSON.parse(json) as ClassifyResult;
    if (!obj.category) return null;
    return obj;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// ClassificationRouter
// ---------------------------------------------------------------------------

export class ClassificationRouter {
  private readonly taskQueue: TaskQueue;
  private readonly app:       App;

  constructor(
    taskQueue: TaskQueue,
    app:       App,
    vaultPath: string,
  ) {
    this.taskQueue = taskQueue;
    this.app       = app;
    initPrompts(vaultPath);
  }

  /**
   * Main entry point. Called from InlineCommentPlugin once a // comment line
   * is complete. The processing decoration is already applied; this method
   * resolves it via the appropriate pipeline.
   *
   * @param view       The editor view.
   * @param id         Pending comment ID (registered in processingField).
   * @param comment    Comment text (everything after //, trimmed).
   * @param proseAbove Text block above the comment to the nearest empty line.
   */
  async route(
    view:       EditorView,
    id:         string,
    comment:    string,
    proseAbove: string,
  ): Promise<void> {
    // --- Explicit hint: flag ------------------------------------------------
    const flag = parseFlag(comment);
    if (flag) {
      await this.handleFlag(view, id, proseAbove, flag.category, flag.text);
      return;
    }

    // --- Explicit hint: note ------------------------------------------------
    if (/^note\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, 'note', comment.slice(5).trim(), 'high', 'Explicit note hint.');
      return;
    }

    // --- Explicit hint: draft -----------------------------------------------
    if (/^draft\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, 'draft', comment.slice(6).trim(), 'high', 'Explicit draft hint.');
      return;
    }

    // --- Explicit hint: lookup -----------------------------------------------
    if (/^lookup\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, 'lookup', comment.slice(7).trim(), 'high', 'Explicit lookup hint.');
      return;
    }

    // --- Explicit hint: verify -----------------------------------------------
    if (/^verify\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, 'verify', comment.slice(7).trim(), 'high', 'Explicit verify hint.');
      return;
    }

    // --- No explicit hint: classify with Claude -----------------------------
    await this.classifyAndRoute(view, id, comment, proseAbove);
  }

  // ---------------------------------------------------------------------------
  // Flag pipeline
  // ---------------------------------------------------------------------------

  private async handleFlag(
    view:       EditorView,
    id:         string,
    proseAbove: string,
    category:   string,
    text:       string,
  ): Promise<void> {
    const mark = getPendingComment(view.state, id);
    if (!mark) return;

    const filePath    = this.app.workspace.getActiveFile()?.path ?? '';
    const doc         = view.state.doc;
    const commentLine = doc.lineAt(mark.from);

    const now = new Date().toISOString();

    const ann: FlagAnnotation = {
      id:           generateId(),
      type:         'flag',
      created:      now,
      modified:     now,
      file:         filePath,
      line:         commentLine.number,
      status:       'open',
      context_hash: hashContext(proseAbove),
      category,
      text,
    };

    const htmlComment = serializeAnnotation(ann);

    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: htmlComment },
      effects: [removeProcessingEffect.of({ id })],
    });
  }

  // ---------------------------------------------------------------------------
  // Claude classification → route
  // ---------------------------------------------------------------------------

  private async classifyAndRoute(
    view:       EditorView,
    id:         string,
    comment:    string,
    proseAbove: string,
  ): Promise<void> {
    try {
      const prompt   = classifyPrompt(comment, proseAbove);
      const handle   = this.taskQueue.submit(prompt, { priority: Priority.Normal });
      const response = await handle.promise;

      if (response.is_error) {
        this.resolveWithText(view, id, `[Classification error: ${response.result}]`);
        return;
      }

      const result = parseClassification(response.result);
      if (!result) {
        console.warn('[ClassificationRouter] Could not parse classification:', response.result);
        this.resolveWithText(view, id, `[Could not classify comment — check console]`);
        return;
      }

      switch (result.category) {
        case 'flag':
          await this.handleFlag(view, id, proseAbove, 'none', comment);
          break;

        case 'draft':
        case 'lookup':
        case 'verify':
        case 'note':
        case 'thread':
          this.resolveWithClassify(
            view, id, proseAbove,
            result.category, comment,
            result.confidence, result.reasoning,
          );
          break;

        default:
          this.resolveWithClassify(view, id, proseAbove, 'lookup', comment, 'low', `Unknown category: ${result.category}`);
      }
    } catch (err) {
      this.resolveWithText(view, id, `[Error: ${(err as Error).message}]`);
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Resolve a pending comment as a ClassifyAnnotation block.
   * Used for all non-flag pipelines until their execution is implemented,
   * and for explicit hints (note, draft, etc.) where the category is known
   * without a Claude call.
   */
  private resolveWithClassify(
    view:       EditorView,
    id:         string,
    proseAbove: string,
    category:   string,
    comment:    string,
    confidence: string,
    reasoning:  string,
  ): void {
    const mark = getPendingComment(view.state, id);
    if (!mark) return;

    const filePath    = this.app.workspace.getActiveFile()?.path ?? '';
    const doc         = view.state.doc;
    const commentLine = doc.lineAt(mark.from);
    const now         = new Date().toISOString();

    const ann: ClassifyAnnotation = {
      id:           generateId(),
      type:         'classify',
      created:      now,
      modified:     now,
      file:         filePath,
      line:         commentLine.number,
      status:       'open',
      context_hash: hashContext(proseAbove),
      category,
      comment,
      confidence,
      reasoning,
    };

    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: serializeAnnotation(ann) },
      effects: removeProcessingEffect.of({ id }),
    });
  }

  /** Error/fallback: resolve with raw text (not an annotation). */
  private resolveWithText(view: EditorView, id: string, text: string): void {
    const mark = getPendingComment(view.state, id);
    if (!mark) return;

    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: text },
      effects: removeProcessingEffect.of({ id }),
    });
  }
}
