# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.  It should be maintained as the project evolves so that information here is never out of date or incorrect.

## Design

This plugin is part of the Story Engine, a generative writing system built as an Obsidian plugin and wrapping Claude Code. The workflow is broken up into Tasks, such as World Building, Character Development, Rough Outline, Final Outline, Writing, Editing, and more. This allows each task to have a focused interaction model appropriate for that task.

Read `./Design/StoryEngine.md` for an overview of the entire project, and `./Design/TechnicalDesign.md` for technical design of the plugin.

Other design documents can be found in `./Design/` and Task specific design in `./Design/Tasks/`.

It is fully expected that the overall layout of this project and the plugin will change, and sometimes drastically, as the design expands. Do not be constricted to what is here now, but rather keep the overall design intent in mind. In code, separation of concerns should be maintained.

## Obsidian Developer Guidelines and Submission Requirements

The end goal is for this plugin to be posted on the community plugins store.  To do so will require a Human manual review.  These resources will help ensure development is prepared for submission.

Plugin Guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
Submission Requirements: https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins
BRAT Plugin for external access before official submission: https://tfthacker.com/BRAT

### Critical Rules (from guidelines & submission requirements)

**Security — no raw HTML injection:**
- Never use `innerHTML`, `outerHTML`, or `insertAdjacentHTML` with user-defined input.
- Use DOM API methods: `createEl()`, `createDiv()`, `createSpan()`, `el.empty()`.

**No Node.js / Electron APIs unless desktop-only:**
- Avoid `fs`, `crypto`, `os`, and other Node/Electron APIs. If unavoidable, set `isDesktopOnly: true` in manifest.
- Avoid lookbehind in regular expressions (unsupported on mobile).
- Note: `ClaudeCodeBridge` uses `child_process` which requires desktop-only. This must be accounted for in the manifest.

**Use `this.app` not the global `app`:**
- The global `app` object is for debugging only.

**Resource cleanup:**
- All event listeners, intervals, and resources must be cleaned up on `onunload()`.
- Use `registerEvent()` and `addCommand()` for automatic cleanup.
- Do not detach leaves in `onunload()`.

**Commands:**
- Never set default hotkeys (risk of conflicts across platforms).
- Use `callback` for unconditional commands, `checkCallback` for conditional, `editorCallback`/`editorCheckCallback` for editor-dependent.

**Vault operations:**
- Prefer Editor API over `Vault.modify()` for active file edits.
- Use `Vault.process()` for background file modifications.
- Use `FileManager.processFrontMatter()` for YAML/frontmatter changes.
- Use `normalizePath()` on all user-defined or constructed file paths.
- Use `getFileByPath()` / `getFolderByPath()` instead of iterating all files.

**Workspace:**
- Use `getActiveViewOfType()` instead of accessing `workspace.activeLeaf` directly.
- Do not store references to custom views; use `getLeavesOfType()` to access them.

**Styling:**
- No hardcoded inline styles via `.style` properties. Use CSS classes.
- Use Obsidian CSS variables (`--text-normal`, `--background-modifier-error`, etc.).

**UI text:**
- Sentence case everywhere (capitalize only first word and proper nouns).
- No top-level headings in settings tabs (no "General" or "Settings" headings).
- Use `.setHeading()` not HTML heading elements.

**Logging:**
- Minimize `console.log`. Errors and debug messages should not appear by default.

**Code quality:**
- Remove all sample/placeholder code before submission (`MyPlugin`, `SampleSettingTab`, etc.).
- Prefer `const`/`let` over `var`. Prefer `async`/`await` over Promise chains.
- Use `updateOptions()` to reconfigure editor extensions after registration.

**Manifest (submission):**
- `minAppVersion` must be set to the minimum compatible Obsidian version.
- `description` must be ≤250 chars, end with a period, no emoji, start with an action verb.
- Command IDs are auto-prefixed with plugin ID — do not duplicate the prefix.

### Icons

Where possible, Icons will be from Phosphur icons: https://phosphoricons.com

## Commands

```bash
npm run build   # Compile TypeScript → main.js (single pass)
npm run dev     # Watch mode for continuous compilation
```

There are no test or lint scripts. TypeScript strict mode (`strictNullChecks`) serves as the primary correctness check. After building, reload the plugin in Obsidian's Community Plugins settings to test changes.

## Source Layout

