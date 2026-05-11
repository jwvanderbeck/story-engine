# Story Engine — Technical Implementation
## World Building

---

## Architectural Foundation

### Division of Responsibility

**Claude Code** — reads and writes vault files directly, reads and writes canvas JSON directly, maintains the Series Bible, makes all creative and structural decisions, determines what to create and where to put it.  Claude code is also used for "fuzzy logic" where conditions are too complicated for simple conditionals in Typescript.

**The Plugin** — renders UI that Obsidian doesn't provide natively (chat panel, Connection Card buttons, Readiness Score), detects Obsidian events (file modified, text selected), passes writer input to Claude Code, and stays aware of what Claude Code changed via structured output notifications. The plugin does not mediate or gatekeep file operations.

### What "Structured Output Notifications" Means

Claude Code writes files directly. But the plugin needs to know what changed so it can update UI state — refresh the Readiness Score, mark a Connection Card as confirmed, note that a sticky was promoted.

Claude Code's response to every interaction therefore includes a lightweight notification envelope alongside whatever it wrote to disk. The plugin reads this envelope for UI updates only — not to execute operations, just to stay in sync.

Claude Code has already done the work by the time the plugin reads this. The plugin is being informed, not instructed.

### Notification Envelope — Full Specification

The skill instructs Claude to format every response as a JSON object. This object lands in the `result` field of the outer `ClaudeResponse` from `--output-format json`.

```json
{
  "chat_response": "Cyclical magic has interesting structural implications...",
  "notifications": {
    "files_written": [
      "Series Bible/World/Celestial Magic/cycle-mechanics.md"
    ],
    "canvas_updated": true,
    "connection_cards": [
      {
        "id": "cc-<uuid>",
        "summary": "The lunar magic cycle constrains military campaign scheduling.",
        "documents": [
          "Series Bible/World/Celestial Magic/cycle-mechanics.md",
          "Series Bible/World/Politics/imperial-military.md"
        ]
      }
    ],
    "readiness_update": {
      "score": 61,
      "items": [
        { "area": "magic_system",        "status": "complete", "label": "Magic / technology system" },
        { "area": "political_structure", "status": "thin",     "label": "Political structure" },
        { "area": "history",             "status": "missing",  "label": "History" }
      ]
    },
    "promotions": [
      { "sticky_id": "node-abc", "new_file": "Series Bible/World/Geography/northern-reach.md" }
    ],
    "decision_log_entries": [
      "Healing magic cannot restore memory or emotion (wb-2026-03-13)"
    ],
    "phase_ready": "character_building"
  }
}
```

**Field reference:**

| Field | Required | Description |
|---|---|---|
| `chat_response` | Yes | The conversational text rendered in the chat panel. |
| `notifications` | Yes | Object; all sub-fields are optional. |
| `files_written` | No | Vault-relative paths of files Claude wrote this turn. |
| `canvas_updated` | No | `true` if Claude wrote to `World Building.canvas`. Plugin triggers canvas refresh if needed. |
| `connection_cards` | No | New Connection Cards to render. Cards accumulate; plugin deduplicates by `id`. |
| `readiness_update` | No | Full Readiness Score replacement. Plugin stores this in `series-meta.json`. |
| `promotions` | No | Stickies Claude promoted to vault documents this turn. Plugin shows one-line confirmation. |
| `decision_log_entries` | No | Human-readable strings for display only; Claude appended them to `_decision-log.md` directly. |
| `phase_ready` | No | Present when Claude judges the world is ready to proceed. Value is the next phase slug. Plugin activates the "Proceed" button. |

### Notification Envelope — Parsing Contract

Claude Code returns responses via `--output-format json`. The outer wrapper is:

```typescript
interface ClaudeResponse {
  type: string;       // "result"
  result: string;     // the notification envelope as a JSON string
  session_id: string;
  is_error: boolean;
}
```

The plugin's parsing pipeline:

