/**
 * prompts.ts — Prompt templates for all classification and processing pipelines.
 *
 * Prompts are compiled in as default strings and can be overridden at runtime
 * by placing Markdown files in {vault}/story-engine/prompts/{name}.md.
 * The override directory is checked once per session; the cache clears on reinit.
 *
 * Placeholder syntax in prompt strings: {{name}}
 * Each exported builder function substitutes the placeholders for its pipeline.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PromptName =
  | 'classify'
  | 'verify-segment'
  | 'verify-check'
  | 'draft'
  | 'note-ripple'
  | 'thread-classify'
  | 'summarize-session';

// ---------------------------------------------------------------------------
// Compiled defaults
// ---------------------------------------------------------------------------

const DEFAULTS: Record<PromptName, string> = {

  classify:
`You are classifying an inline comment written by a fiction author in a writing assistant tool.

The author types // comments while writing prose. Classify the comment into exactly one category:

- flag     — A note to self. No response needed. Often starts with "flag:", "flag:todo", etc.
- lookup   — A question where the answer is reference information, not prose. The answer will
             appear as a separate annotated block the author can reference and dismiss.
- verify   — A request to check and/or correct specific prose above the comment.
- draft    — A request for generated prose, a transition, scaffolding, or continuation.
- note     — The author recording a decision they just made ("note I changed X to Y"). Directed
             at the WA, not themselves. Often starts with "note ".
- thread   — An open-ended thought too complex for any other category. Needs conversation,
             not a result.

Comment: {{comment}}

Prose above the comment:
{{prose}}

Respond with ONLY valid JSON — no markdown fences, no explanation:
{
  "category": "<flag|lookup|verify|draft|note|thread>",
  "confidence": "<high|medium|low>",
  "reasoning": "<one sentence>"
}`,

  'verify-segment':
`You are helping identify which part of a prose passage a writer's comment refers to.

Prose block:
{{prose}}

Writer's comment: {{comment}}

Identify the exact segment of prose the comment refers to. If the comment refers to the entire
block, return the full block. Be precise — do not include unrelated sentences.

Respond with ONLY valid JSON:
{
  "segment": "<exact text of the relevant segment>",
  "intent": "<what the writer wants checked or fixed>"
}`,

  'verify-check':
`You are a continuity and accuracy checker for a fiction author.

Prose segment to verify:
{{segment}}

Writer's intent: {{intent}}

Series Bible and context:
{{context}}

Check the prose segment against the context. If a correction is needed, return the corrected
segment. If nothing needs to change, return the original segment unchanged.

Rules:
- Touch ONLY what the comment flags. Do not improve, expand, or rewrite unrelated parts.
- If you changed something, briefly summarize what changed.
- Preserve the author's voice and style exactly.

Respond with ONLY valid JSON:
{
  "corrected_segment": "<the segment, corrected or unchanged>",
  "changed": <true|false>,
  "changes_summary": "<one sentence describing what changed, or empty string if unchanged>",
  "sources": ["<vault path>", ...]
}`,

  draft:
`You are a prose drafting assistant for a fiction author.

The author has requested: {{instruction}}

Prose context (what comes before):
{{prose}}

Write a prose suggestion that fulfills the request. This is a suggestion, not finished prose —
the author will decide whether to accept or revise it.

Rules:
- Match the author's existing voice and style closely.
- Stay within the scope of the request — do not add unasked-for scenes or events.
- Return only the prose text. No preamble, no commentary, no quotes around the text.`,

  'note-ripple':
`A fiction author has recorded a change they made to their story:

Note: {{note}}

Current file: {{file}}

Other vault files to check:
{{file_list}}

Search the listed files for any references to the old detail that may now be inconsistent.
Return file paths where the change may create continuity issues.

Respond with ONLY valid JSON:
{
  "ripple_found": <true|false>,
  "ripple_files": ["<vault-relative path>", ...],
  "reasoning": "<one sentence>"
}`,

  'summarize-session':
`Summarize the following chat conversation in a single sentence of 80 characters or less. Be concise.  Brevity is favored over completeness. The summary should capture the main topic and current state of the conversation. Return ONLY the summary sentence, nothing else.

Conversation:
{{conversation}}`,

  'thread-classify':
`A fiction author has written an open-ended comment while writing. You are preparing to open a
focused chat session pre-loaded with the right context.

Comment: {{comment}}

Prose above:
{{prose}}

Classify the type of problem so the right vault context can be loaded:
- structural — scene structure, pacing, sequencing
- character  — character motivation, voice, arc
- plot       — plot logic, cause/effect, timeline
- world      — worldbuilding, setting, lore
- other      — anything else

Respond with ONLY valid JSON:
{
  "problem_type": "<structural|character|plot|world|other>",
  "context_needed": ["<what kind of vault files to load>"],
  "reasoning": "<one sentence>"
}`,
};

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

let vaultRoot = '';
const cache = new Map<PromptName, string>();

/**
 * Set the vault path so the loader knows where to look for override files.
 * Call once from main.ts onload(). Clears the cache so overrides take effect
 * if the path changes (e.g. on plugin reload).
 *
 * Override files live at: {vault}/story-engine/prompts/{name}.md
 */
export function initPrompts(vaultPath: string): void {
  vaultRoot = vaultPath;
  cache.clear();
}

/**
 * Load a prompt by name. Returns the vault override if present, otherwise
 * the compiled default. Results are cached for the session.
 */
function loadPrompt(name: PromptName): string {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;

  let text = DEFAULTS[name];

  if (vaultRoot) {
    const filePath = join(vaultRoot, 'story-engine', 'prompts', `${name}.md`);
    try {
      if (existsSync(filePath)) {
        text = readFileSync(filePath, 'utf8').trim();
        console.log(`[StoryEngine] Loaded prompt override: ${filePath}`);
      }
    } catch (err) {
      console.warn(`[StoryEngine] Could not read prompt override ${filePath}:`, err);
    }
  }

  cache.set(name, text);
  return text;
}

// ---------------------------------------------------------------------------
// Substitution helper
// ---------------------------------------------------------------------------

/** Replace {{key}} placeholders in a prompt template. */
function sub(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([\w-]+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

// ---------------------------------------------------------------------------
// Exported builders
// ---------------------------------------------------------------------------

export const classifyPrompt = (comment: string, prose: string): string =>
  sub(loadPrompt('classify'), { comment, prose });

export const verifySegmentPrompt = (comment: string, prose: string): string =>
  sub(loadPrompt('verify-segment'), { comment, prose });

export const verifyCheckPrompt = (segment: string, intent: string, context: string): string =>
  sub(loadPrompt('verify-check'), { segment, intent, context });

export const draftPrompt = (instruction: string, prose: string): string =>
  sub(loadPrompt('draft'), { instruction, prose });

export const noteRipplePrompt = (note: string, file: string, file_list: string): string =>
  sub(loadPrompt('note-ripple'), { note, file, file_list });

export const summarizeSessionPrompt = (conversation: string): string =>
  sub(loadPrompt('summarize-session'), { conversation });

export const threadClassifyPrompt = (comment: string, prose: string): string =>
  sub(loadPrompt('thread-classify'), { comment, prose });
