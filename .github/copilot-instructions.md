# Claude Code Obsidian Plugin

An Obsidian plugin that integrates with Claude Code CLI, allowing users to send prompts and receive responses directly within Obsidian's interface.

## Code Style

- **TypeScript**: Target ES2018, strict null checks enabled
- **Obsidian API conventions**: Use native CSS custom properties (`--interactive-accent`, `--text-muted`) for theming
- **UI patterns**: Message bubbles differentiated by role (user, assistant, error, system)
- **Async handling**: Promise-based with proper error handling for subprocess communication
- **Logging**: Console logs prefixed with `[Claude Code]` for easy filtering

Key pattern files:
- [src/main.ts](src/main.ts) - Plugin lifecycle and settings management
- [src/ClaudeView.ts](src/ClaudeView.ts) - UI component and subprocess handling
- [styles.css](styles.css) - Theme-adaptive styling patterns

## Architecture

**Plugin Structure**:
- `ClaudeCodePlugin` (main.ts): Entry point, handles ribbon/command registration and settings
- `ClaudeView` (ClaudeView.ts): Right sidebar panel, manages UI and Claude CLI subprocess communication
- `ClaudeSettingTab` (main.ts): Settings interface for Claude binary path configuration

**Claude CLI Integration**:
- Spawns subprocess with args: `['-p', prompt, '--output-format', 'json', '--resume', sessionId]`
- Expects JSON response format with `result`, `session_id`, and optional cost/duration fields  
- Runs in vault root directory context
- Session continuity maintained via session ID persistence

**Data Flow**: User input → `sendMessage()` → `spawn()` Claude CLI → Parse JSON response → Update UI

## Build and Test

**Development Commands**:
```bash
npm install          # Install dependencies
npm run build        # Compile TypeScript to main.js  
npm run dev          # Watch mode compilation
```

**Development Workflow**:
1. Run `npm run dev` for live recompilation
2. Restart Obsidian (Ctrl+R) or toggle plugin to reload changes
3. Use DevTools console (Ctrl+Shift+I) for debugging output
4. Settings stored in `data.json` within plugin folder

**Build Configuration**:
- esbuild targets CommonJS format (required by Obsidian)
- Externals: `obsidian`, `electron`, Node.js builtins (provided by Obsidian runtime)
- Output: Single `main.js` file in plugin root

## Conventions

**For C#/Unity developers new to this stack**:

- **Subprocess handling**: Use `spawn()` with `{shell: false}` to avoid Windows quoting issues
- **Async patterns**: Promise-based, not Task-based; use `await` but remember callbacks return immediately
- **TypeScript strict mode**: `null` ≠ `undefined`, always check before property access
- **Settings persistence**: Must explicitly call `saveSettings()` after modifying settings object
- **CSS custom properties**: Use `var(--interactive-accent)` instead of hardcoded colors
- **Plugin lifecycle**: Call `activateView()` in `onLayoutReady()` for view persistence

**Critical subprocess config**:
```typescript
spawn(claudePath, args, {
  shell: false,           // Prevents quoting issues
  windowsHide: true,      // Hide command window
  stdio: ['ignore', 'pipe', 'pipe'],  // Close stdin immediately
  cwd: vaultPath         // Run in vault context
})
```

**Obsidian plugin patterns**:
- Always register views in `onload()` before activating
- Use `registerView()` / `ItemView` for persistent panels  
- Settings tab extends `PluginSettingTab`
- Ribbon icons use Lucide icon names
- Commands appear in Command Palette (Ctrl+P)

## Development Environment

**Dependencies**: Obsidian API, esbuild, TypeScript 5.3+
**Plugin location**: `.obsidian/plugins/claude-code/` (manifest.json + main.js required)
**Claude CLI**: Configurable path in settings, defaults to system PATH resolution
**Debugging**: Use browser DevTools, check console for `[Claude Code]` prefixed logs