```
response.result
  → JSON.parse()
    → success + has "chat_response" key  → structured envelope; extract chat_response + notifications
    → failure OR missing "chat_response" → treat entire result as plain text; empty notifications
```

This fallback ensures that any plain-text response (during early development, or if the skill fails to apply) degrades gracefully to a visible chat message rather than a silent error.

All notification fields are optional. The plugin initialises all notification types to empty/false defaults before reading the envelope, so missing fields are safe.

---

## Terminology

Three distinct concepts, three distinct terms:

**Claude Conversation** — a Claude Code conversation with a session ID, continuable via `--resume`. The unit of context management. Multiple writer work sessions may share one Claude Conversation if context continuity is valuable.

**Work Session** — one sitting at the keyboard. The writer opens Story Engine, does some World Building, closes it. A Work Session may continue an existing Claude Conversation or start a new one. Ends with a Work Session Log written to the vault.

**Work Session Log** — the Markdown file written to `/Sessions/World Building/[date].md` at the end of each Work Session. The durable record. Claude Code writes this; it never needs to be manually maintained.

---

## Claude Conversation Management

It is not technically feasible to maintain one infinite conversation thread with Claude due to context limits.  Instead, the vault itself serves are the primary repository of context information that Claude would notmally need and proper use of session files and data collection by the plugin allows us to create new conversations with only minimal loss.

When the writer starts a new World Building work session, we create a new conversation with Claude.  In the initial prompt we provide rules on how Claude can access the Series Bible using indices for information it needs about the world.  We indicate to read the last session log for orientation, and we pass it any other information from the plugin that might aid, such as instructions, developing notes in the canvas, etc.  The session ID for this conversation is stored, and used for subsequent calls to send a chat message during this work session.  

When the writer indicates they want to end the work session, Claude is instructed to save a session file which covers what was worked on, and crucially, to leave a note for its future self indicating what to do next session, what files should be read, and areas of exploration.  This is used for orientation in the next conversation.

> The work session is closing. Write the session log. In the "For the next conversation" section: list the 3-5 files most important to read on startup, describe where to pick up and why, and note anything that might get missed if not explicitly flagged. Write this as if briefing a colleague who is fully capable but has no memory of today's conversation.

One conversation is maintained as the "Main Conversation" during a work session.  Each work session uses a new Main Conversation.  

Other functions in the World Buidling task may create new conversations or fork the main conversation depending on the task.  Each of these individual tasks should be identified, and then the proper conversation handling determined as part of this design.

## What the Plugin Actually Does

### Event Detection

The plugin listens to Obsidian events and routes them to Claude Code:

| Event | Source | Action |
|---|---|---|
| Writer sends a chat message | Chat panel | Forward to Main Claude Conversation via `--resume [session-id]` |
| File modified in `/Series Bible/World/` | `vault.on('modify')` | Notify Claude Code; lightweight ripple prompt |
| Text selected + right-click "Develop this" | Canvas context menu | Forward selected text and file context to Claude |
| Chat message right-clicked "Add to document" | Chat panel | Forward message content and target document to Claude |
| **Run Oracle** clicked | Canvas toolbar button | Fork Claude Conversation; run Oracle; display report |
| **Close Work Session** clicked or `done` typed | Chat panel | Trigger work session close sequence |
| Connection Card action button clicked | Chat panel UI | Forward action (confirm/explore/dismiss) to Claude |
| Readiness Score item clicked | Score card UI | Forward focused prompt to Claude Conversation |

### UI Rendering

The plugin renders UI elements that live outside Obsidian's standard surfaces:

**Chat panel** — the primary interactive surface during World Building. Renders conversation history, Connection Cards as styled blocks with action buttons, and the Readiness Score card pinned at the bottom.

**Connection Card buttons** — Confirm / Explore / Dismiss. These are plugin-rendered because they need to trigger callbacks into the plugin's event routing. The card content comes from Claude Code's notification envelope; the buttons are plugin UI.

