# Story Engine User Manual
## World Building

---

### What World Building Is

World Building is where you define the rules, systems, and fabric of your story's universe before you write a word of prose. Not setting descriptions — those belong in your scenes. This is the sourcebook: how does power work, who holds it, what are the physical and social laws, what makes this world distinct from every other world in its genre.

Think of it as building the RPG bible for a game no one else will ever run. You need to know the rules even when you never state them explicitly on the page. Your reader will feel it when you don't.

World Building produces the World layer of your Series Bible — a set of focused documents covering geography, political structures, magic or technology systems, history, factions, and whatever else your story requires. These documents become the ground truth that every subsequent phase references. The more complete and consistent they are now, the less friction you encounter later.

You don't have to finish World Building before moving on. You have to do enough of it. The Readiness Score tells you when you're there.

---

### Opening a World Building Session

From the Story Engine sidebar, select your series and click **World Building**. If this is your first session, Story Engine opens a new workspace. If you've been here before, it reopens where you left off.

The World Building workspace has two components:

**The Canvas** fills most of your screen. Initially it's empty except for a single placeholder card in the center labeled with your series name. This is where your world documents will live as they're created — not as links or file names, but as readable, open documents arranged in space. By the end of World Building, this Canvas is a map of your world's systems and how they connect to each other.

**The Chat panel** sits on the right. This is your primary working surface. Claude opens the session here.

When you start a first session, Claude's opening message is not "how can I help?" It's a question:

> *Before we get into specifics — what's the one thing about this world that feels most alive to you right now? The thing you already know, even if you can't explain all of it yet.*

This is intentional. Claude is not asking what you've planned. It's asking what you have. Start there. Everything else follows.

---

### How the Session Works

World Building is a conversation with a document building beside it. You talk; Claude listens, probes, and pushes back. As decisions emerge and solidify, Claude creates focused vault documents and places them on the Canvas as readable cards. You don't organize them — that happens automatically, grouped by category.

A typical early exchange might look like this:

> **You:** The world has two moons, which affect tides and also the magic system. Magic draws on lunar alignment so it's cyclical — stronger at certain times, almost absent at others.
>
> **Claude:** Cyclical magic has interesting structural implications. When you say "almost absent" at the low point — do practitioners lose access entirely, or does it just cost significantly more? And is the cycle predictable enough that people plan around it, like a weather system, or is it irregular enough to be genuinely uncertain?

Claude is not asking these questions to fill out a form. It's probing for implications — places where your rule, taken to its conclusion, creates constraints you'll need to honor later or contradictions you'll want to resolve now. Every question is diagnostic.

When an exchange produces something worth locking down — a rule, a structure, a named element — Claude writes it to a document in the vault and drops that document onto the Canvas. You'll see the card appear. It contains real content, not a summary. You can click it open, read it, and edit it directly if something is wrong.

You keep talking. More cards appear. The Canvas fills.

---

### The Canvas as Working Surface

The Canvas is not decorative. It's your awareness layer — a way to see what you've built and what's missing, without navigating the file tree.

Documents are grouped loosely by category. Claude places them:

- Geography and physical world — upper left
- Political and social structures — upper right  
- Magic or technology systems — center
- History and timeline — lower left
- Factions and organizations — lower right

These are starting positions. You can move cards anywhere. Claude doesn't care about the layout — it reads the documents, not their positions.

**Reading a card:** Every document card on the Canvas shows the first several lines of the document. Click the card to expand it to full size. It's a live vault document — edits you make here are saved to the Series Bible immediately.

**Seeing the shape:** As cards accumulate, you start to see what's developed and what's still empty space on the Canvas. That empty space is signal. A heavily developed magic system with almost nothing on the political side is worth noticing.

**Zooming out:** Use standard Canvas zoom to get a full overview. At low zoom, cards show titles only. This is the 30,000-foot view — enough to see the overall shape without reading anything.

---

### Connection Cards

Periodically during the session, Claude surfaces a **Connection Card** in the chat panel. These are visually distinct from regular messages — a different background, a link icon, two document references side by side.

A Connection Card looks like this:

> **⟷ Connection**
> The lunar magic cycle you defined (predictable, ~28 days) creates an interesting tension with the political structure: if every major battle or siege requires magical support, military planners would schedule campaigns around the lunar calendar. Your empire's military doctrine may be more constrained than you've implied so far.
>
> *Relevant documents: magic-system.md · imperial-military.md*
> `Explore` `Note it` `Dismiss`

**Explore** opens a focused sub-conversation on that connection. **Note it** adds a flagged entry to the Decision Log without opening a conversation. **Dismiss** removes the card.

Connection Cards are not interruptions — they sit in the chat until you're ready. Claude continues the main conversation regardless of whether you've addressed them. They accumulate at the bottom of the chat and can be reviewed at any time.

Connection Cards are one of the most valuable outputs of a World Building session. They show you the shape of your world in a way that developing each system in isolation never can. A world that coheres — where the magic system and the political structure and the history are all pulling in the same direction — is a world that feels real. Connection Cards are how you find that coherence before you've written a single scene.

---

### When You're Stuck

If you don't know the answer to something Claude asks, say so. "I don't know yet" is a valid answer and Claude knows what to do with it.

Claude will respond in one of three ways depending on what's stuck:

**If the question is optional at this stage:** Claude marks the item as deferred in the relevant document (`status: deferred`) and moves on. The Readiness Score will reflect it, but it won't block you.

**If the question matters but you have no instinct:** Claude offers options — not an exhaustive list, but two or three meaningfully different directions, each with a brief implication. "Option A gives you a world where access to power is hereditary and stable but brittle. Option B gives you a world where power is earned and dynamic but chaotic. Which feels closer to the story you're trying to tell?" You react; Claude narrows.

