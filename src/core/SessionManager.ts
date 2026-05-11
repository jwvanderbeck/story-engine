/**
 * SessionManager.ts — Context scope and session ID management.
 *
 * Owns context scope decisions. Reads vault structure and frontmatter to
 * determine what context to include in any given request, and manages
 * per-file session IDs so conversations can be resumed.
 *
 * Scope modifiers (future):
 *   No modifier      → current file context
 *   [book]           → current book context
 *   [series]         → full vault context
 *   [fresh]          → no prior context
 *
 * NOT YET IMPLEMENTED — stub only.
 */

export class SessionManager {
  // TODO: implement per-file session ID storage and context scope resolution
}
