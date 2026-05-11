/**
 * RippleAnalyzer.ts — Change propagation across the vault.
 *
 * When a change is made (via // WA comment or direct edit), propagates it
 * through the vault in three tiers:
 *
 *   Tier 1 — Auto-execute silently
 *     Unambiguous updates (Series Bible, world building notes).
 *     Surfaces a verification link.
 *
 *   Tier 2 — Auto-execute and surface
 *     Direct references in existing scenes — descriptions, named mentions.
 *     Updates automatically, notifies writer with links to changed locations.
 *
 *   Tier 3 — Surface only, do not execute
 *     Ambiguous references, thematic implications, opportunities.
 *     Surfaced as suggestions, never applied automatically.
 *
 * NOT YET IMPLEMENTED — stub only.
 */

export class RippleAnalyzer {
  // TODO: implement three-tier ripple propagation
}