**Readiness Score card** — persistent, pinned to the bottom of the chat panel. Percentage plus expandable checklist. Clicking a checklist item routes a focused prompt to Claude. The score data comes from Claude Code's notifications; the rendering is plugin UI.

**Canvas action sticky overlays** — action stickies on the canvas carry `⟷` prefix text. The plugin detects these on canvas render and overlays interactive buttons at the sticky's canvas position. This is the most technically complex UI piece (see Open Questions).

**Chat panel toolbar** — "Run Oracle" and "Close Session" are rendered as buttons in the chat panel header, not on the canvas toolbar. Obsidian does not expose a stable API for injecting buttons into the canvas toolbar plugin UI. The chat panel header is the canonical location for these controls.

---

## Canvas Operations

Claude Code reads and writes `World Building.canvas` directly. It knows the canvas JSON format and constructs valid canvas JSON as part of its skill instructions.

### What Claude Code Needs to Do Well

The skill instructions for World Building need to give Claude Code enough guidance to produce well-formed, well-laid-out canvas JSON without the plugin doing layout calculations. This means:

**Canvas JSON structure** — the skill includes a reference for node types, edge format, color values, and group mechanics so Claude Code produces valid JSON.

**Sizing defaults** — canvas element sizes come from user preferences stored in Story Engine settings, not calculated per-element. The skill reads these defaults and applies them. The writer can configure preferred sizes for document nodes, embed cards, and sticky cards in Story Engine settings. Claude Code uses these values; it does not try to calculate optimal sizes.

**Layout guidance** — the skill instructs Claude Code on placement logic: new nodes go inside their group's bounding box, positioned in a flowing grid left-to-right top-to-bottom; embed cards go to the right of or below their source document; action stickies go at the geometric midpoint of their arrow with enough clearance for buttons. This is expressed as rules Claude Code follows, not calculations the plugin performs.

**Group mechanics** — the skill explains that Obsidian infers group membership spatially. Claude Code must place nodes at coordinates inside the group's bounding box. When expanding a group to fit new content, it updates the group's `width` and `height` values in the canvas JSON.

**Sticky promotion** — Claude Code determines when a sticky should be promoted based on content, not word count. The judgment is: has this sticky developed to the point where other documents would benefit from referencing it? Would a named, addressable vault file serve this content better than an anonymous canvas note? Claude Code makes this call and executes the promotion directly — writes the vault file, updates the canvas JSON to replace the sticky node with a file node, posts a notification so the plugin can display the one-line confirmation in chat.

### Canvas Writes and Obsidian Live Reload

**Unknown to be tested:** When Claude Code writes to `World Building.canvas` while it's open in Obsidian, does Obsidian reflect the changes live or require a reload? If live reload is not automatic, the plugin needs to trigger a canvas refresh after receiving a `canvas_updated: true` notification. This is the first canvas behavior to test.

---

## Work Session Lifecycle

### Opening a Work Session

1. Plugin checks for an existing World Building Claude Conversation session ID in series metadata
2. **If exists:** Plugin passes the writer's first message (or a reconnect signal) using `--resume [session-id]`. Claude Code has full prior context.
3. **If not exists:** Plugin starts a fresh Claude Conversation with the World Building skill. Claude Code's first action is to check whether World Building documents already exist in the vault (returning writer) or whether this is a first session (new series). It responds accordingly.

Claude Code's opening move for a first session:
> *Before we get into specifics — what's the one thing about this world that feels most alive to you right now? The thing you already know, even if you can't explain all of it yet.*

Claude Code's opening move when returning:
> *Welcome back. When we last worked on this, [brief summary of where things stood]. The [X] and [Y] areas are looking solid. [Z] still has some open questions. Where do you want to pick up?*

Claude Code generates this from its conversation context — the plugin doesn't construct it.

