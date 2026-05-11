/**
 * SeriesBibleIndex.ts — Vault-wide entity awareness.
 *
 * Maintains an index of all entities defined in the Series Bible:
 * characters, locations, world rules, technology, lore, etc.
 *
 * This index is the ground truth that other modules query:
 *   - ContextCards uses it to surface relevant profiles on file open
 *   - RippleAnalyzer uses it to find affected references on change
 *   - ChatPanel can inject relevant entries as context for Claude
 *
 * NOT YET IMPLEMENTED — stub only.
 */

export class SeriesBibleIndex {
  // TODO: implement vault scan, frontmatter parsing, and entity registry
}
