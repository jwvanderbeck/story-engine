# Story Engine — Claude Code Handoff

> This document is written for Claude Code. It captures the technical decisions, architecture, and current state of the Story Engine Obsidian plugin project. Read this before starting work. The companion vision document (Story Engine - Vision Document.md) covers the full product vision if deeper context is needed.

---

## What We Are Building

A single Obsidian plugin called **Story Engine** — an AI-collaborative writing assistant for fiction authors. It wraps Claude Code as a subprocess and exposes multiple interaction surfaces inside Obsidian.

This is **not** a chat wrapper. The primary novel interaction is an inline `// WA` comment system embedded directly in the writer's markdown documents, handled asynchronously so the writer never breaks flow.

---

## Current State

- A basic Obsidian plugin exists and is working as a proof of concept
- It successfully wraps Claude Code as a subprocess via CLI
- Claude Code is invoked programmatically: `claude -p "prompt" --output-format json`
- The output is JSON that can be parsed and used programmatically
- This exists as a basic chat sidebar — functional but minimal
- **Next immediate task:** Formalize the subprocess wrapper into a proper `ClaudeCodeBridge` class, then build the CM6 inline `// WA` comment system as a PoC

---

## Architecture Decision

**One plugin, multiple internal modules.** Not multiple plugins. The components are too tightly coupled to justify separate plugins, and a single plugin is simpler to install, version, and maintain.

Plugins *can* interoperate in Obsidian via `app.plugins.plugins['id']` or the workspace event bus, but that complexity is not warranted here.

### Module Structure

```
story-engine/
├── main.ts                      ← Plugin entry point, registers all components
├── core/
│   ├── ClaudeCodeBridge.ts      ← Subprocess management, all Claude I/O
│   ├── SessionManager.ts        ← Context scope, session IDs per file
│   └── TaskQueue.ts             ← Async job queue, response routing
├── editor/
│   ├── InlineCommentPlugin.ts   ← CM6 ViewPlugin, // WA detection
│   ├── DecorationManager.ts     ← Processing/resolved visual states
│   └── ResponseInserter.ts      ← Document transaction handling
├── sidebar/
│   ├── ChatPanel.ts             ← Chat sidebar view
│   └── ContextCards.ts          ← Proactive reference surfacing on file open
└── vault/
    ├── RippleAnalyzer.ts        ← Change propagation across vault
    └── SeriesBibleIndex.ts      ← Vault-wide entity awareness
```

### Module Responsibilities (Strict)

- `ClaudeCodeBridge` — sole owner of the Claude Code subprocess. Nothing else spawns processes.
- `InlineCommentPlugin` — sole owner of CM6 editor decoration logic. Does not know about subprocesses.
- `TaskQueue` — owns async job lifecycle. Receives jobs from any module, dispatches to `ClaudeCodeBridge`, routes responses back to the originating module.
- `SessionManager` — owns context scope decisions. Reads vault structure and frontmatter to determine what context to include in any given request.

---

## Build Order

Work in this sequence. Each step depends on the previous.

1. **`ClaudeCodeBridge`** — Formalize the existing PoC subprocess wrapper into a clean class with a proper API. Everything else depends on this. It should expose at minimum: `dispatch(prompt, context): Promise<string>` and fire events on response.

2. **CM6 Inline `// WA` PoC** — The novel interaction that the whole system hinges on. Prove the loop works end to end before building anything else.

3. **`ChatPanel`** — Lowest risk, most familiar. Build once `ClaudeCodeBridge` is solid.

4. **Everything else** — `RippleAnalyzer`, `ContextCards`, `SessionManager`, `SeriesBibleIndex` — after the core loop is proven.

---

## The `// WA` Inline Comment System

### Concept

The writer types a comment directly in their markdown document while writing prose. The plugin intercepts it, fires it to Claude asynchronously, and resolves the response back inline. The writer never pauses or switches context.

```
// WA what color is Aria's lightsaber?
```

```
// WA flag: revisit this scene's pacing
```

```
// WA change Aria's hobby from snowboarding to karate
```

### Response Routing by Type

Claude determines the response type from the comment content:

| Comment type | Response behavior |
|---|---|
| Question / lookup | Answer replaces the comment line inline |
| Flag / reminder | Queued, comment removed, gutter icon appears |
| Change / update | Background vault job triggered, results surfaced in sidebar |
| Speculative ("what if") | Sandbox response, no document changes |

