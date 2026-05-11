# Story Engine — Vision Document

> _A structured, AI-collaborative writing system for engineering-minded people with creative ideas who need scaffolding to realize them._

The goal is not award-winning fiction. The goal is getting imagination onto the page — finally turning the story in your head into something a reader can hold.

---

## Philosophy

This is a **prescriptive, structured system by design**. Not for pantsers. Think paint-by-numbers, but for fiction — the numbers are still there, but you choose all the colors.

The system is built to play to the strengths and weaknesses of LLMs:

- **Strength:** Structured text transformation — give Claude structured input, get structured output
- **Weakness:** Context window limits and token cost — design around these from the start
- **Principle:** The writer provides creative input; Claude handles mechanical expansion, consistency, and maintenance

The target user is someone who is **logically and engineering-focused**, has genuine creative ideas, but needs help bridging the gap between imagination and finished prose. Everyone has ideas. Not everyone has the tools to realize them.

---

## The Writing Pipeline

These are distinct **phases**, each with its own working context, tools, and interaction model. The writer always knows where they are. They can move backward freely. They cannot move forward until the current phase has enough to support the next one.

### Phase 1 — World Building

Define the setting, rules, and lore. This is not writing yet — it's building the sourcebook. Think RPG world creation.

- What are the physical, social, and metaphysical rules of this world?
- How does technology / magic / society work?
- What distinguishes _this_ world from others in the same genre?

**Interaction model:** Primarily conversational / chat. Iterative, rubber-duck style. Claude listens, reflects ideas back, pokes at inconsistencies. _"But what happens if you try to jump to hyperspace from the planet's surface?"_

Nothing is final. The system knows this. Changes can always be made later — the AI handles the ripple effects.

---

### Phase 2 — Character Building & Series Bible

Flesh out the characters that inhabit the world.

- Archetypes (trickster, mentor, hero, etc.) as scaffolding
- Backstory, motivation, voice, relationships
- **Names and details can be deferred** — `name TBD`, `age TBD` — because the system handles retroactive changes later
- Physical descriptions, habits, skills — all versioned and referenceable

The Series Bible is the living document that stores all of this. It is the system's ground truth. Everything else refers back to it.

---

### Phase 3 — Story Summaries

Get the core story idea down in structured form. This is where the Story Grid framework comes in, used **prescriptively** — before writing, not as post-hoc analysis.

**Key insight:** Most stories carry multiple simultaneous genres and arcs. These need to be separated, defined individually, and then woven back together.

Each thread needs its own complete structural skeleton:

- Inciting Incident
- Progressive Complications
- Turning Point
- Crisis
- Climax
- Resolution

**Story threads to identify and summarize:**

- External genre (action, thriller, war, etc.) — the engine that drives the plot
- Internal genre (moral, worldview, love, etc.) — the emotional undercurrent
- Character arcs — one per major character
- Subplots / B-stories

Each thread's structural beats will land in **different places** in the story. They are not synchronized. Weaving them together is part of this phase.

**Interaction model:** Chat-driven ideation, but with structured output targets. Claude walks the writer through identifying threads, naming them, and ensuring each one has all required beats before moving on.

---

### Phase 4 — Rough Outline

The load-bearing skeleton of the book. Scene-level, but sparse.

Claude can **generate this largely from the story summaries** — given the structural rules, the genre constraints, and the defined beats, the scene sequence can be logically derived. If the inciting incident drops the life-value in an action story, Claude knows what comes next.

**Output:** Every major scene plotted for every story thread, interwoven, in approximate order. A starting point for the writer to rearrange, cut, and refine.

---

### Phase 5 — Final Outline

Every scene, in order, with enough detail that **the story is essentially complete** — just not in prose form yet.

Think index cards on a wall, each card describing one scene:

> _"Aria interrogates the witness in the warehouse and is interrupted by a creature attack."_

When this phase is done, the writer knows the entire story. Every scene is there. Every beat is covered. Everything that follows is execution.

---

### Phase 6 — Prose / Writing

Take each scene card and write it.

- Claude does a first pass, or the writer does, with Claude assisting
- The scene card is the spec; the prose is the implementation
- The writer can manipulate and reshape Claude's drafts — but they're never staring at a blank page

**Interaction model:** The inline `//` comment system becomes most powerful here. The writer is in flow, and the system stays out of the way unless invoked.

