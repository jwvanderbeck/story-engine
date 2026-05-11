/**
 * main.ts — Plugin entry point
 *
 * Obsidian calls onload() when the plugin is enabled.
 * Instantiates ClaudeCodeBridge (the sole subprocess owner), registers the
 * ChatPanel view, and wires up the ribbon icon, command palette, and settings.
 */

import { Plugin, PluginSettingTab, App, Setting, WorkspaceLeaf, MarkdownView, TFolder, Menu, getIconIds } from 'obsidian';
import { ClaudeCodeBridge, type EnabledTools } from './core/ClaudeCodeBridge';
import { TaskQueue } from './core/TaskQueue';
import { ChatPanel, VIEW_TYPE_CHAT } from './sidebar/ChatPanel';
import { processingField } from './editor/DecorationManager';
import { createInlineCommentPlugin } from './editor/InlineCommentPlugin';
import { ClassificationRouter, type FlagCategoryConfig } from './editor/ClassificationRouter';
import { createAnnotationHidePlugin, toggleAnnotationVisibility, settingsChangedEffect } from './editor/AnnotationHidePlugin';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface StoryEngineSettings {
  /** Path to the claude executable. Defaults to 'claude' (relies on PATH). */
  claudePath:      string;
  /** Flag category definitions: keyword, color, optional icon. */
  flagCategories:  FlagCategoryConfig[];
  /** Which file-operation tools Claude is allowed to use. */
  enabledTools:    EnabledTools;
  /** How the chat input sends messages: 'enter' or 'ctrl-enter'. */
  sendKeyBinding:  'enter' | 'ctrl-enter';
  /** Whether to auto-summarize conversations on the session card. */
  autoSummarize:   boolean;
  /** Number of non-system messages between auto-summarize triggers. */
  autoSummarizeThreshold: number;
  /** Maximum number of concurrent Claude CLI subprocesses. */
  maxConcurrentInstances: number;
  /** Whether the cards pane in the sidebar is open (true) or collapsed (false). */
  cardsPaneOpen: boolean;
}

const DEFAULT_FLAG_CATEGORIES: FlagCategoryConfig[] = [
  { key: 'todo',       color: '#f59e0b', fgColor: '#1a1a1a' },
  { key: 'continuity', color: '#ef4444', fgColor: '#ffffff' },
  { key: 'pacing',     color: '#8b5cf6', fgColor: '#ffffff' },
  { key: 'research',   color: '#3b82f6', fgColor: '#ffffff' },
  { key: 'none',       color: '#6b7280', fgColor: '#ffffff' },
];

const DEFAULT_SETTINGS: StoryEngineSettings = {
  claudePath:     'claude',
  flagCategories: DEFAULT_FLAG_CATEGORIES,
  enabledTools:   { Read: true, Write: true, Edit: true, Grep: true, Glob: true },
  sendKeyBinding: 'enter',
  autoSummarize:  false,
  autoSummarizeThreshold: 10,
  maxConcurrentInstances: 2,
  cardsPaneOpen: true,
};

// ---------------------------------------------------------------------------
// Plugin class
// ---------------------------------------------------------------------------

export default class StoryEnginePlugin extends Plugin {
  settings!: StoryEngineSettings;

  /** Sole Claude subprocess owner — shared across all modules. */
  bridge!: ClaudeCodeBridge;

  /** Priority-based task queue — all modules submit work through this. */
  taskQueue!: TaskQueue;