```
src/
├── main.ts                          # Plugin entry point, settings, CM6 extension registration
├── prompts.ts                       # Prompt templates with {{placeholder}} substitution and vault override system
├── core/
│   ├── ClaudeCodeBridge.ts          # Sole subprocess owner — all Claude CLI I/O goes through here
│   ├── SessionManager.ts            # (stub) Future context scope and session ID management per-file
│   └── TaskQueue.ts                 # Priority-based task queue — all modules submit work here
├── sidebar/
│   ├── ChatPanel.ts                 # Persistent sidebar chat panel (ItemView), tabbed layout, session management
│   ├── SessionStore.ts              # Chat session CRUD, persistence via plugin data store
│   └── ContextCards.ts              # (stub) Future auto-populated reference material cards
├── vault/
│   ├── SeriesBibleIndex.ts          # (stub) Future vault-wide entity registry (characters, locations, lore)
│   └── RippleAnalyzer.ts            # (stub) Future change propagation across vault files
└── editor/
    ├── InlineCommentPlugin.ts       # CM6 ViewPlugin detecting "// comment" lines on Enter
    ├── ClassificationRouter.ts      # Routes comments to pipelines (flag, lookup, verify, draft, note, thread)
    ├── DecorationManager.ts         # CM6 StateField tracking pending comments with position-mapped decorations
    ├── ResponseInserter.ts          # Atomic document transactions for inserting Claude responses
    ├── AnnotationStore.ts           # Annotation types, serialization to/from HTML comments, document scanning
    ├── AnnotationHidePlugin.ts      # CM6 StateField replacing annotation HTML comments with styled block widgets
    └── GutterManager.ts             # CM6 gutter markers (colored dots/icons) for flag annotations
```

Files marked (stub) contain design notes and placeholder exports but no implementation yet.

## Architecture

### Core Pattern: TaskQueue + Centralized Subprocess Pool

`TaskQueue` is the public API for all Claude work. Modules call `taskQueue.submit(prompt, { priority })` and receive a `TaskHandle` with a promise and abort method. The queue schedules tasks by priority and runs up to `maxConcurrentInstances` (user-configurable, default 2) in parallel.

`ClaudeCodeBridge` is the subprocess pool owner. It manages multiple concurrent Claude CLI processes, each tracked by a unique `taskId`. Only `TaskQueue` calls `bridge.dispatch()` — no other module interacts with the bridge directly.

**Priority levels** (enum `Priority`): Critical(0), High(1), Normal(2), Low(3), Background(4). Priority determines both queue ordering and preemption — a high-priority task can abort the lowest-priority active task when all slots are full.

**Current priority assignments:**
- Chat messages (ChatPanel.sendMessage): `High`
- Comment classification (ClassificationRouter): `Normal`
- Auto-summarize (ChatPanel.generateSummary): `Background`

### Data Flow: Inline Comment Pipeline

```
Writer types "// fix pacing" + Enter
  → InlineCommentPlugin detects completed comment line
  → extractProseAbove() captures context (up to empty line)
  → addProcessingEffect dispatched (italic+muted decoration applied)
  → ClassificationRouter.route() called asynchronously
    → Explicit prefix? (flag:, note, draft, etc.) → deterministic routing
    → Otherwise → classifyAndRoute() calls Claude for classification
    → Pipeline handler creates Annotation, replaces comment with HTML comment
    → removeProcessingEffect clears decoration
    → GutterManager scans and adds gutter marker
    → AnnotationHidePlugin renders block widget in Live Preview
```

### Key Patterns

- **Annotations stored in-document** as HTML comments (`<!-- story-engine:flag ... -->`), not in an external database. `AnnotationStore.ts` handles serialization/deserialization.
- **CM6 StateField pattern** for position-safe tracking. `processingField` and `gutterField` use `StateEffect` for mutations and map positions forward through document changes automatically.
- **Factory functions** for CM6 extensions: `createInlineCommentPlugin(router)` and `createAnnotationHidePlugin(getCategories)` close over their dependencies.
- **Settings-driven rendering**: Flag category colors/icons are resolved at render time from the settings getter, so changes apply retroactively to existing annotations.
- **Edit guard**: `AnnotationHidePlugin` blocks edits overlapping hidden annotation ranges (but allows full-document replacements like Trim Whitespace).
- **Prompt overrides**: Users can place `{vault}/story-engine/prompts/{name}.md` files to override compiled-in prompt templates.

### Build

esbuild bundles `src/main.ts` → `main.js` (CommonJS, ES2018 target). Obsidian API, CodeMirror/Lezer modules, and Node.js builtins are all external (provided by Obsidian's Electron runtime at load time).