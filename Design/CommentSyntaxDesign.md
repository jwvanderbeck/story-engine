# Story Engine — Comment System Design

> This document defines the `//` inline comment system — its philosophy, interaction categories, routing pipeline, rendering states, and persistent storage format.

---

## Core Philosophy

Modeled on Markdown's original insight — **interaction in stride**. The thought and the invocation are simultaneous. Writing the comment *is* the interaction, the same way typing `**` is the act of emphasis.

> If the writer has to stop writing to do it, it belongs in chat.
> If the thought occurs while writing, it belongs in `//`.

The document is the persistence layer. All resolved state is stored as hidden HTML comments so decoration state survives save/reload and travels with the file. The vault is self-describing — no external database, no sync problem, no orphaned state.

---

## The Six Categories

### 1. Verification

```
Luke raised his blue lightsaber, the glow filling the room.
// is the lightsaber color right? Fix if not.
```

Writer is asking Claude to verify and/or correct the prose immediately above the comment. Claude determines the relevant segment, retrieves vault context, and either corrects the prose or confirms it is accurate.

**Processing pipeline (three turns):**
1. **Segment identification** — Capture everything from the comment back to the nearest empty line. Ask Claude to identify exactly which portion the comment refers to and interpret the intent.
2. **Context retrieval** — Based on the identified segment and intent, Claude navigates the Series Bible and relevant vault files to retrieve what it needs.
3. **Verify and fix** — With segment and context assembled, Claude returns the corrected prose block. Prompt enforces surgical precision — touch only what the comment flags, nothing else.

**Writer receives:** Corrected prose replacing both original text and comment line. If nothing needed fixing, original prose is restored unchanged and comment removed.

**Renders as:** `⟳` processing indicator while running → clean prose on resolution.

---

### 2. Lookup

```
// what time of day is it in this scene?
```

A question where the answer is reference information, not prose. The answer should not be dropped inline into the writer's text — it is surfaced as a distinct annotated block that the writer can reference and dismiss.

**Writer receives:** A styled reference block inserted below the comment line:

```
▌ Q: What time of day is it in this scene?
▌ A: The previous scene ended at dusk. This scene follows
▌    immediately, so early evening — approximately 7-8pm.
```

Gutter icon marks the lines as WA-generated reference. Block persists until dismissed. Simple lookups with no surrounding prose context can go to chat instead — both paths are valid, writer chooses based on whether they are in flow.

**Renders as:** `⟳` → styled callout block with left border, muted color, gutter icon. Dismiss removes block and hidden comment entirely.

---

### 3. Draft / Prose Assist

```
// write a transition that gets Aria from the rooftop to street level
```

Writer is stuck or wants scaffolding to keep moving. Returns a prose suggestion — not finished prose. The writer owns the decision to accept or dismiss it.

**Writer receives:** A visually distinct suggestion block — styled differently from surrounding prose (muted, italicized, bordered) with explicit accept/dismiss controls. On accept, block becomes plain prose and marker is removed. On dismiss, block is removed entirely.  A third option copies the context and pre-loads chat session for further discovery.

**Renders as:** `⟳` → styled suggestion block with accept/dismiss controls. Stored as draft state until resolved so it survives reload.

---

### 4. Flag

```
// flag: this fight scene feels slow
// flag:todo add more sensory detail here
// flag:continuity double check the timeline here
// flag:research what would this smell like?
```

A note to self, captured in context, no response needed from Claude. User-definable categories (`todo`, `continuity`, `pacing`, `research`, or custom) each render a distinct gutter color. Comment line is removed from the document and replaced with a hidden marker.

**Writer receives:** Nothing inline. A colored gutter icon appears on that line, persistent until dismissed. All flags across the vault are reviewable in a dedicated flags panel.

**Renders as:** Comment removed → colored gutter icon. Color resolved from category configuration.

---

### 5. Note

```
// note I changed the car from a Taurus to a beetle here
```