### During a Work Session

Each writer message is forwarded to the Claude Conversation via `--resume [session-id]`. Claude Code responds with a chat response plus notification envelope. The plugin renders the chat response and processes the notifications for UI updates.

Claude Code handles directly, without plugin involvement:
- Writing and updating vault documents
- Writing and updating canvas JSON
- Updating the Fact Index
- Appending to the Decision Log

The plugin handles:
- Rendering chat responses
- Rendering Connection Cards and their action buttons
- Updating the Readiness Score display
- Displaying sticky promotion confirmations

### Closing a Work Session

Writer types `done` or clicks **Close Work Session**.

1. Plugin sends a close signal to Claude Code via `--resume [session-id]`
2. Claude Code writes the Work Session Log to `/Sessions/World Building/[date].md`
3. Claude Code performs a Fact Index reconciliation pass
4. Claude Code returns confirmation in the notification envelope
5. Plugin saves the current Claude Conversation session ID to series metadata (for next time)
6. Plugin clears the in-memory work session state

When the work session is completed, the conversation is considered finished.  It will remain for archive purposes, but a new conversation will be created for the next work session.

---

## The Consistency Oracle

The Oracle is an isolated operation — it should not consume or alter the main World Building Claude Conversation context.

### Execution

The Oracle always runs as a **fresh isolated call** — no `--resume`, no session ID. This guarantees isolation from the main conversation and keeps Oracle results reproducible regardless of main conversation state.

1. Writer clicks **Run Oracle** in the chat panel toolbar
2. Plugin collects all World Building document paths from the vault (files matching `se_type: world_building` in frontmatter)
3. Plugin spawns a fresh Claude call using the Oracle skill (a separate system prompt from the WB conversational skill), passing document paths as context
4. Claude Code reads the documents directly and runs the Oracle analysis
5. Claude Code returns a structured Oracle report in its response
6. Plugin renders the report in a dedicated panel (modal or new leaf)
7. The session is discarded — main conversation session ID is unaffected

The Oracle uses a **second `ClaudeCodeBridge` instance** (the side-band bridge), leaving the main bridge free for ongoing conversation. See Concurrency Model.

### Oracle Report Rendering

The report panel is plugin UI. Each item renders with severity badge, summary, detail, and action buttons. The **Open on Canvas** button instructs Claude Code (via the main conversation) to place the relevant sections as embed cards on the canvas for comparison.

Resolve / Defer / Dismiss actions send the writer's decision back to Claude Code, which updates the relevant documents and canvas elements accordingly.

---

## Vault Structure Produced by World Building

```
/[Series]/
  /Series Bible/
    _fact-index.yaml              ← Claude Code maintains; always current
    _outline.md                   ← Claude Code maintins; section outline of series bible cross referenced to file names; prominent search terms
    _decision-log.md              ← Claude Code appends each work session close
    /World/
      /[Group Name]/              ← named by Claude Code per world's actual systems
        [document].md             ← one focused file per topic
  /Canvases/
    World Building.canvas         ← Claude Code reads/writes directly
  /Sessions/
    /World Building/
      [date].md                   ← one Work Session Log per session
      _context-summary.md         ← present only after a compaction
  /.story-engine/
    series-meta.json              ← plugin metadata: WB conversation session ID, settings
```

### Document Frontmatter Convention

```yaml
---
se_type: world_building
se_group: Celestial Magic         ← matches canvas group label exactly
se_status: drafted                ← sketched | drafted | locked | deferred
se_created: 2025-03-10
se_updated: 2025-03-14
se_session: wb-2025-03-14
---
```

### Section Conventions

Claude Code follows a consistent section structure so embed cards can reliably reference specific sections:

```markdown
---
[frontmatter]
---

## Quick Reference
[3-5 bullet points — always first, always this name, always present]

## [Content sections]

## Open Questions
[deferred items — always last if present]
```