**If the question is foundational and the answer really matters:** Claude won't let you skip it. It will find a different angle on the same question. "Let me try this a different way — think about the antagonist. How did they get power? Work backward from that."

---

### Direct Editing on the Canvas

You don't have to go through chat to update a document. Click any card on the Canvas to open it, and edit directly. Claude watches for changes.

When you make a direct edit — change a rule, rename a faction, revise a system — Claude surfaces a brief notification in the chat panel:

> *You changed the healing magic limitation in magic-system.md. This may affect 2 other documents that reference healing in military and religious contexts. Want me to check them?*

`Yes, check them` `No thanks`

This is a lightweight Ripple check, not a full analysis. It takes a few seconds. The result is a short list of specific passages in other documents that may need revisiting. You decide what to do with each one.

---

### Selecting and Drilling In

When a document has developed enough content that a specific section feels thin or unresolved, you can select it and ask for more.

**In a Canvas document card:** Select any text in the document, right-click, and choose **Develop this** from the context menu. Claude opens a focused chat exchange on just that section. When the exchange produces new content, it's written back to the document and the card updates.

**In the chat panel:** Highlight any Claude message and right-click to **Add to [document name]**. If Claude surfaced an interesting implication in conversation that never made it into a document, this is how you capture it.

---

### The Consistency Oracle

At any point during World Building — but most usefully once you have several documents developed — you can run the Consistency Oracle.

From the Canvas, click **Run Oracle** in the toolbar. Claude performs a structured analysis across all World Building documents, looking for:

- Internal contradictions (Rule A and Rule B cannot both be true)
- Unresolved implications (Rule A logically implies Situation C, which you haven't addressed)
- Missing load-bearing elements (your political structure requires an enforcement mechanism you haven't defined)

The Oracle produces a structured report, not a chat message. It opens in a new panel with flagged items organized by severity:

**Must resolve** — genuine contradictions. These will cause problems downstream. Each item includes the two conflicting passages and a brief explanation of the conflict.

**Should consider** — implications you haven't addressed. Not contradictions, but gaps that will surface during Writing if you don't handle them now.

**Worth knowing** — patterns and resonances. "Your magic system, political structure, and history all share a theme of cyclical decay and renewal. This appears to be unintentional — it might be worth deciding if it's thematic or coincidental."

Work through the Oracle results in whatever order you prefer. Each item has an `Open documents` button that pins the relevant cards side by side on the Canvas for comparison. Resolve, defer, or dismiss each one. When you close the Oracle report, the Readiness Score updates.

You can run the Oracle as many times as you want. It doesn't change your documents — it only reports.

---

### Ending a Session

There is no autosave problem — your vault documents are saved continuously. But a session has a formal close.

When you're done for the day, type `done` in the chat, or click **Close Session** in the toolbar. Claude writes the Session Log to the vault:

```markdown
# World Building Session — [date]

## What was worked on
- Magic system: lunar cycle mechanics, cost structure, practitioner limits
- Political structure: imperial hierarchy, provincial governance
- History: founding event, first collapse, current era

## Decisions made
- Healing magic cannot restore memory or emotion (→ Decision Log)
- Lunar cycle is 31 days, not 28 (→ magic-system.md updated)
- The empire has three internal factions, not two (→ political-factions.md)

## Open items
- Military doctrine implications of magic cycle (Connection Card, not resolved)
- Northern geography: placeholder only, not developed

## Readiness Score at close: 61%
```

You don't write this. You don't review it before it's saved. It's there when you need it — when you return after three weeks away and can't remember where you left off, when you're in Writing and need to know why you made a particular world rule the way you did.

---

### The Readiness Score

The Readiness Score appears as a persistent card at the bottom of the chat panel. It shows a percentage and, when expanded, a checklist of what World Building requires before Character Building and Story Summary can be properly supported.

The score uses three states:

🟢 **Complete** — this area is sufficiently developed.  
🟡 **Thin** — something exists here but it's not load-bearing yet. It may cause problems later.  
🔴 **Missing** — this area has nothing. It's a known gap.

A typical partially-complete score might look like:

```
World Building Readiness — 61%

🟢 Core physical rules defined
🟢 Magic / technology system — mechanics clear
🟡 Political structure — hierarchy defined, enforcement mechanism missing
🟡 Geography — major regions sketched, no detail
🔴 History — founding event only, no connective tissue
🔴 Factions — named but not characterized
```

Click any 🟡 or 🔴 item to jump directly to a focused chat session on that area. Claude will open with a targeted question rather than asking where you want to start.

You do not need 100% to proceed. The Readiness Score is informational, not a gate. When the score is high enough that Claude assesses your world can support the character and story work ahead, the **Proceed to Character Building** button activates. You can override this and proceed at any score — but the system will tell you what you're proceeding without.

---

### What World Building Produces

When you leave World Building, your vault contains:

- A set of focused Markdown documents in `/Series Bible/World/` covering every area you developed
- A Canvas saved as `/Canvases/World Building.canvas` showing all documents in their spatial arrangement
- A Session Log for each session worked
- Decision Log entries for every significant choice made
- An updated Fact Index with physical rules and world constraints
- Deferred items flagged for later resolution

None of this required you to organize a file structure, write documentation, or maintain a separate reference system. You had a conversation. The system built the record.

---

### A Note on Permanence

Nothing in World Building is locked permanently. You can return at any time during any subsequent phase and change anything. Change a faction's name, revise a magic rule, add a continent that didn't exist before.

When you make a change this late, the Ripple Analysis runs automatically and shows you everything that may be affected across the vault. The more developed your series, the longer that list may be. That's not a problem — it's the system doing what a human editor could never do at scale.

The world changes when the story demands it. Story Engine handles the paperwork.