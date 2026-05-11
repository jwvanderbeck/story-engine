# World Building Task — Implementation Roadmap

Implementation is broken into phases, each delivering a usable increment. Later phases depend on earlier ones. Each phase ends with a testable state.

---

## Phase 0 — Foundation (Prerequisite Infrastructure)

These pieces are needed before any World Building UI can exist. None are WB-specific; they support all future tasks.

### 0.1 — Series Management

**Files to create/modify:**
- `src/main.ts` — add `activeSeries`, `canvasNodeSizes` to `StoryEngineSettings`
- `src/core/SeriesManager.ts` *(new)* — series detection (vault scan), creation, `series-meta.json` read/write, `settings.json` sync

**What it does:**
- Scans vault root for folders containing `.story-engine/series-meta.json`
- Creates new series on demand (folder + meta file + settings file)
- Reads/writes `series-meta.json` for all WB state fields
- Writes `[series]/.story-engine/settings.json` on startup and settings change

**Verification:** Create a series via the plugin, confirm folder and meta file exist in vault. Reopen Obsidian, confirm series is detected and `activeSeries` persists.

---

### 0.2 — StoryEnginePanel (Launcher + Task Host)

**Files to create/modify:**
- `src/sidebar/StoryEnginePanel.ts` *(new)* — replaces `ChatPanel.ts`; renders launcher state (series selector + task buttons) and hosts active task UI
- `src/main.ts` — register `StoryEnginePanel` instead of `ChatPanel`

**What it does:**
- Launcher state: series dropdown, task buttons (World Building button only at this stage)
- Task state: header with series/task name and toolbar buttons; body delegated to task controller
- "New Series" creation flow inline

**Verification:** Launcher renders with detected series. Clicking World Building transitions to task state (even if task body is empty). Clicking "← Back" returns to launcher.

---

### 0.3 — Two-Bridge ClaudeCodeBridge

**Files to modify:**
- `src/core/ClaudeCodeBridge.ts` — add FIFO queue for main bridge; allow concurrent sideband calls
- `src/core/TaskQueue.ts` — implement the FIFO Promise chain

**What it does:**
- Main bridge queues requests; sideband bridge aborts-and-replaces
- No behavioral change from outside; internal concurrency safety

**Verification:** Send two chat messages in quick succession; second waits for first to complete. Confirm no double-spawn in process logs.

---

## Phase 1 — Basic World Building Session

A functional session: open, chat, session continuity, close, session log. No canvas, no Connection Cards, no Readiness Score yet.

### 1.1 — WorldBuildingTask Controller

**Files to create:**
- `src/tasks/WorldBuildingTask.ts` — event routing, session lifecycle, bridge coordination

**What it does:**
- Reads `series-meta.json` on open: if `session_id` exists use `--resume`, else fresh call with skill
- On fresh call: delivers World Building skill as system prompt or first-message context (determine mechanism)
- Forwards each chat message to main bridge with `--resume [session_id]`
- On response: parses notification envelope (JSON.parse with plain-text fallback)
- On close: sends close signal, saves session log path, writes `session_id` to `series-meta.json`

### 1.2 — WorldBuildingPanel (Basic Chat)

**Files to create:**
- `src/tasks/WorldBuildingPanel.ts` — chat history rendering, input, send button

**What it does:**
- Renders chat messages (user + assistant) in scroll container
- Input textarea with Enter-to-send
- "Run Oracle" and "Close Session" buttons in panel header (disabled for now)
- Notification envelope parsed; `chat_response` rendered; other notifications logged but not acted on yet

**Verification:**
1. Fresh session opens with skill; Claude responds with "what's alive" opening question
2. Multi-turn conversation works via `--resume`
3. Type "done" → close sequence fires → session log appears in vault → `session_id` saved
4. Reopen session → "For the next conversation" content read → Claude gives returning-user opening

---

## Phase 2 — Canvas Integration

Documents appear on the canvas as the writer talks. The canvas becomes a live spatial map.

### 2.1 — Canvas Write + Reload

**What it does:**
- On `canvas_updated: true` in envelope: plugin reads the canvas file and, if needed, triggers Obsidian canvas refresh (test first — may be automatic)
- Claude Code writes canvas JSON per the layout rules in the skill
- Verify Obsidian's live reload behavior (Open Question #1)

**Verification:** After an exchange that produces a world document, the canvas updates visibly without manual reload.

### 2.2 — Document Node Placement

**What it does:**
- Claude places document nodes in spatial regions per category (layout rules in skill)
- Group creation and expansion per skill layout rules
- Embed cards with `## Quick Reference` subpath

**Verification:** Create several documents across different categories; verify each lands in the correct canvas region inside the correct group.