A context update directed at the WA, not the writer. The writer is recording a decision they just made in the flow of writing — not asking for anything, not flagging for themselves. The WA silently checks whether this change has consequences elsewhere in the vault.

**Processing:**
- WA checks vault for prior references to the previous detail
- **If no ripple found:** Silent acknowledgment. Comment removed. Writer never knows it checked.
- **If ripple found:** Non-intrusive notification surfaces in sidebar/status bar when writer next looks — *"The Taurus appeared in Chapter 3 and Bob's character profile. Want to review?"* — never interrupts flow.

**Writer receives:** Brief `✓ noted` inline flash then removal, OR status bar indicator if ripple was found. Most intelligent category — outcome is conditional, WA exercises judgment rather than executing a fixed action.

**Renders as:** Silent removal OR status bar indicator + sidebar notification if ripple detected.

---

### 6. Thread

```
// think I need to restructure this whole scene, not sure how
```

For thoughts too open-ended for any other category — where the writer needs a conversation, not a result. Instead of returning inline text, this opens a chat session in the sidebar pre-loaded with the right context, the comment as the opening message, and a first response already waiting.

**Processing pipeline (three turns):**
1. **Intent classification** — Capture text above, ask Claude what the writer is trying to do. Structural problem? Character question? Plot issue? Classification determines how the session is framed.
2. **Context assembly** — Based on classification, pull relevant vault files. Structural problem → outline, scene card, surrounding scenes. Character question → character profiles. Plot problem → story summary.
3. **Session bootstrap** — Open chat panel with assembled context, prose segment, and writer's comment as opening message. Session ID stored in hidden comment for permanent resumption.

**Writer receives:** Chat panel opens with session in progress. A gutter thread indicator anchors the conversation to the exact line in the document where the thought occurred.

```
▌ 🗨 "think I need to restructure this scene"  → [open thread]
```

Clicking the gutter indicator weeks later resumes the actual Claude Code session — full conversation history intact. Claude auto-generates a one-line summary of decisions reached, stored in the hidden comment and visible on hover without reopening the thread.

**Renders as:** Comment removed → thread gutter indicator with hover summary.

---

## Routing Logic

All six categories share the same entry point. The plugin does not attempt to classify the comment deterministically — Claude classifies it.

```
writer completes // line
        ↓
plugin captures: comment text + prose above to nearest empty line
        ↓
Turn 1: ask Claude — what category is this? what is the writer asking?
        ↓
route to appropriate pipeline based on classification
        ↓
execute pipeline, resolve to document / gutter / sidebar / chat
```

This means the writer does not need to remember syntax beyond `//`. The intent is expressed in natural language and Claude figures out what to do with it. Explicit category hints (`flag:`, `note `, `draft `) short-circuit classification when the writer's intent is unambiguous.

---

## Rendering States

| State | Visual |
|---|---|
| Processing | `⟳` on comment line, muted styling |
| Flag | Colored gutter icon, comment line hidden |
| Lookup annotation | Styled callout block, gutter icon, dismiss control |
| Draft pending | Styled suggestion block, accept/dismiss controls |
| Thread indicator | Gutter 🗨 icon, hover shows summary |
| Note acknowledged | Silent removal |
| Note with ripple | Status bar indicator, sidebar notification |
| Verified / corrected | Clean prose, all markers removed |
| Stale annotation | Gutter warning icon (context hash mismatch) |

---

## What Stays in Chat

The `//` system handles thoughts that occur *while writing*. The chat sidebar handles everything that requires deliberation:

- Simple fact lookups when not mid-flow
- Brainstorming and ideation
- Structural decisions needing discussion
- Change orders (significant vault-wide changes — too consequential for fire-and-forget)
- Anything requiring back-and-forth

A `//` thread comment is the bridge — it captures the thought in stride and hands it off to chat with the right context already loaded.

---

## Persistent Storage Format

The document is the state store. All comment state is persisted as hidden HTML comments invisible in Obsidian's reading mode. Decoration state is fully reconstructable from these markers on file load.