`## Quick Reference` is the default embed target when no specific section is specified. It must exist in every World Building document.

---

## User Settings Relevant to World Building

Story Engine settings (stored in `.story-engine/settings.json`) that affect World Building:

```json
{
  "canvas": {
    "document_node_width": 400,
    "document_node_height": 500,
    "embed_card_width": 320,
    "embed_card_height": 180,
    "sticky_width": 260,
    "sticky_height": 100
  }
}
```

Claude Code reads these values when constructing canvas JSON. The writer sets them once in Story Engine preferences; all canvas operations across all tasks respect them.

### Settings Sync

Plugin settings (Obsidian's `loadData/saveData`) are the source of truth. The canvas sizing block above is a *read copy* for Claude Code — the plugin writes it to `[series]/.story-engine/settings.json` in the vault on startup and whenever settings change. Claude Code reads this file at the start of each work session; if the file is absent it falls back to the defaults in the skill.

This means Claude Code never needs access to Obsidian plugin storage, and writers who edit `settings.json` directly will have their changes overwritten the next time they save plugin preferences.

---

## Open Questions

**1. Canvas live reload**
Does writing to an open `.canvas` file trigger a live UI update in Obsidian, or does the canvas need an explicit refresh signal from the plugin? First thing to test. If not automatic, the plugin triggers a refresh after receiving `canvas_updated: true` in the notification envelope.

**2. Group bounding box membership**
Obsidian infers group membership spatially. Does writing a node at coordinates inside a group's bounding box immediately make it a group member in the UI? Or is there explicit group membership in the JSON format? Needs testing.

**3. Action sticky overlay**
The plugin needs to render interactive buttons overlaid on canvas sticky cards at their canvas coordinates. This requires mapping canvas coordinates to screen coordinates and tracking pan/zoom. How precisely is this achievable via the Obsidian plugin API? Needs a prototype. This is explicitly deferred — the feature is low priority and the API support is uncertain.

**4. ~~Claude Conversation session ID persistence~~** — Resolved
Session IDs can become invalid (expiry, restart). Recovery: if `is_error: true` and the error indicates an invalid session, the plugin clears the stored session ID and starts a fresh conversation, seeding it with the last Work Session Log path for orientation. The skill handles this gracefully.

**5. Subpath validation for embed cards**
When Claude Code writes a canvas embed card with `subpath: "#Section Name"`, that section must exist in the source document. The skill explicitly constrains Claude to use exact heading text. A plugin-side validation pass (before surfacing `canvas_updated: true` to the user) would catch drift — implement if embed subpath errors become a real problem in practice.

---

## Task-Switching Architecture

World Building is one of several tasks in the Story Engine pipeline. The plugin must support multiple tasks with distinct UI layouts without multiplying `ItemView` registrations unnecessarily.

### Design: Single Panel, Task-Scoped UI

One `ItemView` — `StoryEnginePanel` — is registered. It renders in two states:

**Launcher state** — shown when no task is active. Displays series selector (dropdown populated by scanning the vault for series folders) and task buttons (World Building, Character Building, etc.). This replaces the current generic `ChatPanel`.

**Task state** — shown when a task is active. The panel header shows `[series name] › [task name]` plus task-specific toolbar buttons (e.g. Run Oracle, Close Session for World Building). The body below is fully controlled by the active task's UI controller.

### Source Tree

```
src/
├── sidebar/
│   └── StoryEnginePanel.ts       ← replaces ChatPanel.ts; renders launcher or delegates to active task
└── tasks/
    ├── WorldBuildingTask.ts       ← event routing, session management, bridge coordination
    └── WorldBuildingPanel.ts      ← all WB-specific UI: chat history, Connection Cards, Readiness Score
```

Future tasks add a pair of files under `src/tasks/` and register themselves with `StoryEnginePanel`.

### Task Activation Flow

1. Writer selects series + clicks World Building in launcher
2. `StoryEnginePanel` instantiates `WorldBuildingTask` and `WorldBuildingPanel`
3. `WorldBuildingPanel` takes over the panel body; `StoryEnginePanel` renders the WB toolbar
4. Task remains active until writer clicks a "← Back" / home button or closes the leaf

---

## Concurrency Model

During a World Building session, three categories of Claude requests can arrive concurrently:

| Category | Examples | Session | Bridge |
|---|---|---|---|
| Main conversation | Chat messages, Readiness Score item clicks, Connection Card actions, Close Session | Uses `--resume [session-id]`; must be sequential | Main bridge |
| Side-band | File-modify ripple checks | Fresh call, no session | Side bridge |
| Oracle | Consistency Oracle analysis | Fresh call, no session | Side bridge |

### Two-Bridge Model

`WorldBuildingTask` holds two `ClaudeCodeBridge` instances:

- **`mainBridge`** — used exclusively for main conversation requests. Requests are queued FIFO using a Promise chain; a new request waits for the previous to resolve before dispatching. This preserves session continuity.
- **`sideBridge`** — used for side-band and Oracle calls. These are fire-and-forget from the main conversation's perspective; they can be aborted independently. At most one side-band call runs at a time (a new one aborts the previous).

### File Modify Debounce

`vault.on('modify')` events for files in `/Series Bible/World/` are debounced with a 2-second window. Multiple rapid saves (autosave, bulk edits) are coalesced into one ripple check. The ripple check is dropped if the main bridge queue is non-empty (the writer is actively chatting; the ripple will catch up on the next idle window).

---

## Connection Card State

Connection Cards are surfaced by Claude Code and must persist across Obsidian restarts.

### Data Model

```typescript
interface ConnectionCard {
  id: string;                                // unique, Claude-assigned (e.g. "cc-<uuid>")
  summary: string;                           // one paragraph description of the connection
  documents: string[];                       // vault-relative paths of relevant documents
  status: 'active' | 'dismissed' | 'explored';
  created_at: string;                        // ISO date string
}
```

### Persistence

Stored in `series-meta.json` under `wb_connection_cards: ConnectionCard[]`. The plugin updates `status` when the writer acts on a card (Explore → `explored`, Dismiss → `dismissed`). Claude Code only emits new cards; it does not modify existing card state.

On session open, the plugin loads all `active` cards from `series-meta.json` and renders them at the bottom of the chat panel. New cards from the current session appear as Claude sends them.

---

## Readiness Score State

### Data Model

```typescript
interface ReadinessScore {
  score: number;          // 0–100
  items: ReadinessItem[];
  updated_at: string;     // ISO date string
}

interface ReadinessItem {
  area: string;           // internal key, e.g. "magic_system"
  status: 'complete' | 'thin' | 'missing';
  label: string;          // display text, e.g. "Magic / technology system"
}
```

### Persistence

Stored in `series-meta.json` under `wb_readiness`. On session open, the plugin reads this immediately and renders the score card — the writer sees the last-known score before any Claude response arrives. Claude's first response may update it via `readiness_update` in the notification envelope; subsequent updates replace the stored value.

---

## Error Recovery

| Failure | Detection | Recovery |
|---|---|---|
| Invalid / expired session ID | `response.is_error === true` with session error message | Clear stored session ID; start fresh conversation; seed with last Work Session Log path |
| Malformed notification envelope | `JSON.parse(response.result)` throws, or `chat_response` field missing | Display `response.result` as plain text; log warning; continue session |
| Mid-session Claude error | `response.is_error === true` (non-session error) | Display error in chat panel; preserve session ID; user may retry |
| Claude binary not found | `proc.on('error')` fires | Show Obsidian Notice with link to Settings → Claude binary path |
| Canvas write conflict | Last writer wins (Obsidian handles file locking) | No additional handling; conflicts are rare and recoverable by re-running the session turn |