  async onload() {
    console.log(`Story Engine v${BUILD_VERSION} (build ${BUILD_NUMBER})`);
    await this.loadSettings();

    // Instantiate the bridge once. All modules receive a reference to this instance.
    const vaultPath = (this.app.vault.adapter as any).getBasePath();
    this.bridge = new ClaudeCodeBridge(this.settings.claudePath, vaultPath, this.settings.enabledTools);
    this.taskQueue = new TaskQueue(this.bridge, () => this.settings.maxConcurrentInstances);

    // Register the chat panel view type
    this.registerView(
      VIEW_TYPE_CHAT,
      (leaf: WorkspaceLeaf) => new ChatPanel(leaf, this, this.taskQueue)
    );

    // Ribbon icon
    this.addRibbonIcon('bot', 'Open Story Engine', () => {
      this.activateView();
    });

    // Command palette
    this.addCommand({
      id: 'open-story-engine',
      name: 'Open Chat',
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: 'toggle-annotation-visibility',
      name: 'Toggle annotation visibility',
      callback: () => {
        const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
        const cm = (mdView?.editor as any)?.cm;
        if (cm) {
          cm.dispatch({ effects: toggleAnnotationVisibility.of() });
        }
      },
    });

    const router = new ClassificationRouter(this.taskQueue, this.app, vaultPath);

    // Register CM6 extensions for the inline // comment system.
    // Order matters: StateFields must be listed before the ViewPlugin.
    // createAnnotationHidePlugin closes over the settings getter so that
    // color/icon changes apply retroactively to all existing annotations.
    this.registerEditorExtension([
      processingField,
      createAnnotationHidePlugin(() => this.settings.flagCategories),
      createInlineCommentPlugin(router),
    ]);

    // Settings tab
    this.addSettingTab(new StoryEngineSettingTab(this.app, this));

    // Context menu: "Chat with Folder" on right-click in the file explorer
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu: Menu, file) => {
        if (!(file instanceof TFolder)) return;

        menu.addItem((item) => {
          item
            .setTitle('Chat with Folder')
            .setIcon('messages-square')
            .onClick(async () => {
              const panel = await this.activateView();
              if (panel) {
                const basePath = (this.app.vault.adapter as any).getBasePath();
                const absolutePath = `${basePath}/${file.path}`;
                await panel.startFolderSession(absolutePath, file.path);
              }
            });
        });
      })
    );

    // Re-open the panel if it was open when Obsidian last closed
    this.app.workspace.onLayoutReady(() => this.activateView());
  }

  async onunload() {
    this.taskQueue.abortAll();
  }

  /** Open (or reveal) the Story Engine chat panel in the right sidebar. */
  async activateView(): Promise<ChatPanel | null> {
    const { workspace } = this.app;

    const existing = workspace.getLeavesOfType(VIEW_TYPE_CHAT);
    if (existing.length > 0) {
      workspace.revealLeaf(existing[0]);
      return existing[0].view as ChatPanel;
    }

    const leaf = workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: VIEW_TYPE_CHAT, active: true });
      workspace.revealLeaf(leaf);
      return leaf.view as ChatPanel;
    }

    return null;
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    // If flagCategories is missing from stored data (first run after adding
    // the field), populate it from defaults.
    if (!this.settings.flagCategories?.length) {
      this.settings.flagCategories = DEFAULT_FLAG_CATEGORIES;
    }
    // Backfill fgColor for categories saved before the field was added.
    for (const cat of this.settings.flagCategories) {
      if (!cat.fgColor) cat.fgColor = '#ffffff';
    }
    // Backfill new settings for existing installations
    if (!this.settings.enabledTools) {
      this.settings.enabledTools = DEFAULT_SETTINGS.enabledTools;
    }
    if (!this.settings.sendKeyBinding) {
      this.settings.sendKeyBinding = DEFAULT_SETTINGS.sendKeyBinding;
    }
    if (this.settings.autoSummarize === undefined) {
      this.settings.autoSummarize = DEFAULT_SETTINGS.autoSummarize;
    }
    if (this.settings.autoSummarizeThreshold === undefined) {
      this.settings.autoSummarizeThreshold = DEFAULT_SETTINGS.autoSummarizeThreshold;
    }
    if (this.settings.maxConcurrentInstances === undefined) {
      this.settings.maxConcurrentInstances = DEFAULT_SETTINGS.maxConcurrentInstances;
    }
    if (this.settings.cardsPaneOpen === undefined) {
      this.settings.cardsPaneOpen = DEFAULT_SETTINGS.cardsPaneOpen;
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    // Keep the bridge in sync when settings change
    this.bridge?.setClaudePath(this.settings.claudePath);
    this.bridge?.setEnabledTools(this.settings.enabledTools);

    // Notify all open editors to rebuild annotation block widgets with the new settings.
    this.app.workspace.iterateAllLeaves(leaf => {
      const cm = (leaf.view as any)?.editor?.cm;
      if (cm) cm.dispatch({ effects: settingsChangedEffect.of() });
    });

    // Notify open chat panels so key bindings / placeholders update live.
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)) {
      (leaf.view as ChatPanel).refreshSettings();
    }
  }
}

// ---------------------------------------------------------------------------
// Settings tab
// ---------------------------------------------------------------------------

class StoryEngineSettingTab extends PluginSettingTab {
  plugin: StoryEnginePlugin;

