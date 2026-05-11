# Series Management — Design Document

Series management is the prerequisite for every task in Story Engine. Before any task can open, the plugin must know which series is active. This document covers series detection, creation, selection, and the `series-meta.json` schema.

---

## What Is a Series

A **series** is a sub-folder of a defined series root folder in the vault that contains a `/.story-engine/series-meta.json` file. The presence of that file is what identifies a folder as a Story Engine series — the plugin does not maintain a registry.

A writer can have multiple series in the same vault. They work on one at a time.

---

## Series Detection

On startup (and on vault change), the plugin scans the series root for folders containing `.story-engine/series-meta.json`. Each match is a series. The scan result is the series list shown in the launcher selector.

Detection is shallow — the plugin looks one level deep from the defined series root, then checks for `.story-engine/series-meta.json` inside each found folder. This avoids scanning the entire vault.

---

## Series Creation

When no series exist (first launch), the launcher shows a "Create Series" prompt instead of a selector. Writer enters a series name. Plugin:

1. Creates `[VaultRoot]/[Series Name]/` folder
2. Creates `[Series Name]/.story-engine/series-meta.json` with initial schema
3. Creates `[Series Name]/.story-engine/settings.json` with canvas size defaults from plugin preferences
4. Sets the new series as the active series

Series names become folder names — special characters that are invalid in filesystem paths are stripped.

---

## Series Selection UI

In the `StoryEnginePanel` launcher state:

- A dropdown shows all detected series by name
- Below the selector: the task buttons (World Building, Character Building, etc.)
- A "New Series" button triggers the creation flow

The active series is stored in plugin-level settings (`loadData/saveData`) as `activeSeries: string` (vault-relative path to the series folder). This persists across Obsidian restarts.

---

## `series-meta.json` Schema

```json
{
  "name": "The Ashori Compact",
  "created": "2026-03-13",
  "updated": "2026-03-13",

  "world_building": {
    "session_id": "session-abc123def456",
    "readiness": {
      "score": 61,
      "items": [
        { "area": "magic_system",        "status": "complete", "label": "Magic / technology system" },
        { "area": "political_structure", "status": "thin",     "label": "Political structure" },
        { "area": "geography",           "status": "thin",     "label": "Geography" },
        { "area": "history",             "status": "missing",  "label": "History / timeline" },
        { "area": "factions",            "status": "missing",  "label": "Factions / organizations" },
        { "area": "physical_rules",      "status": "complete", "label": "Core physical rules" }
      ],
      "updated_at": "2026-03-13T14:22:00Z"
    },
    "connection_cards": [
      {
        "id": "cc-a1b2c3",
        "summary": "The lunar magic cycle constrains military campaign scheduling in ways not yet addressed in imperial-military.md.",
        "documents": [
          "Series Bible/World/Magic/cycle-mechanics.md",
          "Series Bible/World/Politics/imperial-military.md"
        ],
        "status": "active",
        "created_at": "2026-03-13T14:15:00Z"
      }
    ],
    "phase_ready": false
  }
}
```

### Field Reference

| Path | Type | Description |
|---|---|---|
| `name` | string | Display name of the series |
| `created` / `updated` | date string | Series lifecycle timestamps |
| `world_building.session_id` | string \| null | Active Claude Conversation session ID. `null` = no session yet or session cleared |
| `world_building.readiness` | object \| null | Last-known Readiness Score. `null` until first Claude response |
| `world_building.connection_cards` | array | All Connection Cards (any status) for this series |
| `world_building.phase_ready` | boolean | Whether Claude has signaled WB is ready to proceed |

### Write Rules

**Plugin writes:**
- `world_building.session_id` — at Work Session close (save) and on session ID clear (error recovery)
- `world_building.readiness` — when `readiness_update` arrives in notification envelope
- `world_building.connection_cards[*].status` — when writer acts on a card
- `world_building.phase_ready` — when `phase_ready` arrives in notification envelope
- `updated` — any time the plugin writes to the file

**Claude Code writes:** Nothing in `series-meta.json`. Claude Code is not aware of this file.

**Plugin reads:**
- On session open: `session_id` (to decide `--resume` or fresh), `readiness` (initial score display), `connection_cards` (restore active cards)

---

## `settings.json` Schema

Stored at `[series]/.story-engine/settings.json`. Written by the plugin; read by Claude Code.

```json
{
  "canvas": {
    "document_node_width":  400,
    "document_node_height": 500,
    "embed_card_width":     320,
    "embed_card_height":    180,
    "sticky_width":         260,
    "sticky_height":        100
  }
}
```

The plugin writes this file on startup (for the active series) and whenever canvas size settings change in plugin preferences.

---

## Plugin Settings Addition

The following fields are added to `StoryEngineSettings` in `main.ts`:

```typescript
export interface StoryEngineSettings {
  claudePath:       string;
  flagCategories:   FlagCategoryConfig[];
  activeSeries:     string | null;   // vault-relative path to active series folder
  canvasNodeSizes: {                 // written to series settings.json
    documentWidth:  number;
    documentHeight: number;
    embedWidth:     number;
    embedHeight:    number;
    stickyWidth:    number;
    stickyHeight:   number;
  };
}
```

Default canvas sizes match the values in the WB TechnicalDesign.