### Base Fields (All Types)

Every hidden comment carries these fields regardless of type:

```html
<!-- story-engine:*
  id=""             — unique identifier, referenced by gutter/decorations/sessions
  type=""           — flag | lookup | verify | draft | note | thread
  created=""        — ISO 8601 timestamp
  modified=""       — ISO 8601 timestamp, updated on edit or resolution
  author=""         — vault owner identifier, reserved for future multi-author support
  file=""           — vault-relative path
  line=""           — line number at creation (soft reference, position mapping handles drift)
  status=""         — open | resolved | stale
  visibility=""     — visible | hidden
  context_hash=""   — hash of surrounding prose block at creation time
                      used to detect if prose has changed since annotation was created
                      mismatch surfaces stale annotation warning in gutter
-->
```

### Flag

```html
<!-- story-engine:flag
  ...base...
  category=""       — todo | continuity | pacing | research | [custom] | None
  color=""          — resolved from category config, stored for offline rendering
  text=""           — full flag text as written
  resolved=""       — ISO timestamp when resolved
-->
```

### Lookup

```html
<!-- story-engine:lookup
  ...base...
  question=""       — original question as written
  answer=""         — full answer returned by Claude
  sources=""        — comma-separated vault-relative paths Claude consulted
  confidence=""     — high | medium | low — Claude self-reported
-->
```

### Verify

```html
<!-- story-engine:verify
  ...base...
  instruction=""        — original comment text
  original_prose=""     — prose block before any changes
  segment_start=""      — line offset of identified segment
  segment_end=""        — line offset of identified segment
  changed=""            — true | false
  changes_summary=""    — brief description of what changed, if anything
  sources=""            — vault paths consulted
-->
```

### Draft

```html
<!-- story-engine:draft
  ...base...
  instruction=""    — original comment text
  content=""        — generated prose block
  intent=""         — Claude's classification of what was requested
  accepted=""       — ISO timestamp if accepted
-->
```

### Note

```html
<!-- story-engine:note
  ...base...
  text=""               — full note text as written
  ripple_found=""       — true | false
  ripple_files=""       — comma-separated vault paths where ripple detected
  ripple_status=""      — unreviewed | reviewed | resolved
  session_id=""         — if ripple triggered a thread, link to its session
-->
```

### Thread

```html
<!-- story-engine:thread
  ...base...
  comment=""            — original comment that triggered the thread
  session_id=""         — Claude Code session ID for resumption
  intent=""             — Claude's classification of the problem type
  context_files=""      — vault paths loaded into the session
  prose_segment=""      — prose block active when thread was created
  last_activity=""      — ISO timestamp of last message in thread
  summary=""            — auto-generated one-line summary of decisions reached
                          updated by Claude at natural pause points in conversation
                          shown on gutter icon hover without reopening thread
-->
```

---

## Markdown Frontmatter

File-level state tracked in frontmatter for status bar and sidebar rendering without full document scan on every load:

```yaml
---
story-engine:
  last-analyzed: 2026-03-08T14:23:00
  flags:
    open: 3
    resolved: 12
    ids: []
  threads:
    open: 1
    resolved: 4
    ids: []
  drafts-pending: 0
  continuity-warnings: 2
  last-ripple-check: 2026-03-08T09:00:00
---
```

---

## What Rich Metadata Enables Later

The metadata is designed to be generous now so features are buildable later without touching the document format:

- **Flags panel** — all flags across vault, filterable by category, age, file, status
- **Session browser** — all threads with summaries, anchored to originating document and line
- **Continuity audit** — every verify that found a problem, every note that triggered a ripple
- **Stale annotation detection** — context hash mismatch flags lookups that may no longer apply
- **Writing analytics** — where did you get stuck? Which scenes have the most flags? Where was drafting assist used most?
- **Change history** — original_prose fields create an implicit revision history of AI-touched passages

---