### CM6 Implementation — Key Concepts

**ViewPlugin** — Entry point. Obsidian instantiates per editor view. `update(update: ViewUpdate)` fires on every change. This is where `// WA` lines are detected.

**Decorations** — Change visual rendering without mutating document text:
- `ReplaceDecoration` — replaces a range with a widget (the "processing" state)
- `MarkDecoration` — applies a CSS class to a range (styling)

**StateField** — Stores decoration state between updates. Holds the current decoration set and knows how to update it as the document changes.

### The PoC Interaction Flow

```
writer types: "// WA what color is Aria's lightsaber?" + Enter
                        ↓
         ViewPlugin.update() fires
         regex matches pattern on newline insertion
                        ↓
         StateField updates → ReplaceDecoration applied
         line visually becomes: "⟳ what color is Aria's lightsaber?"
                        ↓
         async dispatch fires to ClaudeCodeBridge
         (editor fully unlocked, writer keeps typing)
                        ↓
         response arrives: "azure blue"
                        ↓
         view.dispatch({ changes: { from, to, insert: "azure blue" } })
         decoration removed, plain text remains in document
```

### Known Tricky Parts

**Trigger timing** — Fire on line completion (Enter key / newline insertion), not on every keystroke. Detect via `ViewUpdate.transactions` checking for newline insertion.

**Position mapping** — Store the document position of the comment at dispatch time. By the time Claude responds, the writer may have added paragraphs. Use `ChangeSet.mapPos()` to find where the comment position ended up. This is essential — get it wrong and the response inserts in the wrong place.

**Transaction dispatch** — Cannot mutate the document from outside the CM6 update cycle. Response handler must call `view.dispatch()` correctly or editor state corrupts.

### PoC Scope Constraints

Keep the first pass narrow:
- Question-type comments only (detect trailing `?`)
- Response replaces the comment line with plain text
- No session management — single Claude Code call with question + active file as context
- Visual state: CSS class change only (italic + muted color = "processing")
- No routing logic yet — everything resolves inline

---

## Ripple Analysis (Future — Not PoC Scope)

When a change is made via `// WA` comment, propagate through the vault in three tiers:

**Tier 1 — Auto-execute silently**
Unambiguous updates to Series Bible / world building notes. Surface a link for verification.

**Tier 2 — Auto-execute and surface**
Direct references in existing scenes. Update automatically, notify writer with links to changed locations.

**Tier 3 — Surface only**
Ambiguous references, thematic implications, opportunities. Suggest but never apply automatically.

---

## Proactive Context Surfacing (Future — Not PoC Scope)

On file open: plugin detects active file, analyzes contents, auto-populates sidebar with relevant character profiles, world rules, and lore entries referenced in the scene — before the writer has typed anything.

On direct vault edit: plugin diffs old vs. new content of Series Bible entries and surfaces potential ripple locations.

---

## Session / Context Management (Future — Not PoC Scope)

Natural context boundaries come from vault structure:

- Active file = default session anchor
- Frontmatter carries session ID per file
- Scope modifiers on `// WA` comments control breadth:
  - No modifier → current file context
  - `// WA [book] ...` → current book context
  - `// WA [series] ...` → full vault context
  - `// WA [fresh] ...` → no prior context

Sub-agents handle heavy isolated tasks (e.g., "analyze this story summary for structural problems") without polluting the main context window.

---

## Obsidian API Notes

Relevant APIs available to plugins:

- `app.vault` — full read/write access to all markdown files
- `app.workspace` — events (`file-open`, `file-modified`, `active-leaf-change`), leaf/panel management
- `app.workspace.trigger` / `.on` — event bus for internal module communication
- `registerEditorExtension(extension)` — registers CM6 extensions into the editor
- `addStatusBarItem()` — persistent status indicators (e.g., "3 flags pending")
- `registerEvent()` — lifecycle-safe event registration
- Context menus, command palette, hotkeys all available via standard plugin API

---

## What Not To Do

- Do not duplicate subprocess logic across modules — `ClaudeCodeBridge` owns it all
- Do not mutate document text directly — always go through CM6 `view.dispatch()`
- Do not fire `// WA` on every keystroke — trigger on line completion only
- Do not over-scope the PoC — prove the loop first, then add routing/session logic