### 2.3 — Sticky Promotion

**What it does:**
- Claude promotes sticky → vault doc per skill rules
- Plugin renders one-line confirmation in chat on `promotions` notification
- Canvas JSON updated to replace text node with file node

**Verification:** Develop a sticky via conversation until Claude promotes it; confirm vault doc created and canvas updates.

---

## Phase 3 — Full WB UI

Connection Cards, Readiness Score, and phase transition.

### 3.1 — Readiness Score Card

**What it does:**
- Persistent card pinned at bottom of chat panel
- Loads last-known score from `series-meta.json` on session open
- Updates when `readiness_update` arrives in envelope
- Expandable checklist with 🟢/🟡/🔴 items
- Clicking a 🟡/🔴 item sends a focused prompt to main bridge

**Verification:** Score displays immediately on session open (from persisted data). Updates after exchanges that develop world areas. Clicking a missing item sends focused prompt.

### 3.2 — Connection Cards

**What it does:**
- Renders Connection Cards as styled blocks below chat history
- Three buttons: Explore (sends focused prompt to main bridge), Note it (sends "note" signal to Claude), Dismiss (updates card status in `series-meta.json`)
- Cards persist across session restarts (loaded from `series-meta.json` on open)
- Active cards only shown; dismissed/explored cards hidden

**Verification:** Trigger a Connection Card via conversation; card renders with buttons. Dismiss it; card disappears and status updates in `series-meta.json`. Restart Obsidian; dismissed card does not reappear.

### 3.3 — Phase Transition

**What it does:**
- When `phase_ready: "character_building"` arrives: set `world_building.phase_ready = true` in `series-meta.json`
- "Proceed to Character Building" button activates in panel header (Character Building task stub shows placeholder)

**Verification:** Develop world to satisfaction; Claude eventually sends `phase_ready`; button activates.

---

## Phase 4 — Advanced Features

### 4.1 — Consistency Oracle

**What it does:**
- "Run Oracle" button in panel header becomes active
- On click: plugin collects all WB document paths, spawns fresh sideband call with Oracle skill
- Oracle report rendered in modal panel with Must Resolve / Should Consider / Worth Knowing sections
- Each item has "Open documents" button (places embed cards on canvas via main bridge)
- Resolve / Defer / Dismiss actions send decision back to Claude via main bridge

### 4.2 — File Modify Ripple Check

**What it does:**
- `vault.on('modify')` for files in `[series]/Series Bible/World/` — debounced 2s
- On trigger: sideband call asking Claude to assess ripple implications of the edit
- Result surfaced as a brief chat notification with "Yes, check them" / "No thanks" buttons

### 4.3 — Context Menu Actions

**What it does:**
- "Develop this" — right-click selected text in canvas document card → focused prompt to main bridge
- "Add to document" — right-click chat message → sends content + target document path to Claude

**Note:** Canvas context menu registration may require research into available Obsidian APIs.

---

## Phase 5 — Polish and Edge Cases

### 5.1 — Error Recovery

- Invalid session ID recovery (clear + fresh conversation seeded with last session log)
- Malformed envelope fallback (plain text display)
- Binary-not-found notice with settings link

### 5.2 — File Watch Debounce Tuning

Tune the 2-second debounce based on real-world autosave behavior in Obsidian.

### 5.3 — Subpath Validation (if needed)

If embed subpath drift becomes a real problem: validate that heading referenced in canvas embed `subpath` exists in the target document after Claude writes. Surface a warning in chat if not.

### 5.4 — Action Sticky Overlay (Deferred)

Canvas coordinate → screen coordinate mapping for overlay buttons. Requires prototype of Obsidian canvas pan/zoom API. Only pursue if the API proves accessible.

---

## Dependency Graph

```
Phase 0.1 (SeriesManager)
  └─► Phase 0.2 (StoryEnginePanel)
        └─► Phase 1.1 (WorldBuildingTask)
              └─► Phase 1.2 (WorldBuildingPanel — basic chat)
                    └─► Phase 2 (Canvas)
                    └─► Phase 3 (Full UI)
                          └─► Phase 4 (Advanced)
                                └─► Phase 5 (Polish)

Phase 0.3 (Two-Bridge) ─► Phase 4 (required for Oracle + ripple concurrency)
```

Phase 3 items (3.1, 3.2, 3.3) are independent of each other and can be built in parallel.

---

## First Thing to Test (Before Any Implementation)

**Canvas live reload (Open Question #1):** Open a `.canvas` file in Obsidian. Externally write a change to it (add a node). Does Obsidian update the display automatically, or does it require a page/view reload?

This determines whether Phase 2.1 needs any plugin-side canvas refresh logic. Test this before writing any canvas-related code.