  constructor(app: App, plugin: StoryEnginePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // ---- Claude path -------------------------------------------------------
    new Setting(containerEl)
      .setName('Claude binary path')
      .setDesc(
        'Path to the claude CLI executable. ' +
        'Use "claude" if it\'s on your system PATH, or provide the full path ' +
        '(e.g. C:\\Users\\You\\.local\\bin\\claude.exe) if Obsidian cannot find it.'
      )
      .addText((text) =>
        text
          .setPlaceholder('claude')
          .setValue(this.plugin.settings.claudePath)
          .onChange(async (value) => {
            this.plugin.settings.claudePath = value.trim() || 'claude';
            await this.plugin.saveSettings();
          })
      );

    // ---- Concurrency --------------------------------------------------------
    new Setting(containerEl)
      .setName('Max concurrent Claude instances')
      .setDesc(
        'Maximum number of Claude CLI processes that can run simultaneously. ' +
        'Higher values allow parallel tasks (e.g., chat + classification) but use more system resources.'
      )
      .addText((text) => {
        text
          .setPlaceholder('2')
          .setValue(String(this.plugin.settings.maxConcurrentInstances))
          .onChange(async (value) => {
            const n = parseInt(value, 10);
            if (n >= 1 && n <= 5) {
              this.plugin.settings.maxConcurrentInstances = n;
              await this.plugin.saveSettings();
            }
          });
        text.inputEl.type = 'number';
        text.inputEl.min = '1';
        text.inputEl.max = '5';
        text.inputEl.addClass('se-input-narrow');
      });

    // ---- Allowed tools ------------------------------------------------------
    new Setting(containerEl).setName('Allowed tools').setHeading();
    containerEl.createEl('p', {
      text: 'Control which file-operation tools Claude can use during chat sessions.',
      cls: 'setting-item-description',
    });

    const toolNames: (keyof EnabledTools)[] = ['Read', 'Write', 'Edit', 'Grep', 'Glob'];
    const toolDescs: Record<string, string> = {
      Read: 'Read file contents',
      Write: 'Create or overwrite files',
      Edit: 'Make targeted edits to files',
      Grep: 'Search file contents with regex',
      Glob: 'Find files by name pattern',
    };
    for (const tool of toolNames) {
      new Setting(containerEl)
        .setName(tool)
        .setDesc(toolDescs[tool])
        .addToggle((toggle) =>
          toggle
            .setValue(this.plugin.settings.enabledTools[tool])
            .onChange(async (value) => {
              this.plugin.settings.enabledTools[tool] = value;
              await this.plugin.saveSettings();
            })
        );
    }

    // ---- Chat input ---------------------------------------------------------
    new Setting(containerEl).setName('Chat input').setHeading();

    new Setting(containerEl)
      .setName('Send message shortcut')
      .setDesc(
        'Choose how to send messages in the chat panel. ' +
        'If using Cmd/Ctrl+Enter and it doesn\'t work, check Settings → Hotkeys for conflicting bindings.'
      )
      .addDropdown((dd) =>
        dd
          .addOption('enter', 'Enter to send, Shift+Enter for newline')
          .addOption('ctrl-enter', 'Cmd/Ctrl+Enter to send, Enter for newline')
          .setValue(this.plugin.settings.sendKeyBinding)
          .onChange(async (value) => {
            this.plugin.settings.sendKeyBinding = value as 'enter' | 'ctrl-enter';
            await this.plugin.saveSettings();
          })
      );

    // ---- Auto-summarize -----------------------------------------------------
    new Setting(containerEl).setName('Auto-summarize').setHeading();

    const thresholdSetting = new Setting(containerEl)
      .setName('Message count threshold')
      .setDesc('Generate a new summary every N messages.')
      .addText((text) => {
        text
          .setPlaceholder('10')
          .setValue(String(this.plugin.settings.autoSummarizeThreshold))
          .onChange(async (value) => {
            const n = parseInt(value, 10);
            if (n > 0) {
              this.plugin.settings.autoSummarizeThreshold = n;
              await this.plugin.saveSettings();
            }
          });
        text.inputEl.type = 'number';
        text.inputEl.min = '1';
        text.inputEl.addClass('se-input-narrow');
      });

    const updateThresholdVisibility = (enabled: boolean) => {
      thresholdSetting.settingEl.toggleClass('se-hidden', !enabled);
    };
    updateThresholdVisibility(this.plugin.settings.autoSummarize);

    new Setting(containerEl)
      .setName('Auto-summarize conversations')
      .setDesc('Automatically generate a one-sentence summary for session cards after a set number of messages.')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoSummarize)
          .onChange(async (value) => {
            this.plugin.settings.autoSummarize = value;
            updateThresholdVisibility(value);
            await this.plugin.saveSettings();
          })
      );

    // ---- Flag categories ---------------------------------------------------
    new Setting(containerEl).setName('Flag categories').setHeading();
    containerEl.createEl('p', {
      text:
        'Define category keywords and their gutter colors. ' +
        'Use these keywords in comments: // flag:todo, // flag:continuity, etc. ' +
        '"none" is the default when no keyword is given.',
      cls: 'setting-item-description',
    });

    this.renderCategoryList(containerEl);

    // Add category button
    new Setting(containerEl)
      .addButton((btn) =>
        btn
          .setButtonText('Add Category')
          .setCta()
          .onClick(async () => {
            this.plugin.settings.flagCategories.push({
              key:     'custom',
              color:   '#6b7280',
              fgColor: '#ffffff',
            });
            await this.plugin.saveSettings();
            this.display();
          })
      );
  }

  private renderCategoryList(containerEl: HTMLElement): void {
    const categories = this.plugin.settings.flagCategories;

    // Shared datalist for Lucide icon name autocomplete.
    const datalistId = 'se-icon-list';
    if (!containerEl.ownerDocument.getElementById(datalistId)) {
      const dl = containerEl.ownerDocument.createElement('datalist');
      dl.id = datalistId;
      for (const id of getIconIds()) {
        const opt = dl.appendChild(containerEl.ownerDocument.createElement('option'));
        opt.value = id;
      }
      containerEl.appendChild(dl);
    }

    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const setting = new Setting(containerEl);

      // Keyword input
      setting.addText((text) => {
        text
          .setPlaceholder('keyword')
          .setValue(cat.key)
          .onChange(async (value) => {
            categories[i].key = value.trim().toLowerCase() || 'custom';
            await this.plugin.saveSettings();
          });
        text.inputEl.addClass('se-input-keyword');
      });

      // Background color picker
      setting.addText((bgText) => {
        bgText
          .setPlaceholder('BG #rrggbb')
          .setValue(cat.color)
          .onChange(async (value) => {
            if (/^#[0-9a-fA-F]{6}$/.test(value)) {
              categories[i].color = value;
              bgPicker.value = value;
              updatePreview();
              await this.plugin.saveSettings();
            }
          });
        bgText.inputEl.addClass('se-input-color-hex');
        bgText.inputEl.setAttribute('maxlength', '7');

        const bgPicker = setting.controlEl.createEl('input', { type: 'color' });
        bgPicker.value = cat.color;
        bgPicker.title = 'Background color';
        bgPicker.addClass('se-color-picker-swatch');
        bgPicker.addEventListener('input', async () => {
          categories[i].color = bgPicker.value;
          bgText.setValue(bgPicker.value);
          updatePreview();
          await this.plugin.saveSettings();
        });
      });

      // Foreground color picker
      setting.addText((fgText) => {
        fgText
          .setPlaceholder('FG #rrggbb')
          .setValue(cat.fgColor ?? '#ffffff')
          .onChange(async (value) => {
            if (/^#[0-9a-fA-F]{6}$/.test(value)) {
              categories[i].fgColor = value;
              fgPicker.value = value;
              updatePreview();
              await this.plugin.saveSettings();
            }
          });
        fgText.inputEl.addClass('se-input-color-hex');
        fgText.inputEl.setAttribute('maxlength', '7');

        const fgPicker = setting.controlEl.createEl('input', { type: 'color' });
        fgPicker.value = cat.fgColor ?? '#ffffff';
        fgPicker.title = 'Text / icon color';
        fgPicker.addClass('se-color-picker-swatch');
        fgPicker.addEventListener('input', async () => {
          categories[i].fgColor = fgPicker.value;
          fgText.setValue(fgPicker.value);
          updatePreview();
          await this.plugin.saveSettings();
        });
      });

      // Icon input — Lucide icon name with autocomplete datalist.
      setting.addText((text) => {
        text
          .setPlaceholder('icon name')
          .setValue(cat.icon ?? '')
          .onChange(async (value) => {
            categories[i].icon = value.trim() || undefined;
            await this.plugin.saveSettings();
          });
        text.inputEl.addClass('se-input-keyword');
        text.inputEl.setAttribute('list', 'se-icon-list');
      });

      // Remove button
      setting.addExtraButton((btn) =>
        btn
          .setIcon('trash')
          .setTooltip('Remove category')
          .onClick(async () => {
            categories.splice(i, 1);
            await this.plugin.saveSettings();
            this.display();
          })
      );

      // Mini block preview showing bg + fg combination
      const preview = setting.controlEl.createEl('div', { cls: 'se-category-preview' });
      const updatePreview = () => {
        preview.style.setProperty('--se-preview-bg', categories[i].color);
        preview.style.setProperty('--se-preview-border', categories[i].fgColor ?? '#ffffff');
      };
      updatePreview();

      setting.setName('');
      setting.setDesc('');
    }
  }
}
