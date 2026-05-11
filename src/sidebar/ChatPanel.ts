/**
 * ChatPanel.ts — The persistent sidebar chat panel.
 *
 * Layout:
 *   ┌──────────────────┬─────┬────────────────┐
 *   │   Version bar    │     │                │
 *   ├──────────────────┤ TAB │                │
 *   │   Info bar       │ BAR │   Cards pane   │
 *   ├──────────────────┤  +  │   (sessions,   │
 *   │                  │ tog │    context)    │
 *   │   Chat area      │ gle │                │
 *   │   (messages)     │     │                │
 *   │                  │     │                │
 *   ├──────────────────┤     │                │
 *   │   Input row      │     │                │
 *   └──────────────────┴─────┴────────────────┘
 *
 * The vertical tab bar sits between the chat and the cards pane.
 * It controls what appears in the cards pane and includes a
 * collapse/expand toggle. The cards pane is resizable via drag.
 */

import { ItemView, WorkspaceLeaf, Notice, MarkdownRenderer, setIcon, Menu } from 'obsidian';
import type ClaudeCodePlugin from '../main';
import type { ClaudeResponse, StreamEvent } from '../core/ClaudeCodeBridge';
import { TaskQueue, type TaskHandle, Priority, TaskAbortError } from '../core/TaskQueue';
import { SessionStore, ChatSession, ContextUsage } from './SessionStore';
import { summarizeSessionPrompt } from '../prompts';

export const VIEW_TYPE_CHAT = 'story-engine-chat';

// Tab definitions for the vertical tab bar
interface TabDef {
  id: string;
  icon: string;
  tooltip: string;
}

const TABS: TabDef[] = [
  { id: 'sessions', icon: 'messages-square', tooltip: 'Chat Sessions' },
  // Future tabs: context cards, characters, world, etc.
];

// ---------------------------------------------------------------------------
// ChatPanel
// ---------------------------------------------------------------------------

export class ChatPanel extends ItemView {
  private plugin: ClaudeCodePlugin;
  private taskQueue: TaskQueue;
  sessionStore: SessionStore;

  // Current active session state
  private activeSession: ChatSession | null = null;
  private isRunning = false;

  /** Running tasks keyed by session ID — lets background tasks complete after session switch. */
  private runningTasks: Map<string, TaskHandle> = new Map();

  /**
   * Monotonically increasing counter, bumped on every session switch.
   * sendMessage captures the current value; if it changes mid-flight the
   * UI update is skipped (the user switched away).
   */
  private viewEpoch = 0;

  // DOM refs
  private outputEl!: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private sessionLabel!: HTMLSpanElement;
  private folderLabel!: HTMLElement;
  private cardsPaneEl!: HTMLElement;
  private cardsContentEl!: HTMLElement;
  private tabBarEl!: HTMLElement;
  private activeTabId: string = 'sessions';