---

### Phase 7 — Editing & Revision

Iterative polish. Separate working context, separate tooling.

- Line-level rewriting
- Structural consistency checks
- Continuity verification against the Series Bible
- Voice and tone normalization

---

## The Interaction Model

### Primary: Chat Interface

For structured, deliberate work — world building, story development, outlining decisions. Conversational, but not generic. The chat interface should feel like working with a co-author who knows the entire series, not querying a search engine.

### Secondary: Inline `//` Comments

The core innovation. A **natural language function call** expressed directly in the document while the writer is in flow. The writer never pauses. The system handles it asynchronously.

**Syntax pattern:**

```
// WA what color is Aria's lightsaber?
```

```
// WA flag: revisit this scene's pacing
```

```
// WA change Aria's hobby from snowboarding to karate
```

**How it works:**

1. Writer types a `// WA` comment mid-document
2. Plugin intercepts it, styles it as "processing" or hides it
3. Request fires to Claude asynchronously — writer keeps writing
4. Response resolves inline, as a queued reminder, or as a background vault job — depending on the type of request

**Claude determines the response type** from the content of the comment:

|Comment type|Response|
|---|---|
|Question / lookup|Answer drops in inline|
|Flag / reminder|Queued, shown as gutter icon, surfaces later|
|Change / update|Triggers ripple analysis, updates vault, surfaces results|
|Speculative / "what if"|Sandbox branch, no immediate commitment|

---

## Ripple Analysis

When a change is made — via `// WA` comment or direct edit — the system propagates it through the vault in **three tiers**:

**Tier 1 — Auto-execute silently** Obvious, unambiguous updates. Update the Series Bible entry. Update the world building notes. Done. A link is surfaced so the writer can verify if they want.

**Tier 2 — Auto-execute and surface** Direct references in existing scenes — descriptions, named mentions, direct uses of the changed element. These are updated automatically, and the writer receives a notification with links: _"Updated 4 references in 3 scenes."_

**Tier 3 — Surface only, do not execute** Ambiguous references, thematic implications, missed opportunities. _"Since you changed this, you might want to look at these scenes — this could be a moment to show a character reaction."_ Surfaced as suggestions, never applied automatically.

---

## Proactive Context Surfacing

The system doesn't wait to be asked.

**On file open:** When the writer opens a scene file, the plugin detects it, analyzes the contents, and **auto-populates the sidebar** with relevant reference material — character profiles, ship specs, world rules for technologies mentioned — before the writer has typed a word.

**On direct edit:** When the writer edits a Series Bible entry directly (e.g., changing a character's name), the plugin diffs old vs. new and surfaces: _"You used 'Starkiller' in 7 places — want to update them?"_

The system is always watching. It never interrupts. It has information ready when you need it.

---

## Technical Architecture

|Layer|Technology|
|---|---|
|Primary UI & Vault|Obsidian (Markdown + frontmatter)|
|LLM backbone|Claude Code, called as subprocess via CLI|
|Plugin layer|Custom Obsidian plugin wrapping Claude Code|
|Editor extension|CodeMirror 6 for inline decoration and `//` interception|
|Structured workflows|Claude Skills, one per phase / interaction type|
|Heavy async tasks|Claude Code sub-agents (preserve main context window)|

**Context management strategy:**

- The vault structure provides natural session boundaries
- Frontmatter carries session IDs per file
- Sub-agents handle isolated heavy tasks without polluting the main context
- Scope modifiers on `// WA` comments control context breadth: current file, current book, full series

---

## What This Is Not

- Not a Scrivener replacement
- Not a ChatGPT writing wrapper
- Not designed for pantsers or freeform writers
- Not trying to replace the writer's creativity — trying to give it a vehicle

---

## Status

- [x] Claude Desktop + MCP proof of concept (Obsidian vault access)
- [x] Claude Code subprocess wrapped in Obsidian plugin (basic chat, functional)
- [ ] `// WA` inline comment interception (CM6 extension)
- [ ] Async response resolution and inline rendering
- [ ] Proactive context card surfacing on file open
- [ ] Ripple analysis engine (Tier 1 / 2 / 3)
- [ ] Phase-aware session and context management
- [ ] Claude Skills per phase (world building, story summary, outlining, prose, editing)
- [ ] Series Bible as structured ground truth