  /** Interval that refreshes relative timestamps on session cards. */
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: ClaudeCodePlugin, taskQueue: TaskQueue) {
    super(leaf);
    this.plugin = plugin;
    this.taskQueue = taskQueue;
    this.sessionStore = new SessionStore(plugin);
  }

  getViewType(): string { return VIEW_TYPE_CHAT; }
  getDisplayText(): string { return 'Story Engine'; }
  getIcon(): string { return 'bot'; }

  // --- Lifecycle ---

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass('se-root');

    await this.sessionStore.load();
    this.buildUI(container);

    // Restore active session if one was saved
    const activeId = this.sessionStore.getActiveSessionId();
    if (activeId) {
      const session = this.sessionStore.getSession(activeId);
      if (session) {
        this.loadSession(session);
      }
    }

    // Refresh relative timestamps every 30 seconds
    this.refreshTimer = setInterval(() => this.refreshTimestamps(), 30_000);
  }

  async onClose(): Promise<void> {
    // Panel is closing — abort all running tasks across all sessions
    for (const handle of this.runningTasks.values()) {
      handle.abort();
    }
    this.runningTasks.clear();
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  // --- UI Construction ---

  private buildUI(container: HTMLElement): void {
    // ── Main horizontal layout: center | tab bar | cards pane ──
    const layout = container.createDiv({ cls: 'se-layout' });

    // ── Center column: version + info + chat + input ──
    const centerCol = layout.createDiv({ cls: 'se-center-col' });
    this.buildCenterColumn(centerCol);

    // ── Vertical tab bar (between center and cards) ──
    this.tabBarEl = layout.createDiv({ cls: 'se-tab-bar' });
    this.buildTabBar();

    // ── Cards pane (right) with resize handle ──
    const collapsed = !this.plugin.settings.cardsPaneOpen;
    this.cardsPaneEl = layout.createDiv({
      cls: `se-cards-pane${collapsed ? ' se-cards-collapsed' : ''}`,
    });

    // Resize handle on the left edge of the cards pane
    const resizeHandle = this.cardsPaneEl.createDiv({ cls: 'se-cards-resize-handle' });
    this.setupResizeHandle(resizeHandle);

    this.cardsContentEl = this.cardsPaneEl.createDiv({ cls: 'se-cards-content' });

    // Render initial tab content
    this.renderCardsContent();
  }

  private buildTabBar(): void {
    // Collapse/expand toggle at the top of the tab bar
    const toggleBtn = this.tabBarEl.createDiv({
      cls: 'se-tab-btn se-tab-toggle',
      attr: { 'aria-label': 'Toggle cards pane', title: 'Toggle cards pane' },
    });
    setIcon(toggleBtn, this.plugin.settings.cardsPaneOpen ? 'panel-right-close' : 'panel-right-open');
    toggleBtn.addEventListener('click', () => this.toggleCardsPane());

    for (const tab of TABS) {
      const btn = this.tabBarEl.createDiv({
        cls: `se-tab-btn ${tab.id === this.activeTabId ? 'se-tab-active' : ''}`,
        attr: { 'aria-label': tab.tooltip, title: tab.tooltip },
      });
      setIcon(btn, tab.icon);
      btn.addEventListener('click', () => this.switchTab(tab.id));
    }
  }

  private buildCenterColumn(col: HTMLElement): void {
    // ── Version label ──
    const versionBar = col.createDiv({ cls: 'se-version-bar' });
    versionBar.createSpan({
      cls: 'se-version-label',
      text: `Story Engine v${BUILD_VERSION} (build ${BUILD_NUMBER})`,
    });

    // ── Info bar ──
    const infoBar = col.createDiv({ cls: 'se-info-bar' });

    this.sessionLabel = infoBar.createSpan({
      cls: 'se-session-label',
      text: 'No active session',
    });

    const newSessionBtn = infoBar.createEl('button', {
      cls: 'se-btn-secondary',
      text: '+ New',
    });
    newSessionBtn.addEventListener('click', () => this.newSession());

    // Folder context indicator
    this.folderLabel = col.createDiv({ cls: 'se-folder-label se-hidden' });

    // ── Message output area ──
    this.outputEl = col.createDiv({ cls: 'se-output' });

    // ── Input row ──
    const inputRow = col.createDiv({ cls: 'se-input-row' });

    this.inputEl = inputRow.createEl('textarea', { cls: 'se-input' });
    this.updateInputPlaceholder();

    this.inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const binding = this.plugin.settings.sendKeyBinding;
        if (binding === 'enter' && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          this.sendMessage();
        } else if (binding === 'ctrl-enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          this.sendMessage();
        }
      }
    });

    this.sendBtn = inputRow.createEl('button', {
      cls: 'se-btn-primary',
      text: 'Send',
    });
    this.sendBtn.addEventListener('click', () => this.sendMessage());
  }

  // --- Tab management ---

  private switchTab(tabId: string): void {
    this.activeTabId = tabId;

    // Update tab button styles (exclude the toggle button)
    const buttons = this.tabBarEl.querySelectorAll('.se-tab-btn:not(.se-tab-toggle)');
    buttons.forEach((btn, i) => {
      btn.toggleClass('se-tab-active', TABS[i].id === tabId);
    });

    // Open the cards pane if collapsed
    if (this.cardsPaneEl.hasClass('se-cards-collapsed')) {
      this.cardsPaneEl.removeClass('se-cards-collapsed');
      const toggleBtn = this.tabBarEl.querySelector('.se-tab-toggle');
      if (toggleBtn) {
        toggleBtn.empty();
        setIcon(toggleBtn as HTMLElement, 'panel-right-close');
      }
      this.plugin.settings.cardsPaneOpen = true;
      this.plugin.saveSettings();
    }

    this.renderCardsContent();
  }

  private toggleCardsPane(): void {
    const isCollapsed = this.cardsPaneEl.hasClass('se-cards-collapsed');
    this.cardsPaneEl.toggleClass('se-cards-collapsed', !isCollapsed);

    // Clear any inline width set by resize dragging so the CSS class takes effect
    this.cardsPaneEl.style.removeProperty('width');

    // Update the toggle icon in the tab bar
    const toggleBtn = this.tabBarEl.querySelector('.se-tab-toggle');
    if (toggleBtn) {
      toggleBtn.empty();
      setIcon(toggleBtn as HTMLElement, isCollapsed ? 'panel-right-close' : 'panel-right-open');
    }

    // Persist the open/collapsed state
    this.plugin.settings.cardsPaneOpen = isCollapsed; // was collapsed, now open
    this.plugin.saveSettings();
  }

  // --- Cards pane resize ---

  private setupResizeHandle(handle: HTMLElement): void {
    let startX = 0;
    let startWidth = 0;

    const onMouseMove = (e: MouseEvent) => {
      // Dragging left increases width, dragging right decreases
      const delta = startX - e.clientX;
      const newWidth = Math.max(120, Math.min(500, startWidth + delta));
      this.cardsPaneEl.style.width = `${newWidth}px`;
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.removeClass('se-resizing');
    };

    handle.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();
      startX = e.clientX;
      startWidth = this.cardsPaneEl.offsetWidth;
      document.body.addClass('se-resizing');
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }

  // --- Cards pane rendering ---

  private renderCardsContent(): void {
    this.cardsContentEl.empty();

    switch (this.activeTabId) {
      case 'sessions':
        this.renderSessionCards();
        break;
    }
  }

  private renderSessionCards(): void {
    const sessions = this.sessionStore.getSessions();

    if (sessions.length === 0) {
      const empty = this.cardsContentEl.createDiv({ cls: 'se-card-empty' });
      empty.createSpan({ text: 'No sessions yet' });
      empty.createEl('br');
      empty.createSpan({ cls: 'se-text-muted', text: 'Click "+ New" to start' });
      return;
    }

    for (const session of sessions) {
      const isActive = this.activeSession?.id === session.id;
      const card = this.cardsContentEl.createDiv({
        cls: `se-session-card ${isActive ? 'se-session-card-active' : ''}`,
      });

      // Card header: name + actions
      const header = card.createDiv({ cls: 'se-session-card-header' });

      const nameEl = header.createSpan({ cls: 'se-session-card-name', text: session.name });
      nameEl.contentEditable = 'false';

      const actions = header.createDiv({ cls: 'se-session-card-actions' });

      // Rename button
      const renameBtn = actions.createEl('button', {
        cls: 'se-card-action-btn',
        attr: { 'aria-label': 'Rename', title: 'Rename' },
      });
      setIcon(renameBtn, 'pencil');
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.startRenameSession(session, nameEl);
      });

      // Delete button
      const deleteBtn = actions.createEl('button', {
        cls: 'se-card-action-btn se-card-action-delete',
        attr: { 'aria-label': 'Delete', title: 'Delete' },
      });
      setIcon(deleteBtn, 'trash-2');
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteSessionWithConfirm(session);
      });

      // Card body: preview + metadata
      const body = card.createDiv({ cls: 'se-session-card-body' });

      // Card preview: summary if available, otherwise last message
      if (session.summary) {
        body.createDiv({
          cls: 'se-session-card-preview',
          text: session.summary,
          attr: { title: session.summary },
        });
      } else {
        const lastMsg = session.messages.filter(m => m.role !== 'system').pop();
        if (lastMsg) {
          const preview = lastMsg.text.length > 80
            ? lastMsg.text.slice(0, 80) + '...'
            : lastMsg.text;
          body.createDiv({
            cls: 'se-session-card-preview',
            text: preview,
            attr: { title: lastMsg.text },
          });
        } else {
          body.createDiv({ cls: 'se-session-card-preview se-text-muted', text: 'Empty session' });
        }
      }

      // Metadata line
      const meta = body.createDiv({ cls: 'se-session-card-meta' });
      const msgCount = session.messages.filter(m => m.role !== 'system').length;
      meta.createSpan({ text: `${msgCount} message${msgCount !== 1 ? 's' : ''}` });
      meta.createSpan({ text: ' · ' });
      const timeSpan = meta.createSpan({
        text: this.formatRelativeTime(session.lastActiveAt),
        attr: { 'data-timestamp': String(session.lastActiveAt) },
      });
      // Keep the span reference for the refresh timer
      void timeSpan;

      if (session.folderDisplayPath) {
        meta.createSpan({ text: ' · ' });
        const folderSpan = meta.createSpan({ cls: 'se-session-card-folder' });
        setIcon(folderSpan, 'folder');
        folderSpan.appendText(` ${session.folderDisplayPath}`);
      }

      // Context usage progress bar
      if (session.contextUsage) {
        const cu = session.contextUsage;
        const totalTokens = cu.inputTokens + cu.outputTokens;
        const pct = Math.min(100, (totalTokens / cu.contextWindow) * 100);
        const barColor = pct > 85 ? 'var(--text-error)' : pct > 60 ? '#f59e0b' : 'var(--interactive-accent)';

        const barContainer = body.createDiv({ cls: 'se-context-bar' });
        const track = barContainer.createDiv({ cls: 'se-context-bar-track' });
        const fill = track.createDiv({ cls: 'se-context-bar-fill' });
        fill.style.setProperty('--se-bar-width', `${pct}%`);
        fill.style.setProperty('--se-bar-color', barColor);

        const label = barContainer.createDiv({ cls: 'se-context-bar-label' });
        label.textContent = `${this.formatTokenCount(totalTokens)} / ${this.formatTokenCount(cu.contextWindow)}`;
        if (cu.totalCostUsd > 0) {
          label.textContent += ` · $${cu.totalCostUsd.toFixed(3)}`;
        }
      }

      // Click to switch session
      card.addEventListener('click', () => {
        if (!isActive) {
          this.loadSession(session);
          this.renderCardsContent();
        }
      });

      // Context menu
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const menu = new Menu();
        menu.addItem((item) => {
          item
            .setTitle('Update Summary')
            .setIcon('sparkles')
            .onClick(async () => {
              await this.generateSummary(session);
              new Notice('Summary updated');
            });
        });
        menu.showAtMouseEvent(e);
      });
    }
  }

  private startRenameSession(session: ChatSession, nameEl: HTMLSpanElement): void {
    nameEl.contentEditable = 'true';
    nameEl.focus();

    // Select all text
    const range = document.createRange();
    range.selectNodeContents(nameEl);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    const finish = async () => {
      nameEl.contentEditable = 'false';
      const newName = nameEl.textContent?.trim();
      if (newName && newName !== session.name) {
        await this.sessionStore.renameSession(session.id, newName);
        session.name = newName;
        if (this.activeSession?.id === session.id) {
          this.sessionLabel.setText(newName);
        }
      } else {
        nameEl.textContent = session.name;
      }
    };

    nameEl.addEventListener('blur', finish, { once: true });
    nameEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        nameEl.blur();
      } else if (e.key === 'Escape') {
        nameEl.textContent = session.name;
        nameEl.blur();
      }
    }, { once: true });
  }

  private async deleteSessionWithConfirm(session: ChatSession): Promise<void> {
    // Simple confirmation — could be upgraded to a modal later
    const msgCount = session.messages.length;
    if (msgCount > 0) {
      const confirmed = confirm(`Delete "${session.name}" (${msgCount} messages)?`);
      if (!confirmed) return;
    }

    await this.sessionStore.deleteSession(session.id);

    if (this.activeSession?.id === session.id) {
      this.activeSession = null;
      this.outputEl.empty();
      this.sessionLabel.setText('No active session');
      this.folderLabel.addClass('se-hidden');
      this.folderLabel.empty();
    }

    this.renderCardsContent();
  }

  // --- Session management ---

  private async loadSession(session: ChatSession): Promise<void> {
    // Bump epoch so any in-flight sendMessage skips UI updates for the old session
    this.viewEpoch++;
    this.activeSession = session;

    // If the session we're switching TO has a running task, reflect that
    this.setRunningState(this.runningTasks.has(session.id));

    await this.sessionStore.setActiveSessionId(session.id);

    // Update UI
    this.sessionLabel.setText(session.name);

    if (session.folderCwd && session.folderDisplayPath) {
      this.folderLabel.empty();
      this.folderLabel.createSpan({ text: `📁 ${session.folderDisplayPath}` });
      this.folderLabel.removeClass('se-hidden');
    } else {
      this.folderLabel.addClass('se-hidden');
      this.folderLabel.empty();
    }

    // Replay messages
    this.outputEl.empty();
    for (const msg of session.messages) {
      this.appendMessage(msg.role, msg.text, false);
    }
  }

  async newSession(): Promise<void> {
    // Bump epoch so any in-flight sendMessage skips UI updates for the old session
    this.viewEpoch++;
    this.setRunningState(false);

    const session = await this.sessionStore.createSession();
    this.activeSession = session;

    this.sessionLabel.setText(session.name);
    this.folderLabel.addClass('se-hidden');
    this.folderLabel.empty();
    this.outputEl.empty();
    this.appendMessage('system', '─── New session ───', false);

    this.renderCardsContent();
    this.inputEl.focus();
  }

  private async sendMessage(): Promise<void> {
    const prompt = this.inputEl.value.trim();
    if (!prompt || this.isRunning) return;

    // Auto-create a session if none active
    if (!this.activeSession) {
      await this.newSession();
    }
    const session = this.activeSession!;
    const epoch = this.viewEpoch;

    /** True while the user is still viewing the session that fired this send. */
    const isStillViewing = () => this.viewEpoch === epoch;

    this.inputEl.value = '';
    this.setRunningState(true);
    this.appendMessage('user', prompt);
    await this.sessionStore.addMessage(session.id, 'user', prompt);

    // Collect all transient thinking/streaming bubbles so we can remove them on completion
    const streamBubbles: HTMLElement[] = [];
    let thinkingText = '';
    let currentThinkingEl: HTMLElement | null = null;

    // Persistent "Thinking..." indicator — always stays at the bottom
    const indicatorEl = this.outputEl.createDiv({ cls: 'se-message se-msg-thinking-indicator' });
    indicatorEl.createSpan({ cls: 'se-role-label', text: 'Claude' });
    indicatorEl.createDiv({ cls: 'se-message-content', text: 'Thinking...' });
    this.outputEl.scrollTop = this.outputEl.scrollHeight;

    const onStream = (event: StreamEvent): void => {
      // If the user switched away, skip all DOM updates (the task keeps running)
      if (!isStillViewing()) return;

      if (event.type === 'thinking') {
        thinkingText += event.content;
        // Create a new bubble for the first thinking chunk, reuse for subsequent
        if (!currentThinkingEl) {
          currentThinkingEl = this.appendStreamBubble('');
          streamBubbles.push(currentThinkingEl);
        }
        const contentEl = currentThinkingEl!.querySelector('.se-message-content') as HTMLElement;
        const display = thinkingText.length > 500
          ? '…' + thinkingText.slice(-500)
          : thinkingText;
        contentEl.textContent = display;
        // Keep indicator at the bottom
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      } else if (event.type === 'tool_use') {
        // Each tool use gets its own bubble; reset thinking accumulator for next block
        currentThinkingEl = null;
        thinkingText = '';
        const toolEl = this.appendStreamBubble(`Using tool: ${event.tool}`);
        streamBubbles.push(toolEl);
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      } else if (event.type === 'text') {
        // Text arriving means a new turn of output; reset thinking for next round
        currentThinkingEl = null;
        thinkingText = '';
        const textEl = this.appendStreamBubble(event.content);
        streamBubbles.push(textEl);
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      }
    };

    try {
      const handle = this.taskQueue.submit(prompt, {
        priority: Priority.High,
        sessionId: session.claudeSessionId ?? undefined,
        cwd: session.folderCwd ?? undefined,
        onStream,
      });
      this.runningTasks.set(session.id, handle);
      const response = await handle.promise;

      // --- Always persist to the store (regardless of which session is viewed) ---

      if (response.is_error) {
        await this.sessionStore.addMessage(session.id, 'error', response.result);
      } else {
        await this.sessionStore.addMessage(session.id, 'assistant', response.result);
        await this.sessionStore.updateClaudeSessionId(session.id, response.session_id);
        session.claudeSessionId = response.session_id;
        await this.extractAndSaveUsage(session.id, response);

        if (response.total_cost_usd !== undefined || response.cost_usd !== undefined) {
          const cost = response.total_cost_usd ?? response.cost_usd ?? 0;
          console.debug(`[ChatPanel] Cost: $${cost.toFixed(4)}, Duration: ${response.duration_ms}ms`);
        }
      }

      // --- Only touch the DOM if the user is still viewing this session ---

      if (isStillViewing()) {
        for (const el of streamBubbles) el.remove();
        indicatorEl.remove();

        if (response.is_error) {
          this.appendMessage('error', `Claude error: ${response.result}`);
        } else {
          this.appendMessage('assistant', response.result);
          this.sessionLabel.setText(session.name);
        }
      }

      // Cards always reflect all sessions — update regardless
      this.renderCardsContent();

      // Fire-and-forget auto-summarize check (doesn't block the user)
      this.maybeTriggerAutoSummarize(session);
    } catch (err) {
      // Silently swallow abort errors (panel closed)
      if (err instanceof TaskAbortError) {
        return;
      }

      const message = err instanceof Error ? err.message : String(err);
      await this.sessionStore.addMessage(session.id, 'error', message);

      if (isStillViewing()) {
        for (const el of streamBubbles) el.remove();
        indicatorEl.remove();
        this.appendMessage('error', `Failed to run claude: ${message}`);
        new Notice(`Story Engine error: ${message}`, 5000);
      }
    } finally {
      this.runningTasks.delete(session.id);

      // Only reset running state if the user is still viewing this session
      if (isStillViewing()) {
        this.setRunningState(false);
      }
    }
  }

  // --- UI Helpers ---

  private appendMessage(
    role: 'user' | 'assistant' | 'assistant-thinking' | 'system' | 'error',
    text: string,
    _persist = true,
  ): HTMLElement {
    const msgEl = this.outputEl.createDiv({ cls: `se-message se-msg-${role}` });

    const roleLabels: Record<string, string> = {
      user: 'You',
      assistant: 'Claude',
      'assistant-thinking': 'Claude',
      system: '',
      error: 'Error',
    };

    const label = roleLabels[role];
    if (label) {
      msgEl.createSpan({ cls: 'se-role-label', text: label });
    }

    const contentEl = msgEl.createDiv({ cls: 'se-message-content' });

    if (role === 'assistant') {
      MarkdownRenderer.render(this.app, text, contentEl, '', this.plugin);
    } else {
      contentEl.textContent = text;
    }

    this.outputEl.scrollTop = this.outputEl.scrollHeight;
    return msgEl;
  }

  /** Append a muted thinking-style bubble for streaming events. */
  private appendStreamBubble(text: string): HTMLElement {
    const msgEl = this.outputEl.createDiv({ cls: 'se-message se-msg-assistant-thinking' });
    msgEl.createSpan({ cls: 'se-role-label', text: 'Claude' });
    msgEl.createDiv({ cls: 'se-message-content', text });
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
    return msgEl;
  }

  private setRunningState(running: boolean): void {
    this.isRunning = running;
    this.sendBtn.disabled = running;
    this.sendBtn.setText(running ? '...' : 'Send');
    this.inputEl.disabled = running;
  }

  /**
   * Update just the timestamp spans in session cards without a full re-render.
   * Called on a 30-second interval so "just now" / "2m ago" stay current.
   */
  private refreshTimestamps(): void {
    const spans = this.cardsContentEl.querySelectorAll('[data-timestamp]');
    for (const span of Array.from(spans)) {
      const ts = Number(span.getAttribute('data-timestamp'));
      if (ts) {
        span.textContent = this.formatRelativeTime(ts);
      }
    }
  }

  /**
   * Extract context usage from a Claude response and persist it to the session.
   */
  private async extractAndSaveUsage(sessionId: string, response: ClaudeResponse): Promise<void> {
    if (!response.usage || !response.modelUsage) return;

    // Find the context window from the first (usually only) model entry
    const models = Object.values(response.modelUsage);
    const contextWindow = models.length > 0 ? models[0].contextWindow : 200_000;

    const usage: ContextUsage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadTokens: response.usage.cache_read_input_tokens,
      cacheCreationTokens: response.usage.cache_creation_input_tokens,
      contextWindow,
      totalCostUsd: response.total_cost_usd ?? response.cost_usd ?? 0,
    };

    await this.sessionStore.updateContextUsage(sessionId, usage);

    // Update local reference too
    const session = this.sessionStore.getSession(sessionId);
    if (session) session.contextUsage = usage;
  }

  private formatTokenCount(tokens: number): string {
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
    if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
    return String(tokens);
  }

  private formatRelativeTime(timestamp: number): string {
    const diff = Date.now() - timestamp;
    const mins = Math.floor(diff / 60_000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  /**
   * Start a new chat session scoped to a vault folder.
   */
  async startFolderSession(absolutePath: string, displayPath: string): Promise<void> {
    await this.newSession();
    const session = this.activeSession!;
    await this.sessionStore.updateFolderContext(session.id, absolutePath, displayPath);
    session.folderCwd = absolutePath;
    session.folderDisplayPath = displayPath;

    this.folderLabel.empty();
    this.folderLabel.createSpan({ text: `📁 ${displayPath}` });
    this.folderLabel.removeClass('se-hidden');
    this.renderCardsContent();
    this.inputEl.focus();
  }

  /** Update the input placeholder text based on the current send key binding. */
  private updateInputPlaceholder(): void {
    const hint = this.plugin.settings.sendKeyBinding === 'enter'
      ? 'Enter to send, Shift+Enter for newline'
      : 'Cmd/Ctrl+Enter to send, Enter for newline';
    this.inputEl.setAttribute('placeholder', `Ask Claude something... (${hint})`);
  }

  /** Called from main.ts when settings change so the panel updates live. */
  refreshSettings(): void {
    this.updateInputPlaceholder();
  }

  /**
   * Generate a one-sentence summary for a session by dispatching to Claude.
   * Fire-and-forget safe — failures are logged but don't affect the user.
   */
  private async generateSummary(session: ChatSession): Promise<void> {
    const nonSystem = session.messages.filter(m => m.role !== 'system');
    if (nonSystem.length === 0) return;

    const conversation = nonSystem
      .map(m => `${m.role}: ${m.text}`)
      .join('\n\n');

    const prompt = summarizeSessionPrompt(conversation);
    try {
      const handle = this.taskQueue.submit(prompt, { priority: Priority.Background });
      const response = await handle.promise;
      if (!response.is_error) {
        const summary = response.result.trim();
        await this.sessionStore.updateSummary(session.id, summary);
        session.summary = summary;
        this.renderCardsContent();
      }
    } catch (err) {
      console.warn('[ChatPanel] Auto-summarize failed:', err);
    }
  }

  /**
   * Check whether auto-summarize should fire for this session,
   * and trigger it if so. Called fire-and-forget after sendMessage.
   */
  private maybeTriggerAutoSummarize(session: ChatSession): void {
    if (!this.plugin.settings.autoSummarize) return;

    const nonSystem = session.messages.filter(m => m.role !== 'system');
    const threshold = this.plugin.settings.autoSummarizeThreshold;

    if (nonSystem.length > 0 && nonSystem.length % threshold === 0) {
      // Fire-and-forget — don't block the user
      this.generateSummary(session);
    }
  }
}
