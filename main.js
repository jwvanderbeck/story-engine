var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => StoryEnginePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian3 = require("obsidian");

// src/core/ClaudeCodeBridge.ts
var import_child_process = require("child_process");
var ClaudeCodeBridge = class {
  constructor(claudePath, vaultPath, enabledTools) {
    this.activeProcs = /* @__PURE__ */ new Map();
    this.nextAnonId = 0;
    this.claudePath = claudePath;
    this.vaultPath = vaultPath;
    this.enabledTools = enabledTools != null ? enabledTools : { Read: true, Write: true, Edit: true, Grep: true, Glob: true };
  }
  /** Update the claude binary path (called when settings change). */
  setClaudePath(path) {
    this.claudePath = path;
  }
  /** Update the enabled tools set (called when settings change). */
  setEnabledTools(tools) {
    this.enabledTools = { ...tools };
  }
  /** Whether any request is currently in flight. */
  get isRunning() {
    return this.activeProcs.size > 0;
  }
  /** Number of currently active subprocesses. */
  get activeCount() {
    return this.activeProcs.size;
  }
  /**
   * Dispatch a prompt to Claude Code and return the parsed response.
   *
   * Uses stream-json + verbose to get real-time thinking/text events.
   * Spawns claude with shell:false so Node handles argument quoting — prompt
   * text can safely contain any characters without escaping.
   */
  dispatch(prompt, options = {}) {
    var _a;
    const taskId = (_a = options.taskId) != null ? _a : `anon-${++this.nextAnonId}`;
    return new Promise((resolve, reject) => {
      var _a2, _b;
      const args = [
        "-p",
        prompt,
        "--output-format",
        "stream-json",
        "--verbose",
        "--permission-mode",
        "dontAsk",
        ...Object.entries(this.enabledTools).filter(([, enabled]) => enabled).map(([name]) => `${name}(./**)`).flatMap((t) => ["--allowedTools", t])
      ];
      if (options.sessionId) {
        args.push("--resume", options.sessionId);
      }
      const proc = (0, import_child_process.spawn)(this.claudePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        cwd: (_a2 = options.cwd) != null ? _a2 : this.vaultPath
      });
      this.activeProcs.set(taskId, proc);
      console.log(`[ClaudeCodeBridge] Spawned PID ${proc.pid} (task: ${taskId})`);
      console.log(`[ClaudeCodeBridge] args:`, args);
      console.log(`[ClaudeCodeBridge] cwd:`, (_b = options.cwd) != null ? _b : this.vaultPath);
      let stderr = "";
      let result = null;
      let lineBuffer = "";
      proc.stdout.on("data", (chunk) => {
        var _a3, _b2;
        lineBuffer += chunk.toString("utf8");
        const lines = lineBuffer.split("\n");
        lineBuffer = (_a3 = lines.pop()) != null ? _a3 : "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed)
            continue;
          try {
            const msg = JSON.parse(trimmed);
            this.handleStreamMessage(msg, (_b2 = options.onStream) != null ? _b2 : null);
            if (msg.type === "result") {
              result = msg;
            }
          } catch (e) {
            console.warn("[ClaudeCodeBridge] Unparseable stream line:", trimmed.slice(0, 200));
          }
        }
      });
      proc.stderr.on("data", (chunk) => {
        const text = chunk.toString("utf8");
        stderr += text;
        console.warn(`[ClaudeCodeBridge] stderr (${taskId}):`, text);
      });
      proc.on("close", (code) => {
        var _a3;
        this.activeProcs.delete(taskId);
        console.log(`[ClaudeCodeBridge] Process ${taskId} closed with code ${code}`);
        if (lineBuffer.trim()) {
          try {
            const msg = JSON.parse(lineBuffer.trim());
            this.handleStreamMessage(msg, (_a3 = options.onStream) != null ? _a3 : null);
            if (msg.type === "result") {
              result = msg;
            }
          } catch (e) {
          }
        }
        if (result) {
          resolve(result);
          return;
        }
        if (code !== 0) {
          reject(new Error(
            stderr.trim() || `claude exited with code ${code}. Is the claude binary installed?
Check Settings \u2192 Story Engine \u2192 Claude binary path.`
          ));
          return;
        }
        reject(new Error(
          `Claude stream ended without a result message.
stderr: ${stderr.slice(0, 300)}`
        ));
      });
      proc.on("error", (err) => {
        this.activeProcs.delete(taskId);
        reject(new Error(
          `Could not start claude: ${err.message}
Check Settings \u2192 Story Engine \u2192 Claude binary path.`
        ));
      });
    });
  }
  /**
   * Process a single stream-json message and emit relevant StreamEvents.
   *
   * stream-json emits messages with a top-level `type` field. The ones we
   * care about for live UI:
   *   - assistant messages with content blocks (thinking, text)
   *   - tool_use messages
   *   - result (handled by caller)
   */
  handleStreamMessage(msg, onStream) {
    var _a, _b, _c;
    if (!onStream)
      return;
    if (msg.type === "assistant") {
      const message = msg.message;
      const content = (_a = message == null ? void 0 : message.content) != null ? _a : msg.content;
      if (!Array.isArray(content))
        return;
      for (const block of content) {
        if (block.type === "thinking" && typeof block.thinking === "string") {
          onStream({ type: "thinking", content: block.thinking });
        } else if (block.type === "text" && typeof block.text === "string") {
          onStream({ type: "text", content: block.text });
        } else if (block.type === "tool_use") {
          onStream({
            type: "tool_use",
            tool: String((_b = block.name) != null ? _b : "unknown"),
            input: typeof block.input === "string" ? block.input : JSON.stringify((_c = block.input) != null ? _c : {})
          });
        }
      }
    }
  }
  /**
   * Abort in-flight request(s).
   * If taskId is provided, kills only that process.
   * If omitted, kills all active processes.
   */
  abort(taskId) {
    if (taskId) {
      const proc = this.activeProcs.get(taskId);
      if (proc) {
        proc.kill();
        this.activeProcs.delete(taskId);
      }
    } else {
      for (const [id, proc] of this.activeProcs) {
        proc.kill();
        this.activeProcs.delete(id);
      }
    }
  }
};

// src/core/TaskQueue.ts
var TaskAbortError = class extends Error {
  constructor(taskId) {
    super(`Task ${taskId} was aborted`);
    this.name = "TaskAbortError";
  }
};
var TaskQueue = class {
  constructor(bridge, getMaxConcurrent) {
    this.nextId = 0;
    /** Tasks waiting to be dispatched, kept sorted by priority (lowest value first). */
    this.pending = [];
    /** Tasks currently running in the bridge, keyed by task ID. */
    this.active = /* @__PURE__ */ new Map();
    this.bridge = bridge;
    this.getMaxConcurrent = getMaxConcurrent;
  }
  /** Number of currently running tasks. */
  get activeCount() {
    return this.active.size;
  }
  /** Number of queued but not yet started tasks. */
  get pendingCount() {
    return this.pending.length;
  }
  /**
   * Submit a task to the queue. Returns a TaskHandle so the caller can
   * await the result or abort the task.
   */
  submit(prompt, options = {}) {
    var _a;
    const id = `task-${++this.nextId}`;
    const priority = (_a = options.priority) != null ? _a : 2 /* Normal */;
    const { priority: _, ...dispatchOptions } = options;
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const task = {
      id,
      prompt,
      options: dispatchOptions,
      priority,
      resolve,
      reject,
      aborted: false
    };
    const insertIdx = this.pending.findIndex((t) => t.priority > priority);
    if (insertIdx === -1) {
      this.pending.push(task);
    } else {
      this.pending.splice(insertIdx, 0, task);
    }
    this.drain();
    return {
      id,
      promise,
      abort: () => this.abort(id)
    };
  }
  /** Abort a specific task by ID (pending or active). */
  abort(taskId) {
    const pendingIdx = this.pending.findIndex((t) => t.id === taskId);
    if (pendingIdx !== -1) {
      const task = this.pending.splice(pendingIdx, 1)[0];
      task.aborted = true;
      task.reject(new TaskAbortError(taskId));
      return;
    }
    const entry = this.active.get(taskId);
    if (entry) {
      entry.task.aborted = true;
      this.bridge.abort(taskId);
      this.active.delete(taskId);
      entry.task.reject(new TaskAbortError(taskId));
      this.drain();
    }
  }
  /** Abort all pending and active tasks. Used during plugin unload. */
  abortAll() {
    for (const task of this.pending) {
      task.aborted = true;
      task.reject(new TaskAbortError(task.id));
    }
    this.pending = [];
    for (const [taskId, entry] of this.active) {
      entry.task.aborted = true;
      entry.task.reject(new TaskAbortError(taskId));
    }
    this.active.clear();
    this.bridge.abort();
  }
  // -------------------------------------------------------------------------
  // Scheduler
  // -------------------------------------------------------------------------
  /**
   * Attempt to start pending tasks up to the concurrency limit.
   * Also handles preemption: if a higher-priority task is waiting and all
   * slots are full, abort the lowest-priority active task.
   */
  drain() {
    this.pending = this.pending.filter((t) => !t.aborted);
    const max = this.getMaxConcurrent();
    while (this.active.size < max && this.pending.length > 0) {
      const task = this.pending.shift();
      this.startTask(task);
    }
    if (this.pending.length > 0 && this.active.size >= max) {
      const highestPending = this.pending[0];
      const lowestActive = this.findLowestPriorityActive();
      if (lowestActive && highestPending.priority < lowestActive.priority) {
        console.log(
          `[TaskQueue] Preempting ${lowestActive.task.id} (priority ${lowestActive.priority}) for ${highestPending.id} (priority ${highestPending.priority})`
        );
        this.abort(lowestActive.task.id);
      }
    }
  }
  /** Start a single task by dispatching it to the bridge. */
  startTask(task) {
    if (task.aborted)
      return;
    this.active.set(task.id, { task, priority: task.priority });
    this.bridge.dispatch(task.prompt, { ...task.options, taskId: task.id }).then((response) => {
      if (!task.aborted) {
        task.resolve(response);
      }
    }).catch((err) => {
      if (!task.aborted) {
        task.reject(err);
      }
    }).finally(() => {
      this.active.delete(task.id);
      this.drain();
    });
  }
  /** Find the active task with the highest priority value (= lowest importance). */
  findLowestPriorityActive() {
    let lowest = null;
    for (const entry of this.active.values()) {
      if (!lowest || entry.priority > lowest.priority) {
        lowest = entry;
      }
    }
    return lowest;
  }
};

// src/sidebar/ChatPanel.ts
var import_obsidian = require("obsidian");

// src/sidebar/SessionStore.ts
var SessionStore = class {
  constructor(plugin) {
    this.data = { sessions: [], activeSessionId: null };
    this.plugin = plugin;
  }
  /** Load session data from plugin storage. Call once on plugin load. */
  async load() {
    const raw = await this.plugin.loadData();
    if (raw == null ? void 0 : raw.sessionData) {
      this.data = raw.sessionData;
    }
  }
  /** Persist current session data. */
  async save() {
    var _a;
    const raw = (_a = await this.plugin.loadData()) != null ? _a : {};
    raw.sessionData = this.data;
    await this.plugin.saveData(raw);
  }
  /** Get all sessions, most recent first. */
  getSessions() {
    return [...this.data.sessions].sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }
  /** Get a session by ID. */
  getSession(id) {
    return this.data.sessions.find((s) => s.id === id);
  }
  /** Get the active session ID. */
  getActiveSessionId() {
    return this.data.activeSessionId;
  }
  /** Set the active session ID. */
  async setActiveSessionId(id) {
    this.data.activeSessionId = id;
    await this.save();
  }
  /** Create a new session and return it. */
  async createSession(name) {
    const now = Date.now();
    const session = {
      id: this.generateId(),
      name: name != null ? name : this.generateDefaultName(),
      createdAt: now,
      lastActiveAt: now,
      claudeSessionId: null,
      folderCwd: null,
      folderDisplayPath: null,
      messages: [],
      contextUsage: null,
      summary: null
    };
    this.data.sessions.push(session);
    this.data.activeSessionId = session.id;
    await this.save();
    return session;
  }
  /** Add a message to a session and persist. */
  async addMessage(sessionId, role, text) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.messages.push({ role, text, timestamp: Date.now() });
    session.lastActiveAt = Date.now();
    await this.save();
  }
  /** Update the Claude session ID for resuming. */
  async updateClaudeSessionId(sessionId, claudeSessionId) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.claudeSessionId = claudeSessionId;
    await this.save();
  }
  /** Update folder context for a session. */
  async updateFolderContext(sessionId, absolutePath, displayPath) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.folderCwd = absolutePath;
    session.folderDisplayPath = displayPath;
    await this.save();
  }
  /** Rename a session. */
  async renameSession(sessionId, name) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.name = name;
    await this.save();
  }
  /** Update context usage snapshot for a session. */
  async updateContextUsage(sessionId, usage) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.contextUsage = usage;
    await this.save();
  }
  /** Update the one-sentence summary for a session. */
  async updateSummary(sessionId, summary) {
    const session = this.getSession(sessionId);
    if (!session)
      return;
    session.summary = summary;
    await this.save();
  }
  /** Delete a session. */
  async deleteSession(sessionId) {
    this.data.sessions = this.data.sessions.filter((s) => s.id !== sessionId);
    if (this.data.activeSessionId === sessionId) {
      this.data.activeSessionId = null;
    }
    await this.save();
  }
  generateId() {
    return `se-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
  generateDefaultName() {
    const d = /* @__PURE__ */ new Date();
    const pad = (n) => n.toString().padStart(2, "0");
    return `Chat ${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
};

// src/prompts.ts
var import_fs = require("fs");
var import_path = require("path");
var DEFAULTS = {
  classify: `You are classifying an inline comment written by a fiction author in a writing assistant tool.

The author types // comments while writing prose. Classify the comment into exactly one category:

- flag     \u2014 A note to self. No response needed. Often starts with "flag:", "flag:todo", etc.
- lookup   \u2014 A question where the answer is reference information, not prose. The answer will
             appear as a separate annotated block the author can reference and dismiss.
- verify   \u2014 A request to check and/or correct specific prose above the comment.
- draft    \u2014 A request for generated prose, a transition, scaffolding, or continuation.
- note     \u2014 The author recording a decision they just made ("note I changed X to Y"). Directed
             at the WA, not themselves. Often starts with "note ".
- thread   \u2014 An open-ended thought too complex for any other category. Needs conversation,
             not a result.

Comment: {{comment}}

Prose above the comment:
{{prose}}

Respond with ONLY valid JSON \u2014 no markdown fences, no explanation:
{
  "category": "<flag|lookup|verify|draft|note|thread>",
  "confidence": "<high|medium|low>",
  "reasoning": "<one sentence>"
}`,
  "verify-segment": `You are helping identify which part of a prose passage a writer's comment refers to.

Prose block:
{{prose}}

Writer's comment: {{comment}}

Identify the exact segment of prose the comment refers to. If the comment refers to the entire
block, return the full block. Be precise \u2014 do not include unrelated sentences.

Respond with ONLY valid JSON:
{
  "segment": "<exact text of the relevant segment>",
  "intent": "<what the writer wants checked or fixed>"
}`,
  "verify-check": `You are a continuity and accuracy checker for a fiction author.

Prose segment to verify:
{{segment}}

Writer's intent: {{intent}}

Series Bible and context:
{{context}}

Check the prose segment against the context. If a correction is needed, return the corrected
segment. If nothing needs to change, return the original segment unchanged.

Rules:
- Touch ONLY what the comment flags. Do not improve, expand, or rewrite unrelated parts.
- If you changed something, briefly summarize what changed.
- Preserve the author's voice and style exactly.

Respond with ONLY valid JSON:
{
  "corrected_segment": "<the segment, corrected or unchanged>",
  "changed": <true|false>,
  "changes_summary": "<one sentence describing what changed, or empty string if unchanged>",
  "sources": ["<vault path>", ...]
}`,
  draft: `You are a prose drafting assistant for a fiction author.

The author has requested: {{instruction}}

Prose context (what comes before):
{{prose}}

Write a prose suggestion that fulfills the request. This is a suggestion, not finished prose \u2014
the author will decide whether to accept or revise it.

Rules:
- Match the author's existing voice and style closely.
- Stay within the scope of the request \u2014 do not add unasked-for scenes or events.
- Return only the prose text. No preamble, no commentary, no quotes around the text.`,
  "note-ripple": `A fiction author has recorded a change they made to their story:

Note: {{note}}

Current file: {{file}}

Other vault files to check:
{{file_list}}

Search the listed files for any references to the old detail that may now be inconsistent.
Return file paths where the change may create continuity issues.

Respond with ONLY valid JSON:
{
  "ripple_found": <true|false>,
  "ripple_files": ["<vault-relative path>", ...],
  "reasoning": "<one sentence>"
}`,
  "summarize-session": `Summarize the following chat conversation in a single sentence of 80 characters or less. Be concise.  Brevity is favored over completeness. The summary should capture the main topic and current state of the conversation. Return ONLY the summary sentence, nothing else.

Conversation:
{{conversation}}`,
  "thread-classify": `A fiction author has written an open-ended comment while writing. You are preparing to open a
focused chat session pre-loaded with the right context.

Comment: {{comment}}

Prose above:
{{prose}}

Classify the type of problem so the right vault context can be loaded:
- structural \u2014 scene structure, pacing, sequencing
- character  \u2014 character motivation, voice, arc
- plot       \u2014 plot logic, cause/effect, timeline
- world      \u2014 worldbuilding, setting, lore
- other      \u2014 anything else

Respond with ONLY valid JSON:
{
  "problem_type": "<structural|character|plot|world|other>",
  "context_needed": ["<what kind of vault files to load>"],
  "reasoning": "<one sentence>"
}`
};
var vaultRoot = "";
var cache = /* @__PURE__ */ new Map();
function initPrompts(vaultPath) {
  vaultRoot = vaultPath;
  cache.clear();
}
function loadPrompt(name) {
  const cached = cache.get(name);
  if (cached !== void 0)
    return cached;
  let text = DEFAULTS[name];
  if (vaultRoot) {
    const filePath = (0, import_path.join)(vaultRoot, "story-engine", "prompts", `${name}.md`);
    try {
      if ((0, import_fs.existsSync)(filePath)) {
        text = (0, import_fs.readFileSync)(filePath, "utf8").trim();
        console.log(`[StoryEngine] Loaded prompt override: ${filePath}`);
      }
    } catch (err) {
      console.warn(`[StoryEngine] Could not read prompt override ${filePath}:`, err);
    }
  }
  cache.set(name, text);
  return text;
}
function sub(template, vars) {
  return template.replace(/\{\{([\w-]+)\}\}/g, (_, key) => {
    var _a;
    return (_a = vars[key]) != null ? _a : `{{${key}}}`;
  });
}
var classifyPrompt = (comment, prose) => sub(loadPrompt("classify"), { comment, prose });
var summarizeSessionPrompt = (conversation) => sub(loadPrompt("summarize-session"), { conversation });

// src/sidebar/ChatPanel.ts
var VIEW_TYPE_CHAT = "story-engine-chat";
var TABS = [
  { id: "sessions", icon: "messages-square", tooltip: "Chat Sessions" }
  // Future tabs: context cards, characters, world, etc.
];
var ChatPanel = class extends import_obsidian.ItemView {
  constructor(leaf, plugin, taskQueue) {
    super(leaf);
    // Current active session state
    this.activeSession = null;
    this.isRunning = false;
    /** Running tasks keyed by session ID — lets background tasks complete after session switch. */
    this.runningTasks = /* @__PURE__ */ new Map();
    /**
     * Monotonically increasing counter, bumped on every session switch.
     * sendMessage captures the current value; if it changes mid-flight the
     * UI update is skipped (the user switched away).
     */
    this.viewEpoch = 0;
    this.activeTabId = "sessions";
    /** Interval that refreshes relative timestamps on session cards. */
    this.refreshTimer = null;
    this.plugin = plugin;
    this.taskQueue = taskQueue;
    this.sessionStore = new SessionStore(plugin);
  }
  getViewType() {
    return VIEW_TYPE_CHAT;
  }
  getDisplayText() {
    return "Story Engine";
  }
  getIcon() {
    return "bot";
  }
  // --- Lifecycle ---
  async onOpen() {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass("se-root");
    await this.sessionStore.load();
    this.buildUI(container);
    const activeId = this.sessionStore.getActiveSessionId();
    if (activeId) {
      const session = this.sessionStore.getSession(activeId);
      if (session) {
        this.loadSession(session);
      }
    }
    this.refreshTimer = setInterval(() => this.refreshTimestamps(), 3e4);
  }
  async onClose() {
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
  buildUI(container) {
    const layout = container.createDiv({ cls: "se-layout" });
    const centerCol = layout.createDiv({ cls: "se-center-col" });
    this.buildCenterColumn(centerCol);
    this.tabBarEl = layout.createDiv({ cls: "se-tab-bar" });
    this.buildTabBar();
    const collapsed = !this.plugin.settings.cardsPaneOpen;
    this.cardsPaneEl = layout.createDiv({
      cls: `se-cards-pane${collapsed ? " se-cards-collapsed" : ""}`
    });
    const resizeHandle = this.cardsPaneEl.createDiv({ cls: "se-cards-resize-handle" });
    this.setupResizeHandle(resizeHandle);
    this.cardsContentEl = this.cardsPaneEl.createDiv({ cls: "se-cards-content" });
    this.renderCardsContent();
  }
  buildTabBar() {
    const toggleBtn = this.tabBarEl.createDiv({
      cls: "se-tab-btn se-tab-toggle",
      attr: { "aria-label": "Toggle cards pane", title: "Toggle cards pane" }
    });
    (0, import_obsidian.setIcon)(toggleBtn, this.plugin.settings.cardsPaneOpen ? "panel-right-close" : "panel-right-open");
    toggleBtn.addEventListener("click", () => this.toggleCardsPane());
    for (const tab of TABS) {
      const btn = this.tabBarEl.createDiv({
        cls: `se-tab-btn ${tab.id === this.activeTabId ? "se-tab-active" : ""}`,
        attr: { "aria-label": tab.tooltip, title: tab.tooltip }
      });
      (0, import_obsidian.setIcon)(btn, tab.icon);
      btn.addEventListener("click", () => this.switchTab(tab.id));
    }
  }
  buildCenterColumn(col) {
    const versionBar = col.createDiv({ cls: "se-version-bar" });
    versionBar.createSpan({
      cls: "se-version-label",
      text: `Story Engine v${"0.1.0"} (build ${4})`
    });
    const infoBar = col.createDiv({ cls: "se-info-bar" });
    this.sessionLabel = infoBar.createSpan({
      cls: "se-session-label",
      text: "No active session"
    });
    const newSessionBtn = infoBar.createEl("button", {
      cls: "se-btn-secondary",
      text: "+ New"
    });
    newSessionBtn.addEventListener("click", () => this.newSession());
    this.folderLabel = col.createDiv({ cls: "se-folder-label se-hidden" });
    this.outputEl = col.createDiv({ cls: "se-output" });
    const inputRow = col.createDiv({ cls: "se-input-row" });
    this.inputEl = inputRow.createEl("textarea", { cls: "se-input" });
    this.updateInputPlaceholder();
    this.inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const binding = this.plugin.settings.sendKeyBinding;
        if (binding === "enter" && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          this.sendMessage();
        } else if (binding === "ctrl-enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          this.sendMessage();
        }
      }
    });
    this.sendBtn = inputRow.createEl("button", {
      cls: "se-btn-primary",
      text: "Send"
    });
    this.sendBtn.addEventListener("click", () => this.sendMessage());
  }
  // --- Tab management ---
  switchTab(tabId) {
    this.activeTabId = tabId;
    const buttons = this.tabBarEl.querySelectorAll(".se-tab-btn:not(.se-tab-toggle)");
    buttons.forEach((btn, i) => {
      btn.toggleClass("se-tab-active", TABS[i].id === tabId);
    });
    if (this.cardsPaneEl.hasClass("se-cards-collapsed")) {
      this.cardsPaneEl.removeClass("se-cards-collapsed");
      const toggleBtn = this.tabBarEl.querySelector(".se-tab-toggle");
      if (toggleBtn) {
        toggleBtn.empty();
        (0, import_obsidian.setIcon)(toggleBtn, "panel-right-close");
      }
      this.plugin.settings.cardsPaneOpen = true;
      this.plugin.saveSettings();
    }
    this.renderCardsContent();
  }
  toggleCardsPane() {
    const isCollapsed = this.cardsPaneEl.hasClass("se-cards-collapsed");
    this.cardsPaneEl.toggleClass("se-cards-collapsed", !isCollapsed);
    this.cardsPaneEl.style.removeProperty("width");
    const toggleBtn = this.tabBarEl.querySelector(".se-tab-toggle");
    if (toggleBtn) {
      toggleBtn.empty();
      (0, import_obsidian.setIcon)(toggleBtn, isCollapsed ? "panel-right-close" : "panel-right-open");
    }
    this.plugin.settings.cardsPaneOpen = isCollapsed;
    this.plugin.saveSettings();
  }
  // --- Cards pane resize ---
  setupResizeHandle(handle) {
    let startX = 0;
    let startWidth = 0;
    const onMouseMove = (e) => {
      const delta = startX - e.clientX;
      const newWidth = Math.max(120, Math.min(500, startWidth + delta));
      this.cardsPaneEl.style.width = `${newWidth}px`;
    };
    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.removeClass("se-resizing");
    };
    handle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      startX = e.clientX;
      startWidth = this.cardsPaneEl.offsetWidth;
      document.body.addClass("se-resizing");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  }
  // --- Cards pane rendering ---
  renderCardsContent() {
    this.cardsContentEl.empty();
    switch (this.activeTabId) {
      case "sessions":
        this.renderSessionCards();
        break;
    }
  }
  renderSessionCards() {
    var _a;
    const sessions = this.sessionStore.getSessions();
    if (sessions.length === 0) {
      const empty = this.cardsContentEl.createDiv({ cls: "se-card-empty" });
      empty.createSpan({ text: "No sessions yet" });
      empty.createEl("br");
      empty.createSpan({ cls: "se-text-muted", text: 'Click "+ New" to start' });
      return;
    }
    for (const session of sessions) {
      const isActive = ((_a = this.activeSession) == null ? void 0 : _a.id) === session.id;
      const card = this.cardsContentEl.createDiv({
        cls: `se-session-card ${isActive ? "se-session-card-active" : ""}`
      });
      const header = card.createDiv({ cls: "se-session-card-header" });
      const nameEl = header.createSpan({ cls: "se-session-card-name", text: session.name });
      nameEl.contentEditable = "false";
      const actions = header.createDiv({ cls: "se-session-card-actions" });
      const renameBtn = actions.createEl("button", {
        cls: "se-card-action-btn",
        attr: { "aria-label": "Rename", title: "Rename" }
      });
      (0, import_obsidian.setIcon)(renameBtn, "pencil");
      renameBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.startRenameSession(session, nameEl);
      });
      const deleteBtn = actions.createEl("button", {
        cls: "se-card-action-btn se-card-action-delete",
        attr: { "aria-label": "Delete", title: "Delete" }
      });
      (0, import_obsidian.setIcon)(deleteBtn, "trash-2");
      deleteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.deleteSessionWithConfirm(session);
      });
      const body = card.createDiv({ cls: "se-session-card-body" });
      if (session.summary) {
        body.createDiv({
          cls: "se-session-card-preview",
          text: session.summary,
          attr: { title: session.summary }
        });
      } else {
        const lastMsg = session.messages.filter((m) => m.role !== "system").pop();
        if (lastMsg) {
          const preview = lastMsg.text.length > 80 ? lastMsg.text.slice(0, 80) + "..." : lastMsg.text;
          body.createDiv({
            cls: "se-session-card-preview",
            text: preview,
            attr: { title: lastMsg.text }
          });
        } else {
          body.createDiv({ cls: "se-session-card-preview se-text-muted", text: "Empty session" });
        }
      }
      const meta = body.createDiv({ cls: "se-session-card-meta" });
      const msgCount = session.messages.filter((m) => m.role !== "system").length;
      meta.createSpan({ text: `${msgCount} message${msgCount !== 1 ? "s" : ""}` });
      meta.createSpan({ text: " \xB7 " });
      const timeSpan = meta.createSpan({
        text: this.formatRelativeTime(session.lastActiveAt),
        attr: { "data-timestamp": String(session.lastActiveAt) }
      });
      if (session.folderDisplayPath) {
        meta.createSpan({ text: " \xB7 " });
        const folderSpan = meta.createSpan({ cls: "se-session-card-folder" });
        (0, import_obsidian.setIcon)(folderSpan, "folder");
        folderSpan.appendText(` ${session.folderDisplayPath}`);
      }
      if (session.contextUsage) {
        const cu = session.contextUsage;
        const totalTokens = cu.inputTokens + cu.outputTokens;
        const pct = Math.min(100, totalTokens / cu.contextWindow * 100);
        const barColor = pct > 85 ? "var(--text-error)" : pct > 60 ? "#f59e0b" : "var(--interactive-accent)";
        const barContainer = body.createDiv({ cls: "se-context-bar" });
        const track = barContainer.createDiv({ cls: "se-context-bar-track" });
        const fill = track.createDiv({ cls: "se-context-bar-fill" });
        fill.style.setProperty("--se-bar-width", `${pct}%`);
        fill.style.setProperty("--se-bar-color", barColor);
        const label = barContainer.createDiv({ cls: "se-context-bar-label" });
        label.textContent = `${this.formatTokenCount(totalTokens)} / ${this.formatTokenCount(cu.contextWindow)}`;
        if (cu.totalCostUsd > 0) {
          label.textContent += ` \xB7 $${cu.totalCostUsd.toFixed(3)}`;
        }
      }
      card.addEventListener("click", () => {
        if (!isActive) {
          this.loadSession(session);
          this.renderCardsContent();
        }
      });
      card.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const menu = new import_obsidian.Menu();
        menu.addItem((item) => {
          item.setTitle("Update Summary").setIcon("sparkles").onClick(async () => {
            await this.generateSummary(session);
            new import_obsidian.Notice("Summary updated");
          });
        });
        menu.showAtMouseEvent(e);
      });
    }
  }
  startRenameSession(session, nameEl) {
    nameEl.contentEditable = "true";
    nameEl.focus();
    const range = document.createRange();
    range.selectNodeContents(nameEl);
    const sel = window.getSelection();
    sel == null ? void 0 : sel.removeAllRanges();
    sel == null ? void 0 : sel.addRange(range);
    const finish = async () => {
      var _a, _b;
      nameEl.contentEditable = "false";
      const newName = (_a = nameEl.textContent) == null ? void 0 : _a.trim();
      if (newName && newName !== session.name) {
        await this.sessionStore.renameSession(session.id, newName);
        session.name = newName;
        if (((_b = this.activeSession) == null ? void 0 : _b.id) === session.id) {
          this.sessionLabel.setText(newName);
        }
      } else {
        nameEl.textContent = session.name;
      }
    };
    nameEl.addEventListener("blur", finish, { once: true });
    nameEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        nameEl.blur();
      } else if (e.key === "Escape") {
        nameEl.textContent = session.name;
        nameEl.blur();
      }
    }, { once: true });
  }
  async deleteSessionWithConfirm(session) {
    var _a;
    const msgCount = session.messages.length;
    if (msgCount > 0) {
      const confirmed = confirm(`Delete "${session.name}" (${msgCount} messages)?`);
      if (!confirmed)
        return;
    }
    await this.sessionStore.deleteSession(session.id);
    if (((_a = this.activeSession) == null ? void 0 : _a.id) === session.id) {
      this.activeSession = null;
      this.outputEl.empty();
      this.sessionLabel.setText("No active session");
      this.folderLabel.addClass("se-hidden");
      this.folderLabel.empty();
    }
    this.renderCardsContent();
  }
  // --- Session management ---
  async loadSession(session) {
    this.viewEpoch++;
    this.activeSession = session;
    this.setRunningState(this.runningTasks.has(session.id));
    await this.sessionStore.setActiveSessionId(session.id);
    this.sessionLabel.setText(session.name);
    if (session.folderCwd && session.folderDisplayPath) {
      this.folderLabel.empty();
      this.folderLabel.createSpan({ text: `\u{1F4C1} ${session.folderDisplayPath}` });
      this.folderLabel.removeClass("se-hidden");
    } else {
      this.folderLabel.addClass("se-hidden");
      this.folderLabel.empty();
    }
    this.outputEl.empty();
    for (const msg of session.messages) {
      this.appendMessage(msg.role, msg.text, false);
    }
  }
  async newSession() {
    this.viewEpoch++;
    this.setRunningState(false);
    const session = await this.sessionStore.createSession();
    this.activeSession = session;
    this.sessionLabel.setText(session.name);
    this.folderLabel.addClass("se-hidden");
    this.folderLabel.empty();
    this.outputEl.empty();
    this.appendMessage("system", "\u2500\u2500\u2500 New session \u2500\u2500\u2500", false);
    this.renderCardsContent();
    this.inputEl.focus();
  }
  async sendMessage() {
    var _a, _b, _c, _d;
    const prompt = this.inputEl.value.trim();
    if (!prompt || this.isRunning)
      return;
    if (!this.activeSession) {
      await this.newSession();
    }
    const session = this.activeSession;
    const epoch = this.viewEpoch;
    const isStillViewing = () => this.viewEpoch === epoch;
    this.inputEl.value = "";
    this.setRunningState(true);
    this.appendMessage("user", prompt);
    await this.sessionStore.addMessage(session.id, "user", prompt);
    const streamBubbles = [];
    let thinkingText = "";
    let currentThinkingEl = null;
    const indicatorEl = this.outputEl.createDiv({ cls: "se-message se-msg-thinking-indicator" });
    indicatorEl.createSpan({ cls: "se-role-label", text: "Claude" });
    indicatorEl.createDiv({ cls: "se-message-content", text: "Thinking..." });
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
    const onStream = (event) => {
      if (!isStillViewing())
        return;
      if (event.type === "thinking") {
        thinkingText += event.content;
        if (!currentThinkingEl) {
          currentThinkingEl = this.appendStreamBubble("");
          streamBubbles.push(currentThinkingEl);
        }
        const contentEl = currentThinkingEl.querySelector(".se-message-content");
        const display = thinkingText.length > 500 ? "\u2026" + thinkingText.slice(-500) : thinkingText;
        contentEl.textContent = display;
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      } else if (event.type === "tool_use") {
        currentThinkingEl = null;
        thinkingText = "";
        const toolEl = this.appendStreamBubble(`Using tool: ${event.tool}`);
        streamBubbles.push(toolEl);
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      } else if (event.type === "text") {
        currentThinkingEl = null;
        thinkingText = "";
        const textEl = this.appendStreamBubble(event.content);
        streamBubbles.push(textEl);
        this.outputEl.appendChild(indicatorEl);
        this.outputEl.scrollTop = this.outputEl.scrollHeight;
      }
    };
    try {
      const handle = this.taskQueue.submit(prompt, {
        priority: 1 /* High */,
        sessionId: (_a = session.claudeSessionId) != null ? _a : void 0,
        cwd: (_b = session.folderCwd) != null ? _b : void 0,
        onStream
      });
      this.runningTasks.set(session.id, handle);
      const response = await handle.promise;
      if (response.is_error) {
        await this.sessionStore.addMessage(session.id, "error", response.result);
      } else {
        await this.sessionStore.addMessage(session.id, "assistant", response.result);
        await this.sessionStore.updateClaudeSessionId(session.id, response.session_id);
        session.claudeSessionId = response.session_id;
        await this.extractAndSaveUsage(session.id, response);
        if (response.total_cost_usd !== void 0 || response.cost_usd !== void 0) {
          const cost = (_d = (_c = response.total_cost_usd) != null ? _c : response.cost_usd) != null ? _d : 0;
          console.debug(`[ChatPanel] Cost: $${cost.toFixed(4)}, Duration: ${response.duration_ms}ms`);
        }
      }
      if (isStillViewing()) {
        for (const el of streamBubbles)
          el.remove();
        indicatorEl.remove();
        if (response.is_error) {
          this.appendMessage("error", `Claude error: ${response.result}`);
        } else {
          this.appendMessage("assistant", response.result);
          this.sessionLabel.setText(session.name);
        }
      }
      this.renderCardsContent();
      this.maybeTriggerAutoSummarize(session);
    } catch (err) {
      if (err instanceof TaskAbortError) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      await this.sessionStore.addMessage(session.id, "error", message);
      if (isStillViewing()) {
        for (const el of streamBubbles)
          el.remove();
        indicatorEl.remove();
        this.appendMessage("error", `Failed to run claude: ${message}`);
        new import_obsidian.Notice(`Story Engine error: ${message}`, 5e3);
      }
    } finally {
      this.runningTasks.delete(session.id);
      if (isStillViewing()) {
        this.setRunningState(false);
      }
    }
  }
  // --- UI Helpers ---
  appendMessage(role, text, _persist = true) {
    const msgEl = this.outputEl.createDiv({ cls: `se-message se-msg-${role}` });
    const roleLabels = {
      user: "You",
      assistant: "Claude",
      "assistant-thinking": "Claude",
      system: "",
      error: "Error"
    };
    const label = roleLabels[role];
    if (label) {
      msgEl.createSpan({ cls: "se-role-label", text: label });
    }
    const contentEl = msgEl.createDiv({ cls: "se-message-content" });
    if (role === "assistant") {
      import_obsidian.MarkdownRenderer.render(this.app, text, contentEl, "", this.plugin);
    } else {
      contentEl.textContent = text;
    }
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
    return msgEl;
  }
  /** Append a muted thinking-style bubble for streaming events. */
  appendStreamBubble(text) {
    const msgEl = this.outputEl.createDiv({ cls: "se-message se-msg-assistant-thinking" });
    msgEl.createSpan({ cls: "se-role-label", text: "Claude" });
    msgEl.createDiv({ cls: "se-message-content", text });
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
    return msgEl;
  }
  setRunningState(running) {
    this.isRunning = running;
    this.sendBtn.disabled = running;
    this.sendBtn.setText(running ? "..." : "Send");
    this.inputEl.disabled = running;
  }
  /**
   * Update just the timestamp spans in session cards without a full re-render.
   * Called on a 30-second interval so "just now" / "2m ago" stay current.
   */
  refreshTimestamps() {
    const spans = this.cardsContentEl.querySelectorAll("[data-timestamp]");
    for (const span of Array.from(spans)) {
      const ts = Number(span.getAttribute("data-timestamp"));
      if (ts) {
        span.textContent = this.formatRelativeTime(ts);
      }
    }
  }
  /**
   * Extract context usage from a Claude response and persist it to the session.
   */
  async extractAndSaveUsage(sessionId, response) {
    var _a, _b;
    if (!response.usage || !response.modelUsage)
      return;
    const models = Object.values(response.modelUsage);
    const contextWindow = models.length > 0 ? models[0].contextWindow : 2e5;
    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadTokens: response.usage.cache_read_input_tokens,
      cacheCreationTokens: response.usage.cache_creation_input_tokens,
      contextWindow,
      totalCostUsd: (_b = (_a = response.total_cost_usd) != null ? _a : response.cost_usd) != null ? _b : 0
    };
    await this.sessionStore.updateContextUsage(sessionId, usage);
    const session = this.sessionStore.getSession(sessionId);
    if (session)
      session.contextUsage = usage;
  }
  formatTokenCount(tokens) {
    if (tokens >= 1e6)
      return `${(tokens / 1e6).toFixed(1)}M`;
    if (tokens >= 1e3)
      return `${(tokens / 1e3).toFixed(1)}k`;
    return String(tokens);
  }
  formatRelativeTime(timestamp) {
    const diff = Date.now() - timestamp;
    const mins = Math.floor(diff / 6e4);
    if (mins < 1)
      return "just now";
    if (mins < 60)
      return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24)
      return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7)
      return `${days}d ago`;
    return new Date(timestamp).toLocaleDateString();
  }
  /**
   * Start a new chat session scoped to a vault folder.
   */
  async startFolderSession(absolutePath, displayPath) {
    await this.newSession();
    const session = this.activeSession;
    await this.sessionStore.updateFolderContext(session.id, absolutePath, displayPath);
    session.folderCwd = absolutePath;
    session.folderDisplayPath = displayPath;
    this.folderLabel.empty();
    this.folderLabel.createSpan({ text: `\u{1F4C1} ${displayPath}` });
    this.folderLabel.removeClass("se-hidden");
    this.renderCardsContent();
    this.inputEl.focus();
  }
  /** Update the input placeholder text based on the current send key binding. */
  updateInputPlaceholder() {
    const hint = this.plugin.settings.sendKeyBinding === "enter" ? "Enter to send, Shift+Enter for newline" : "Cmd/Ctrl+Enter to send, Enter for newline";
    this.inputEl.setAttribute("placeholder", `Ask Claude something... (${hint})`);
  }
  /** Called from main.ts when settings change so the panel updates live. */
  refreshSettings() {
    this.updateInputPlaceholder();
  }
  /**
   * Generate a one-sentence summary for a session by dispatching to Claude.
   * Fire-and-forget safe — failures are logged but don't affect the user.
   */
  async generateSummary(session) {
    const nonSystem = session.messages.filter((m) => m.role !== "system");
    if (nonSystem.length === 0)
      return;
    const conversation = nonSystem.map((m) => `${m.role}: ${m.text}`).join("\n\n");
    const prompt = summarizeSessionPrompt(conversation);
    try {
      const handle = this.taskQueue.submit(prompt, { priority: 4 /* Background */ });
      const response = await handle.promise;
      if (!response.is_error) {
        const summary = response.result.trim();
        await this.sessionStore.updateSummary(session.id, summary);
        session.summary = summary;
        this.renderCardsContent();
      }
    } catch (err) {
      console.warn("[ChatPanel] Auto-summarize failed:", err);
    }
  }
  /**
   * Check whether auto-summarize should fire for this session,
   * and trigger it if so. Called fire-and-forget after sendMessage.
   */
  maybeTriggerAutoSummarize(session) {
    if (!this.plugin.settings.autoSummarize)
      return;
    const nonSystem = session.messages.filter((m) => m.role !== "system");
    const threshold = this.plugin.settings.autoSummarizeThreshold;
    if (nonSystem.length > 0 && nonSystem.length % threshold === 0) {
      this.generateSummary(session);
    }
  }
};

// src/editor/DecorationManager.ts
var import_state = require("@codemirror/state");
var import_view = require("@codemirror/view");
var addProcessingEffect = import_state.StateEffect.define();
var removeProcessingEffect = import_state.StateEffect.define();
var processingMark = import_view.Decoration.mark({ class: "wa-processing" });
var processingField = import_state.StateField.define({
  create() {
    return { decorations: import_view.Decoration.none, pending: [] };
  },
  update(state, tr) {
    let decorations = state.decorations.map(tr.changes);
    const pending = state.pending.map((p) => ({
      ...p,
      from: tr.changes.mapPos(p.from),
      to: tr.changes.mapPos(p.to)
    }));
    for (const effect of tr.effects) {
      if (effect.is(addProcessingEffect)) {
        const { id, from, to } = effect.value;
        pending.push({ id, from, to });
        decorations = decorations.update({
          add: [processingMark.range(from, to)],
          sort: true
        });
      }
      if (effect.is(removeProcessingEffect)) {
        const idx = pending.findIndex((p) => p.id === effect.value.id);
        if (idx !== -1) {
          const { from, to } = pending[idx];
          pending.splice(idx, 1);
          decorations = decorations.update({
            filter: (f, t) => !(f === from && t === to)
          });
        }
      }
    }
    return { decorations, pending };
  },
  // Provide the decoration set to the editor view.
  provide: (field) => import_view.EditorView.decorations.from(field, (s) => s.decorations)
});
function getPendingComment(state, id) {
  var _a;
  const fieldState = state.field(processingField, false);
  return (_a = fieldState == null ? void 0 : fieldState.pending.find((p) => p.id === id)) != null ? _a : null;
}

// src/editor/InlineCommentPlugin.ts
var import_view2 = require("@codemirror/view");
var COMMENT_PATTERN = /^\/\/\s*(.+)$/;
var nextId = 0;
function extractProseAbove(doc, commentLineNo) {
  const lines = [];
  for (let n = commentLineNo - 1; n >= 1; n--) {
    const line = doc.line(n);
    if (line.text.trim() === "")
      break;
    lines.unshift(line.text);
  }
  return lines.join("\n");
}
function createInlineCommentPlugin(router) {
  return import_view2.ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
      }
      update(update) {
        if (!update.docChanged)
          return;
        const hits = [];
        for (const tr of update.transactions) {
          if (!tr.docChanged)
            continue;
          tr.changes.iterChanges((_fA, _tA, fromB, _tB, inserted) => {
            if (inserted.length !== 1 || inserted.lines !== 2)
              return;
            if (fromB === 0)
              return;
            const line = update.state.doc.lineAt(fromB - 1);
            const match = line.text.match(COMMENT_PATTERN);
            if (!match)
              return;
            hits.push({
              id: String(++nextId),
              from: line.from,
              to: line.to,
              comment: match[1].trim(),
              proseAbove: extractProseAbove(update.state.doc, line.number)
            });
          });
        }
        if (hits.length === 0)
          return;
        Promise.resolve().then(() => {
          for (const hit of hits) {
            this.view.dispatch({
              effects: addProcessingEffect.of({ id: hit.id, from: hit.from, to: hit.to })
            });
            void router.route(this.view, hit.id, hit.comment, hit.proseAbove);
          }
        });
      }
      destroy() {
      }
    }
  );
}

// src/editor/AnnotationStore.ts
function generateId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
function hashContext(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = (h << 5) + h + text.charCodeAt(i) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function escAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;");
}
function unescAttr(value) {
  return value.replace(/&#13;/g, "\r").replace(/&#10;/g, "\n").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}
function serializeAnnotation(ann) {
  const lines = [`<!-- story-engine:${ann.type}`];
  for (const [key, value] of Object.entries(ann)) {
    if (key === "type")
      continue;
    lines.push(`  ${key}="${escAttr(String(value != null ? value : ""))}"`);
  }
  lines.push("-->");
  return lines.join(" ");
}
function deserializeAnnotation(comment) {
  const typeMatch = comment.match(/<!--\s*story-engine:(\w+)/);
  if (!typeMatch)
    return null;
  const type = typeMatch[1];
  const attrs = { type };
  const attrRe = /\s+(\w+)="([^"]*)"/g;
  let m;
  while ((m = attrRe.exec(comment)) !== null) {
    const key = m[1];
    const value = unescAttr(m[2]);
    attrs[key] = key === "line" ? parseInt(value, 10) || 0 : value;
  }
  return attrs;
}
var ANNOTATION_RE = /<!--\s*story-engine:\w+[\s\S]*?-->/g;
function scanAnnotations(doc) {
  const text = doc.toString();
  const results = [];
  ANNOTATION_RE.lastIndex = 0;
  let m;
  while ((m = ANNOTATION_RE.exec(text)) !== null) {
    const ann = deserializeAnnotation(m[0]);
    if (ann)
      results.push({ annotation: ann, pos: m.index });
  }
  return results;
}

// src/editor/ClassificationRouter.ts
function parseFlag(comment) {
  let m = comment.match(/^flag:(\w+)\s+(.*)/i);
  if (m)
    return { category: m[1].toLowerCase(), text: m[2].trim() };
  m = comment.match(/^flag:\s+(.+)/i);
  if (m)
    return { category: "none", text: m[1].trim() };
  m = comment.match(/^flag\s+(.+)/i);
  if (m)
    return { category: "none", text: m[1].trim() };
  return null;
}
function parseClassification(raw) {
  try {
    const json = raw.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
    const obj = JSON.parse(json);
    if (!obj.category)
      return null;
    return obj;
  } catch (e) {
    return null;
  }
}
var ClassificationRouter = class {
  constructor(taskQueue, app, vaultPath) {
    this.taskQueue = taskQueue;
    this.app = app;
    initPrompts(vaultPath);
  }
  /**
   * Main entry point. Called from InlineCommentPlugin once a // comment line
   * is complete. The processing decoration is already applied; this method
   * resolves it via the appropriate pipeline.
   *
   * @param view       The editor view.
   * @param id         Pending comment ID (registered in processingField).
   * @param comment    Comment text (everything after //, trimmed).
   * @param proseAbove Text block above the comment to the nearest empty line.
   */
  async route(view, id, comment, proseAbove) {
    const flag = parseFlag(comment);
    if (flag) {
      await this.handleFlag(view, id, proseAbove, flag.category, flag.text);
      return;
    }
    if (/^note\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, "note", comment.slice(5).trim(), "high", "Explicit note hint.");
      return;
    }
    if (/^draft\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, "draft", comment.slice(6).trim(), "high", "Explicit draft hint.");
      return;
    }
    if (/^lookup\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, "lookup", comment.slice(7).trim(), "high", "Explicit lookup hint.");
      return;
    }
    if (/^verify\s+/i.test(comment)) {
      this.resolveWithClassify(view, id, proseAbove, "verify", comment.slice(7).trim(), "high", "Explicit verify hint.");
      return;
    }
    await this.classifyAndRoute(view, id, comment, proseAbove);
  }
  // ---------------------------------------------------------------------------
  // Flag pipeline
  // ---------------------------------------------------------------------------
  async handleFlag(view, id, proseAbove, category, text) {
    var _a, _b;
    const mark = getPendingComment(view.state, id);
    if (!mark)
      return;
    const filePath = (_b = (_a = this.app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : "";
    const doc = view.state.doc;
    const commentLine = doc.lineAt(mark.from);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const ann = {
      id: generateId(),
      type: "flag",
      created: now,
      modified: now,
      file: filePath,
      line: commentLine.number,
      status: "open",
      context_hash: hashContext(proseAbove),
      category,
      text
    };
    const htmlComment = serializeAnnotation(ann);
    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: htmlComment },
      effects: [removeProcessingEffect.of({ id })]
    });
  }
  // ---------------------------------------------------------------------------
  // Claude classification → route
  // ---------------------------------------------------------------------------
  async classifyAndRoute(view, id, comment, proseAbove) {
    try {
      const prompt = classifyPrompt(comment, proseAbove);
      const handle = this.taskQueue.submit(prompt, { priority: 2 /* Normal */ });
      const response = await handle.promise;
      if (response.is_error) {
        this.resolveWithText(view, id, `[Classification error: ${response.result}]`);
        return;
      }
      const result = parseClassification(response.result);
      if (!result) {
        console.warn("[ClassificationRouter] Could not parse classification:", response.result);
        this.resolveWithText(view, id, `[Could not classify comment \u2014 check console]`);
        return;
      }
      switch (result.category) {
        case "flag":
          await this.handleFlag(view, id, proseAbove, "none", comment);
          break;
        case "draft":
        case "lookup":
        case "verify":
        case "note":
        case "thread":
          this.resolveWithClassify(
            view,
            id,
            proseAbove,
            result.category,
            comment,
            result.confidence,
            result.reasoning
          );
          break;
        default:
          this.resolveWithClassify(view, id, proseAbove, "lookup", comment, "low", `Unknown category: ${result.category}`);
      }
    } catch (err) {
      this.resolveWithText(view, id, `[Error: ${err.message}]`);
    }
  }
  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  /**
   * Resolve a pending comment as a ClassifyAnnotation block.
   * Used for all non-flag pipelines until their execution is implemented,
   * and for explicit hints (note, draft, etc.) where the category is known
   * without a Claude call.
   */
  resolveWithClassify(view, id, proseAbove, category, comment, confidence, reasoning) {
    var _a, _b;
    const mark = getPendingComment(view.state, id);
    if (!mark)
      return;
    const filePath = (_b = (_a = this.app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : "";
    const doc = view.state.doc;
    const commentLine = doc.lineAt(mark.from);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const ann = {
      id: generateId(),
      type: "classify",
      created: now,
      modified: now,
      file: filePath,
      line: commentLine.number,
      status: "open",
      context_hash: hashContext(proseAbove),
      category,
      comment,
      confidence,
      reasoning
    };
    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: serializeAnnotation(ann) },
      effects: removeProcessingEffect.of({ id })
    });
  }
  /** Error/fallback: resolve with raw text (not an annotation). */
  resolveWithText(view, id, text) {
    const mark = getPendingComment(view.state, id);
    if (!mark)
      return;
    view.dispatch({
      changes: { from: mark.from, to: mark.to, insert: text },
      effects: removeProcessingEffect.of({ id })
    });
  }
};

// src/editor/AnnotationHidePlugin.ts
var import_state2 = require("@codemirror/state");
var import_view3 = require("@codemirror/view");
var import_obsidian2 = require("obsidian");
var toggleAnnotationVisibility = import_state2.StateEffect.define();
var settingsChangedEffect = import_state2.StateEffect.define();
var AnnotationBlockWidget = class _AnnotationBlockWidget extends import_view3.WidgetType {
  constructor(data) {
    super();
    this.data = data;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = `se-annotation-block se-annotation-${this.data.category}`;
    el.style.setProperty("--se-ann-bg", this.data.color);
    el.style.setProperty("--se-ann-fg", this.data.fgColor);
    if (this.data.tooltip)
      el.title = this.data.tooltip;
    if (this.data.icon) {
      const iconEl = document.createElement("span");
      iconEl.className = "se-annotation-icon";
      (0, import_obsidian2.setIcon)(iconEl, this.data.icon);
      el.appendChild(iconEl);
    }
    const textEl = document.createElement("span");
    textEl.className = "se-annotation-label";
    textEl.textContent = this.data.text || this.data.category;
    el.appendChild(textEl);
    return el;
  }
  eq(other) {
    if (!(other instanceof _AnnotationBlockWidget))
      return false;
    return other.data.category === this.data.category && other.data.text === this.data.text && other.data.color === this.data.color && other.data.fgColor === this.data.fgColor && other.data.icon === this.data.icon && other.data.tooltip === this.data.tooltip;
  }
  get estimatedHeight() {
    return 28;
  }
};
var PIPELINE_DEFAULTS = {
  draft: { color: "#7c3aed", fgColor: "#ffffff", icon: "pencil" },
  lookup: { color: "#2563eb", fgColor: "#ffffff", icon: "search" },
  verify: { color: "#d97706", fgColor: "#ffffff", icon: "shield-check" },
  note: { color: "#059669", fgColor: "#ffffff", icon: "message-square" },
  thread: { color: "#0891b2", fgColor: "#ffffff", icon: "git-branch" }
};
function resolveCategory(category, getCategories) {
  const key = category.toLowerCase();
  const match = getCategories().find((c) => c.key === key);
  if (match)
    return { color: match.color, fgColor: match.fgColor, icon: match.icon };
  const pipeline = PIPELINE_DEFAULTS[key];
  if (pipeline)
    return pipeline;
  return { color: "#6b7280", fgColor: "#ffffff", icon: void 0 };
}
function buildDecorations(doc, getCategories) {
  const found = scanAnnotations(doc);
  const ranges = [];
  for (const { annotation, pos } of found) {
    const line = doc.lineAt(pos);
    let widget;
    if (annotation.type === "flag") {
      const flag = annotation;
      const { color, fgColor, icon } = resolveCategory(flag.category, getCategories);
      widget = new AnnotationBlockWidget({ category: flag.category, text: flag.text, color, fgColor, icon });
    } else if (annotation.type === "classify") {
      const cl = annotation;
      const { color, fgColor, icon } = resolveCategory(cl.category, getCategories);
      widget = new AnnotationBlockWidget({
        category: cl.category,
        text: cl.comment,
        color,
        fgColor,
        icon,
        tooltip: `${cl.confidence} confidence \u2014 ${cl.reasoning}`
      });
    } else {
      continue;
    }
    ranges.push(
      import_view3.Decoration.replace({ widget, block: true }).range(line.from, line.to)
    );
  }
  return import_state2.RangeSet.of(
    ranges,
    /* sort */
    true
  );
}
function createAnnotationHidePlugin(getCategories) {
  function shouldApply(state) {
    var _a;
    const isLivePreview = (_a = state.field(import_obsidian2.editorLivePreviewField, false)) != null ? _a : true;
    return isLivePreview;
  }
  const hideField = import_state2.StateField.define({
    create(state) {
      const manualVisible = false;
      return {
        manualVisible,
        decorations: shouldApply(state) && !manualVisible ? buildDecorations(state.doc, getCategories) : import_view3.Decoration.none
      };
    },
    update(value, tr) {
      let { manualVisible } = value;
      let settingsChanged = false;
      for (const effect of tr.effects) {
        if (effect.is(toggleAnnotationVisibility))
          manualVisible = !manualVisible;
        if (effect.is(settingsChangedEffect))
          settingsChanged = true;
      }
      const modeChanged = tr.startState.field(import_obsidian2.editorLivePreviewField, false) !== tr.state.field(import_obsidian2.editorLivePreviewField, false);
      if (tr.docChanged || modeChanged || settingsChanged || manualVisible !== value.manualVisible) {
        return {
          manualVisible,
          decorations: shouldApply(tr.state) && !manualVisible ? buildDecorations(tr.state.doc, getCategories) : import_view3.Decoration.none
        };
      }
      return {
        manualVisible,
        decorations: value.decorations.map(tr.changes)
      };
    },
    provide: (field) => import_view3.EditorView.decorations.from(field, (s) => s.decorations)
  });
  const editGuard = import_state2.EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged)
      return tr;
    const hideState = tr.startState.field(hideField, false);
    if (!hideState)
      return tr;
    if (!shouldApply(tr.startState) || hideState.manualVisible)
      return tr;
    const newSpecs = [];
    let modified = false;
    const doc = tr.startState.doc;
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      if (fromA === 0 && toA === doc.length) {
        newSpecs.push({ from: fromA, to: toA, insert: inserted.toString() });
        return;
      }
      const raw = [];
      hideState.decorations.between(fromA, toA, (rFrom, rTo) => {
        if (rTo < fromA || rFrom > toA)
          return;
        if (fromA === toA && (rTo === fromA || rFrom === toA))
          return;
        const startLine = doc.lineAt(rFrom);
        const endLine = doc.lineAt(rTo > rFrom ? rTo - 1 : rFrom);
        const bFrom = startLine.from > 0 ? startLine.from - 1 : startLine.from;
        const bTo = Math.min(endLine.to + 1, doc.length);
        raw.push([Math.max(bFrom, fromA), Math.min(bTo, toA)]);
      });
      const blocked = [];
      for (const range of raw) {
        if (blocked.length > 0 && range[0] <= blocked[blocked.length - 1][1]) {
          blocked[blocked.length - 1][1] = Math.max(blocked[blocked.length - 1][1], range[1]);
        } else {
          blocked.push(range);
        }
      }
      if (blocked.length === 0) {
        newSpecs.push({ from: fromA, to: toA, insert: inserted.toString() });
        return;
      }
      modified = true;
      const insert = inserted.toString();
      let cursor = fromA;
      let insertPlaced = false;
      for (const [bFrom, bTo] of blocked) {
        if (cursor < bFrom) {
          newSpecs.push({ from: cursor, to: bFrom, insert: insertPlaced ? "" : insert });
          insertPlaced = true;
        }
        cursor = bTo;
      }
      if (cursor < toA) {
        newSpecs.push({ from: cursor, to: toA, insert: insertPlaced ? "" : insert });
      }
    });
    if (!modified)
      return tr;
    return tr.startState.update({
      changes: newSpecs,
      effects: tr.effects,
      scrollIntoView: tr.scrollIntoView,
      filter: false
    });
  });
  return [hideField, editGuard];
}

// src/main.ts
var DEFAULT_FLAG_CATEGORIES = [
  { key: "todo", color: "#f59e0b", fgColor: "#1a1a1a" },
  { key: "continuity", color: "#ef4444", fgColor: "#ffffff" },
  { key: "pacing", color: "#8b5cf6", fgColor: "#ffffff" },
  { key: "research", color: "#3b82f6", fgColor: "#ffffff" },
  { key: "none", color: "#6b7280", fgColor: "#ffffff" }
];
var DEFAULT_SETTINGS = {
  claudePath: "claude",
  flagCategories: DEFAULT_FLAG_CATEGORIES,
  enabledTools: { Read: true, Write: true, Edit: true, Grep: true, Glob: true },
  sendKeyBinding: "enter",
  autoSummarize: false,
  autoSummarizeThreshold: 10,
  maxConcurrentInstances: 2,
  cardsPaneOpen: true
};
var StoryEnginePlugin = class extends import_obsidian3.Plugin {
  async onload() {
    console.log(`Story Engine v${"0.1.0"} (build ${4})`);
    await this.loadSettings();
    const vaultPath = this.app.vault.adapter.getBasePath();
    this.bridge = new ClaudeCodeBridge(this.settings.claudePath, vaultPath, this.settings.enabledTools);
    this.taskQueue = new TaskQueue(this.bridge, () => this.settings.maxConcurrentInstances);
    this.registerView(
      VIEW_TYPE_CHAT,
      (leaf) => new ChatPanel(leaf, this, this.taskQueue)
    );
    this.addRibbonIcon("bot", "Open Story Engine", () => {
      this.activateView();
    });
    this.addCommand({
      id: "open-story-engine",
      name: "Open Chat",
      callback: () => this.activateView()
    });
    this.addCommand({
      id: "toggle-annotation-visibility",
      name: "Toggle annotation visibility",
      callback: () => {
        var _a;
        const mdView = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
        const cm = (_a = mdView == null ? void 0 : mdView.editor) == null ? void 0 : _a.cm;
        if (cm) {
          cm.dispatch({ effects: toggleAnnotationVisibility.of() });
        }
      }
    });
    const router = new ClassificationRouter(this.taskQueue, this.app, vaultPath);
    this.registerEditorExtension([
      processingField,
      createAnnotationHidePlugin(() => this.settings.flagCategories),
      createInlineCommentPlugin(router)
    ]);
    this.addSettingTab(new StoryEngineSettingTab(this.app, this));
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof import_obsidian3.TFolder))
          return;
        menu.addItem((item) => {
          item.setTitle("Chat with Folder").setIcon("messages-square").onClick(async () => {
            const panel = await this.activateView();
            if (panel) {
              const basePath = this.app.vault.adapter.getBasePath();
              const absolutePath = `${basePath}/${file.path}`;
              await panel.startFolderSession(absolutePath, file.path);
            }
          });
        });
      })
    );
    this.app.workspace.onLayoutReady(() => this.activateView());
  }
  async onunload() {
    this.taskQueue.abortAll();
  }
  /** Open (or reveal) the Story Engine chat panel in the right sidebar. */
  async activateView() {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_CHAT);
    if (existing.length > 0) {
      workspace.revealLeaf(existing[0]);
      return existing[0].view;
    }
    const leaf = workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: VIEW_TYPE_CHAT, active: true });
      workspace.revealLeaf(leaf);
      return leaf.view;
    }
    return null;
  }
  async loadSettings() {
    var _a;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    if (!((_a = this.settings.flagCategories) == null ? void 0 : _a.length)) {
      this.settings.flagCategories = DEFAULT_FLAG_CATEGORIES;
    }
    for (const cat of this.settings.flagCategories) {
      if (!cat.fgColor)
        cat.fgColor = "#ffffff";
    }
    if (!this.settings.enabledTools) {
      this.settings.enabledTools = DEFAULT_SETTINGS.enabledTools;
    }
    if (!this.settings.sendKeyBinding) {
      this.settings.sendKeyBinding = DEFAULT_SETTINGS.sendKeyBinding;
    }
    if (this.settings.autoSummarize === void 0) {
      this.settings.autoSummarize = DEFAULT_SETTINGS.autoSummarize;
    }
    if (this.settings.autoSummarizeThreshold === void 0) {
      this.settings.autoSummarizeThreshold = DEFAULT_SETTINGS.autoSummarizeThreshold;
    }
    if (this.settings.maxConcurrentInstances === void 0) {
      this.settings.maxConcurrentInstances = DEFAULT_SETTINGS.maxConcurrentInstances;
    }
    if (this.settings.cardsPaneOpen === void 0) {
      this.settings.cardsPaneOpen = DEFAULT_SETTINGS.cardsPaneOpen;
    }
  }
  async saveSettings() {
    var _a, _b;
    await this.saveData(this.settings);
    (_a = this.bridge) == null ? void 0 : _a.setClaudePath(this.settings.claudePath);
    (_b = this.bridge) == null ? void 0 : _b.setEnabledTools(this.settings.enabledTools);
    this.app.workspace.iterateAllLeaves((leaf) => {
      var _a2, _b2;
      const cm = (_b2 = (_a2 = leaf.view) == null ? void 0 : _a2.editor) == null ? void 0 : _b2.cm;
      if (cm)
        cm.dispatch({ effects: settingsChangedEffect.of() });
    });
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHAT)) {
      leaf.view.refreshSettings();
    }
  }
};
var StoryEngineSettingTab = class extends import_obsidian3.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new import_obsidian3.Setting(containerEl).setName("Claude binary path").setDesc(
      `Path to the claude CLI executable. Use "claude" if it's on your system PATH, or provide the full path (e.g. C:\\Users\\You\\.local\\bin\\claude.exe) if Obsidian cannot find it.`
    ).addText(
      (text) => text.setPlaceholder("claude").setValue(this.plugin.settings.claudePath).onChange(async (value) => {
        this.plugin.settings.claudePath = value.trim() || "claude";
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Max concurrent Claude instances").setDesc(
      "Maximum number of Claude CLI processes that can run simultaneously. Higher values allow parallel tasks (e.g., chat + classification) but use more system resources."
    ).addText((text) => {
      text.setPlaceholder("2").setValue(String(this.plugin.settings.maxConcurrentInstances)).onChange(async (value) => {
        const n = parseInt(value, 10);
        if (n >= 1 && n <= 5) {
          this.plugin.settings.maxConcurrentInstances = n;
          await this.plugin.saveSettings();
        }
      });
      text.inputEl.type = "number";
      text.inputEl.min = "1";
      text.inputEl.max = "5";
      text.inputEl.addClass("se-input-narrow");
    });
    new import_obsidian3.Setting(containerEl).setName("Allowed tools").setHeading();
    containerEl.createEl("p", {
      text: "Control which file-operation tools Claude can use during chat sessions.",
      cls: "setting-item-description"
    });
    const toolNames = ["Read", "Write", "Edit", "Grep", "Glob"];
    const toolDescs = {
      Read: "Read file contents",
      Write: "Create or overwrite files",
      Edit: "Make targeted edits to files",
      Grep: "Search file contents with regex",
      Glob: "Find files by name pattern"
    };
    for (const tool of toolNames) {
      new import_obsidian3.Setting(containerEl).setName(tool).setDesc(toolDescs[tool]).addToggle(
        (toggle) => toggle.setValue(this.plugin.settings.enabledTools[tool]).onChange(async (value) => {
          this.plugin.settings.enabledTools[tool] = value;
          await this.plugin.saveSettings();
        })
      );
    }
    new import_obsidian3.Setting(containerEl).setName("Chat input").setHeading();
    new import_obsidian3.Setting(containerEl).setName("Send message shortcut").setDesc(
      "Choose how to send messages in the chat panel. If using Cmd/Ctrl+Enter and it doesn't work, check Settings \u2192 Hotkeys for conflicting bindings."
    ).addDropdown(
      (dd) => dd.addOption("enter", "Enter to send, Shift+Enter for newline").addOption("ctrl-enter", "Cmd/Ctrl+Enter to send, Enter for newline").setValue(this.plugin.settings.sendKeyBinding).onChange(async (value) => {
        this.plugin.settings.sendKeyBinding = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Auto-summarize").setHeading();
    const thresholdSetting = new import_obsidian3.Setting(containerEl).setName("Message count threshold").setDesc("Generate a new summary every N messages.").addText((text) => {
      text.setPlaceholder("10").setValue(String(this.plugin.settings.autoSummarizeThreshold)).onChange(async (value) => {
        const n = parseInt(value, 10);
        if (n > 0) {
          this.plugin.settings.autoSummarizeThreshold = n;
          await this.plugin.saveSettings();
        }
      });
      text.inputEl.type = "number";
      text.inputEl.min = "1";
      text.inputEl.addClass("se-input-narrow");
    });
    const updateThresholdVisibility = (enabled) => {
      thresholdSetting.settingEl.toggleClass("se-hidden", !enabled);
    };
    updateThresholdVisibility(this.plugin.settings.autoSummarize);
    new import_obsidian3.Setting(containerEl).setName("Auto-summarize conversations").setDesc("Automatically generate a one-sentence summary for session cards after a set number of messages.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.autoSummarize).onChange(async (value) => {
        this.plugin.settings.autoSummarize = value;
        updateThresholdVisibility(value);
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Flag categories").setHeading();
    containerEl.createEl("p", {
      text: 'Define category keywords and their gutter colors. Use these keywords in comments: // flag:todo, // flag:continuity, etc. "none" is the default when no keyword is given.',
      cls: "setting-item-description"
    });
    this.renderCategoryList(containerEl);
    new import_obsidian3.Setting(containerEl).addButton(
      (btn) => btn.setButtonText("Add Category").setCta().onClick(async () => {
        this.plugin.settings.flagCategories.push({
          key: "custom",
          color: "#6b7280",
          fgColor: "#ffffff"
        });
        await this.plugin.saveSettings();
        this.display();
      })
    );
  }
  renderCategoryList(containerEl) {
    const categories = this.plugin.settings.flagCategories;
    const datalistId = "se-icon-list";
    if (!containerEl.ownerDocument.getElementById(datalistId)) {
      const dl = containerEl.ownerDocument.createElement("datalist");
      dl.id = datalistId;
      for (const id of (0, import_obsidian3.getIconIds)()) {
        const opt = dl.appendChild(containerEl.ownerDocument.createElement("option"));
        opt.value = id;
      }
      containerEl.appendChild(dl);
    }
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const setting = new import_obsidian3.Setting(containerEl);
      setting.addText((text) => {
        text.setPlaceholder("keyword").setValue(cat.key).onChange(async (value) => {
          categories[i].key = value.trim().toLowerCase() || "custom";
          await this.plugin.saveSettings();
        });
        text.inputEl.addClass("se-input-keyword");
      });
      setting.addText((bgText) => {
        bgText.setPlaceholder("BG #rrggbb").setValue(cat.color).onChange(async (value) => {
          if (/^#[0-9a-fA-F]{6}$/.test(value)) {
            categories[i].color = value;
            bgPicker.value = value;
            updatePreview();
            await this.plugin.saveSettings();
          }
        });
        bgText.inputEl.addClass("se-input-color-hex");
        bgText.inputEl.setAttribute("maxlength", "7");
        const bgPicker = setting.controlEl.createEl("input", { type: "color" });
        bgPicker.value = cat.color;
        bgPicker.title = "Background color";
        bgPicker.addClass("se-color-picker-swatch");
        bgPicker.addEventListener("input", async () => {
          categories[i].color = bgPicker.value;
          bgText.setValue(bgPicker.value);
          updatePreview();
          await this.plugin.saveSettings();
        });
      });
      setting.addText((fgText) => {
        var _a, _b;
        fgText.setPlaceholder("FG #rrggbb").setValue((_a = cat.fgColor) != null ? _a : "#ffffff").onChange(async (value) => {
          if (/^#[0-9a-fA-F]{6}$/.test(value)) {
            categories[i].fgColor = value;
            fgPicker.value = value;
            updatePreview();
            await this.plugin.saveSettings();
          }
        });
        fgText.inputEl.addClass("se-input-color-hex");
        fgText.inputEl.setAttribute("maxlength", "7");
        const fgPicker = setting.controlEl.createEl("input", { type: "color" });
        fgPicker.value = (_b = cat.fgColor) != null ? _b : "#ffffff";
        fgPicker.title = "Text / icon color";
        fgPicker.addClass("se-color-picker-swatch");
        fgPicker.addEventListener("input", async () => {
          categories[i].fgColor = fgPicker.value;
          fgText.setValue(fgPicker.value);
          updatePreview();
          await this.plugin.saveSettings();
        });
      });
      setting.addText((text) => {
        var _a;
        text.setPlaceholder("icon name").setValue((_a = cat.icon) != null ? _a : "").onChange(async (value) => {
          categories[i].icon = value.trim() || void 0;
          await this.plugin.saveSettings();
        });
        text.inputEl.addClass("se-input-keyword");
        text.inputEl.setAttribute("list", "se-icon-list");
      });
      setting.addExtraButton(
        (btn) => btn.setIcon("trash").setTooltip("Remove category").onClick(async () => {
          categories.splice(i, 1);
          await this.plugin.saveSettings();
          this.display();
        })
      );
      const preview = setting.controlEl.createEl("div", { cls: "se-category-preview" });
      const updatePreview = () => {
        var _a;
        preview.style.setProperty("--se-preview-bg", categories[i].color);
        preview.style.setProperty("--se-preview-border", (_a = categories[i].fgColor) != null ? _a : "#ffffff");
      };
      updatePreview();
      setting.setName("");
      setting.setDesc("");
    }
  }
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsic3JjL21haW4udHMiLCAic3JjL2NvcmUvQ2xhdWRlQ29kZUJyaWRnZS50cyIsICJzcmMvY29yZS9UYXNrUXVldWUudHMiLCAic3JjL3NpZGViYXIvQ2hhdFBhbmVsLnRzIiwgInNyYy9zaWRlYmFyL1Nlc3Npb25TdG9yZS50cyIsICJzcmMvcHJvbXB0cy50cyIsICJzcmMvZWRpdG9yL0RlY29yYXRpb25NYW5hZ2VyLnRzIiwgInNyYy9lZGl0b3IvSW5saW5lQ29tbWVudFBsdWdpbi50cyIsICJzcmMvZWRpdG9yL0Fubm90YXRpb25TdG9yZS50cyIsICJzcmMvZWRpdG9yL0NsYXNzaWZpY2F0aW9uUm91dGVyLnRzIiwgInNyYy9lZGl0b3IvQW5ub3RhdGlvbkhpZGVQbHVnaW4udHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbIi8qKlxuICogbWFpbi50cyBcdTIwMTQgUGx1Z2luIGVudHJ5IHBvaW50XG4gKlxuICogT2JzaWRpYW4gY2FsbHMgb25sb2FkKCkgd2hlbiB0aGUgcGx1Z2luIGlzIGVuYWJsZWQuXG4gKiBJbnN0YW50aWF0ZXMgQ2xhdWRlQ29kZUJyaWRnZSAodGhlIHNvbGUgc3VicHJvY2VzcyBvd25lciksIHJlZ2lzdGVycyB0aGVcbiAqIENoYXRQYW5lbCB2aWV3LCBhbmQgd2lyZXMgdXAgdGhlIHJpYmJvbiBpY29uLCBjb21tYW5kIHBhbGV0dGUsIGFuZCBzZXR0aW5ncy5cbiAqL1xuXG5pbXBvcnQgeyBQbHVnaW4sIFBsdWdpblNldHRpbmdUYWIsIEFwcCwgU2V0dGluZywgV29ya3NwYWNlTGVhZiwgTWFya2Rvd25WaWV3LCBURm9sZGVyLCBNZW51LCBnZXRJY29uSWRzIH0gZnJvbSAnb2JzaWRpYW4nO1xuaW1wb3J0IHsgQ2xhdWRlQ29kZUJyaWRnZSwgdHlwZSBFbmFibGVkVG9vbHMgfSBmcm9tICcuL2NvcmUvQ2xhdWRlQ29kZUJyaWRnZSc7XG5pbXBvcnQgeyBUYXNrUXVldWUgfSBmcm9tICcuL2NvcmUvVGFza1F1ZXVlJztcbmltcG9ydCB7IENoYXRQYW5lbCwgVklFV19UWVBFX0NIQVQgfSBmcm9tICcuL3NpZGViYXIvQ2hhdFBhbmVsJztcbmltcG9ydCB7IHByb2Nlc3NpbmdGaWVsZCB9IGZyb20gJy4vZWRpdG9yL0RlY29yYXRpb25NYW5hZ2VyJztcbmltcG9ydCB7IGNyZWF0ZUlubGluZUNvbW1lbnRQbHVnaW4gfSBmcm9tICcuL2VkaXRvci9JbmxpbmVDb21tZW50UGx1Z2luJztcbmltcG9ydCB7IENsYXNzaWZpY2F0aW9uUm91dGVyLCB0eXBlIEZsYWdDYXRlZ29yeUNvbmZpZyB9IGZyb20gJy4vZWRpdG9yL0NsYXNzaWZpY2F0aW9uUm91dGVyJztcbmltcG9ydCB7IGNyZWF0ZUFubm90YXRpb25IaWRlUGx1Z2luLCB0b2dnbGVBbm5vdGF0aW9uVmlzaWJpbGl0eSwgc2V0dGluZ3NDaGFuZ2VkRWZmZWN0IH0gZnJvbSAnLi9lZGl0b3IvQW5ub3RhdGlvbkhpZGVQbHVnaW4nO1xuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIFNldHRpbmdzXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuZXhwb3J0IGludGVyZmFjZSBTdG9yeUVuZ2luZVNldHRpbmdzIHtcbiAgLyoqIFBhdGggdG8gdGhlIGNsYXVkZSBleGVjdXRhYmxlLiBEZWZhdWx0cyB0byAnY2xhdWRlJyAocmVsaWVzIG9uIFBBVEgpLiAqL1xuICBjbGF1ZGVQYXRoOiAgICAgIHN0cmluZztcbiAgLyoqIEZsYWcgY2F0ZWdvcnkgZGVmaW5pdGlvbnM6IGtleXdvcmQsIGNvbG9yLCBvcHRpb25hbCBpY29uLiAqL1xuICBmbGFnQ2F0ZWdvcmllczogIEZsYWdDYXRlZ29yeUNvbmZpZ1tdO1xuICAvKiogV2hpY2ggZmlsZS1vcGVyYXRpb24gdG9vbHMgQ2xhdWRlIGlzIGFsbG93ZWQgdG8gdXNlLiAqL1xuICBlbmFibGVkVG9vbHM6ICAgIEVuYWJsZWRUb29scztcbiAgLyoqIEhvdyB0aGUgY2hhdCBpbnB1dCBzZW5kcyBtZXNzYWdlczogJ2VudGVyJyBvciAnY3RybC1lbnRlcicuICovXG4gIHNlbmRLZXlCaW5kaW5nOiAgJ2VudGVyJyB8ICdjdHJsLWVudGVyJztcbiAgLyoqIFdoZXRoZXIgdG8gYXV0by1zdW1tYXJpemUgY29udmVyc2F0aW9ucyBvbiB0aGUgc2Vzc2lvbiBjYXJkLiAqL1xuICBhdXRvU3VtbWFyaXplOiAgIGJvb2xlYW47XG4gIC8qKiBOdW1iZXIgb2Ygbm9uLXN5c3RlbSBtZXNzYWdlcyBiZXR3ZWVuIGF1dG8tc3VtbWFyaXplIHRyaWdnZXJzLiAqL1xuICBhdXRvU3VtbWFyaXplVGhyZXNob2xkOiBudW1iZXI7XG4gIC8qKiBNYXhpbXVtIG51bWJlciBvZiBjb25jdXJyZW50IENsYXVkZSBDTEkgc3VicHJvY2Vzc2VzLiAqL1xuICBtYXhDb25jdXJyZW50SW5zdGFuY2VzOiBudW1iZXI7XG4gIC8qKiBXaGV0aGVyIHRoZSBjYXJkcyBwYW5lIGluIHRoZSBzaWRlYmFyIGlzIG9wZW4gKHRydWUpIG9yIGNvbGxhcHNlZCAoZmFsc2UpLiAqL1xuICBjYXJkc1BhbmVPcGVuOiBib29sZWFuO1xufVxuXG5jb25zdCBERUZBVUxUX0ZMQUdfQ0FURUdPUklFUzogRmxhZ0NhdGVnb3J5Q29uZmlnW10gPSBbXG4gIHsga2V5OiAndG9kbycsICAgICAgIGNvbG9yOiAnI2Y1OWUwYicsIGZnQ29sb3I6ICcjMWExYTFhJyB9LFxuICB7IGtleTogJ2NvbnRpbnVpdHknLCBjb2xvcjogJyNlZjQ0NDQnLCBmZ0NvbG9yOiAnI2ZmZmZmZicgfSxcbiAgeyBrZXk6ICdwYWNpbmcnLCAgICAgY29sb3I6ICcjOGI1Y2Y2JywgZmdDb2xvcjogJyNmZmZmZmYnIH0sXG4gIHsga2V5OiAncmVzZWFyY2gnLCAgIGNvbG9yOiAnIzNiODJmNicsIGZnQ29sb3I6ICcjZmZmZmZmJyB9LFxuICB7IGtleTogJ25vbmUnLCAgICAgICBjb2xvcjogJyM2YjcyODAnLCBmZ0NvbG9yOiAnI2ZmZmZmZicgfSxcbl07XG5cbmNvbnN0IERFRkFVTFRfU0VUVElOR1M6IFN0b3J5RW5naW5lU2V0dGluZ3MgPSB7XG4gIGNsYXVkZVBhdGg6ICAgICAnY2xhdWRlJyxcbiAgZmxhZ0NhdGVnb3JpZXM6IERFRkFVTFRfRkxBR19DQVRFR09SSUVTLFxuICBlbmFibGVkVG9vbHM6ICAgeyBSZWFkOiB0cnVlLCBXcml0ZTogdHJ1ZSwgRWRpdDogdHJ1ZSwgR3JlcDogdHJ1ZSwgR2xvYjogdHJ1ZSB9LFxuICBzZW5kS2V5QmluZGluZzogJ2VudGVyJyxcbiAgYXV0b1N1bW1hcml6ZTogIGZhbHNlLFxuICBhdXRvU3VtbWFyaXplVGhyZXNob2xkOiAxMCxcbiAgbWF4Q29uY3VycmVudEluc3RhbmNlczogMixcbiAgY2FyZHNQYW5lT3BlbjogdHJ1ZSxcbn07XG5cbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuLy8gUGx1Z2luIGNsYXNzXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuZXhwb3J0IGRlZmF1bHQgY2xhc3MgU3RvcnlFbmdpbmVQbHVnaW4gZXh0ZW5kcyBQbHVnaW4ge1xuICBzZXR0aW5ncyE6IFN0b3J5RW5naW5lU2V0dGluZ3M7XG5cbiAgLyoqIFNvbGUgQ2xhdWRlIHN1YnByb2Nlc3Mgb3duZXIgXHUyMDE0IHNoYXJlZCBhY3Jvc3MgYWxsIG1vZHVsZXMuICovXG4gIGJyaWRnZSE6IENsYXVkZUNvZGVCcmlkZ2U7XG5cbiAgLyoqIFByaW9yaXR5LWJhc2VkIHRhc2sgcXVldWUgXHUyMDE0IGFsbCBtb2R1bGVzIHN1Ym1pdCB3b3JrIHRocm91Z2ggdGhpcy4gKi9cbiAgdGFza1F1ZXVlITogVGFza1F1ZXVlO1xuXG4gIGFzeW5jIG9ubG9hZCgpIHtcbiAgICBjb25zb2xlLmxvZyhgU3RvcnkgRW5naW5lIHYke0JVSUxEX1ZFUlNJT059IChidWlsZCAke0JVSUxEX05VTUJFUn0pYCk7XG4gICAgYXdhaXQgdGhpcy5sb2FkU2V0dGluZ3MoKTtcblxuICAgIC8vIEluc3RhbnRpYXRlIHRoZSBicmlkZ2Ugb25jZS4gQWxsIG1vZHVsZXMgcmVjZWl2ZSBhIHJlZmVyZW5jZSB0byB0aGlzIGluc3RhbmNlLlxuICAgIGNvbnN0IHZhdWx0UGF0aCA9ICh0aGlzLmFwcC52YXVsdC5hZGFwdGVyIGFzIGFueSkuZ2V0QmFzZVBhdGgoKTtcbiAgICB0aGlzLmJyaWRnZSA9IG5ldyBDbGF1ZGVDb2RlQnJpZGdlKHRoaXMuc2V0dGluZ3MuY2xhdWRlUGF0aCwgdmF1bHRQYXRoLCB0aGlzLnNldHRpbmdzLmVuYWJsZWRUb29scyk7XG4gICAgdGhpcy50YXNrUXVldWUgPSBuZXcgVGFza1F1ZXVlKHRoaXMuYnJpZGdlLCAoKSA9PiB0aGlzLnNldHRpbmdzLm1heENvbmN1cnJlbnRJbnN0YW5jZXMpO1xuXG4gICAgLy8gUmVnaXN0ZXIgdGhlIGNoYXQgcGFuZWwgdmlldyB0eXBlXG4gICAgdGhpcy5yZWdpc3RlclZpZXcoXG4gICAgICBWSUVXX1RZUEVfQ0hBVCxcbiAgICAgIChsZWFmOiBXb3Jrc3BhY2VMZWFmKSA9PiBuZXcgQ2hhdFBhbmVsKGxlYWYsIHRoaXMsIHRoaXMudGFza1F1ZXVlKVxuICAgICk7XG5cbiAgICAvLyBSaWJib24gaWNvblxuICAgIHRoaXMuYWRkUmliYm9uSWNvbignYm90JywgJ09wZW4gU3RvcnkgRW5naW5lJywgKCkgPT4ge1xuICAgICAgdGhpcy5hY3RpdmF0ZVZpZXcoKTtcbiAgICB9KTtcblxuICAgIC8vIENvbW1hbmQgcGFsZXR0ZVxuICAgIHRoaXMuYWRkQ29tbWFuZCh7XG4gICAgICBpZDogJ29wZW4tc3RvcnktZW5naW5lJyxcbiAgICAgIG5hbWU6ICdPcGVuIENoYXQnLFxuICAgICAgY2FsbGJhY2s6ICgpID0+IHRoaXMuYWN0aXZhdGVWaWV3KCksXG4gICAgfSk7XG5cbiAgICB0aGlzLmFkZENvbW1hbmQoe1xuICAgICAgaWQ6ICd0b2dnbGUtYW5ub3RhdGlvbi12aXNpYmlsaXR5JyxcbiAgICAgIG5hbWU6ICdUb2dnbGUgYW5ub3RhdGlvbiB2aXNpYmlsaXR5JyxcbiAgICAgIGNhbGxiYWNrOiAoKSA9PiB7XG4gICAgICAgIGNvbnN0IG1kVmlldyA9IHRoaXMuYXBwLndvcmtzcGFjZS5nZXRBY3RpdmVWaWV3T2ZUeXBlKE1hcmtkb3duVmlldyk7XG4gICAgICAgIGNvbnN0IGNtID0gKG1kVmlldz8uZWRpdG9yIGFzIGFueSk/LmNtO1xuICAgICAgICBpZiAoY20pIHtcbiAgICAgICAgICBjbS5kaXNwYXRjaCh7IGVmZmVjdHM6IHRvZ2dsZUFubm90YXRpb25WaXNpYmlsaXR5Lm9mKCkgfSk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgfSk7XG5cbiAgICBjb25zdCByb3V0ZXIgPSBuZXcgQ2xhc3NpZmljYXRpb25Sb3V0ZXIodGhpcy50YXNrUXVldWUsIHRoaXMuYXBwLCB2YXVsdFBhdGgpO1xuXG4gICAgLy8gUmVnaXN0ZXIgQ002IGV4dGVuc2lvbnMgZm9yIHRoZSBpbmxpbmUgLy8gY29tbWVudCBzeXN0ZW0uXG4gICAgLy8gT3JkZXIgbWF0dGVyczogU3RhdGVGaWVsZHMgbXVzdCBiZSBsaXN0ZWQgYmVmb3JlIHRoZSBWaWV3UGx1Z2luLlxuICAgIC8vIGNyZWF0ZUFubm90YXRpb25IaWRlUGx1Z2luIGNsb3NlcyBvdmVyIHRoZSBzZXR0aW5ncyBnZXR0ZXIgc28gdGhhdFxuICAgIC8vIGNvbG9yL2ljb24gY2hhbmdlcyBhcHBseSByZXRyb2FjdGl2ZWx5IHRvIGFsbCBleGlzdGluZyBhbm5vdGF0aW9ucy5cbiAgICB0aGlzLnJlZ2lzdGVyRWRpdG9yRXh0ZW5zaW9uKFtcbiAgICAgIHByb2Nlc3NpbmdGaWVsZCxcbiAgICAgIGNyZWF0ZUFubm90YXRpb25IaWRlUGx1Z2luKCgpID0+IHRoaXMuc2V0dGluZ3MuZmxhZ0NhdGVnb3JpZXMpLFxuICAgICAgY3JlYXRlSW5saW5lQ29tbWVudFBsdWdpbihyb3V0ZXIpLFxuICAgIF0pO1xuXG4gICAgLy8gU2V0dGluZ3MgdGFiXG4gICAgdGhpcy5hZGRTZXR0aW5nVGFiKG5ldyBTdG9yeUVuZ2luZVNldHRpbmdUYWIodGhpcy5hcHAsIHRoaXMpKTtcblxuICAgIC8vIENvbnRleHQgbWVudTogXCJDaGF0IHdpdGggRm9sZGVyXCIgb24gcmlnaHQtY2xpY2sgaW4gdGhlIGZpbGUgZXhwbG9yZXJcbiAgICB0aGlzLnJlZ2lzdGVyRXZlbnQoXG4gICAgICB0aGlzLmFwcC53b3Jrc3BhY2Uub24oJ2ZpbGUtbWVudScsIChtZW51OiBNZW51LCBmaWxlKSA9PiB7XG4gICAgICAgIGlmICghKGZpbGUgaW5zdGFuY2VvZiBURm9sZGVyKSkgcmV0dXJuO1xuXG4gICAgICAgIG1lbnUuYWRkSXRlbSgoaXRlbSkgPT4ge1xuICAgICAgICAgIGl0ZW1cbiAgICAgICAgICAgIC5zZXRUaXRsZSgnQ2hhdCB3aXRoIEZvbGRlcicpXG4gICAgICAgICAgICAuc2V0SWNvbignbWVzc2FnZXMtc3F1YXJlJylcbiAgICAgICAgICAgIC5vbkNsaWNrKGFzeW5jICgpID0+IHtcbiAgICAgICAgICAgICAgY29uc3QgcGFuZWwgPSBhd2FpdCB0aGlzLmFjdGl2YXRlVmlldygpO1xuICAgICAgICAgICAgICBpZiAocGFuZWwpIHtcbiAgICAgICAgICAgICAgICBjb25zdCBiYXNlUGF0aCA9ICh0aGlzLmFwcC52YXVsdC5hZGFwdGVyIGFzIGFueSkuZ2V0QmFzZVBhdGgoKTtcbiAgICAgICAgICAgICAgICBjb25zdCBhYnNvbHV0ZVBhdGggPSBgJHtiYXNlUGF0aH0vJHtmaWxlLnBhdGh9YDtcbiAgICAgICAgICAgICAgICBhd2FpdCBwYW5lbC5zdGFydEZvbGRlclNlc3Npb24oYWJzb2x1dGVQYXRoLCBmaWxlLnBhdGgpO1xuICAgICAgICAgICAgICB9XG4gICAgICAgICAgICB9KTtcbiAgICAgICAgfSk7XG4gICAgICB9KVxuICAgICk7XG5cbiAgICAvLyBSZS1vcGVuIHRoZSBwYW5lbCBpZiBpdCB3YXMgb3BlbiB3aGVuIE9ic2lkaWFuIGxhc3QgY2xvc2VkXG4gICAgdGhpcy5hcHAud29ya3NwYWNlLm9uTGF5b3V0UmVhZHkoKCkgPT4gdGhpcy5hY3RpdmF0ZVZpZXcoKSk7XG4gIH1cblxuICBhc3luYyBvbnVubG9hZCgpIHtcbiAgICB0aGlzLnRhc2tRdWV1ZS5hYm9ydEFsbCgpO1xuICB9XG5cbiAgLyoqIE9wZW4gKG9yIHJldmVhbCkgdGhlIFN0b3J5IEVuZ2luZSBjaGF0IHBhbmVsIGluIHRoZSByaWdodCBzaWRlYmFyLiAqL1xuICBhc3luYyBhY3RpdmF0ZVZpZXcoKTogUHJvbWlzZTxDaGF0UGFuZWwgfCBudWxsPiB7XG4gICAgY29uc3QgeyB3b3Jrc3BhY2UgfSA9IHRoaXMuYXBwO1xuXG4gICAgY29uc3QgZXhpc3RpbmcgPSB3b3Jrc3BhY2UuZ2V0TGVhdmVzT2ZUeXBlKFZJRVdfVFlQRV9DSEFUKTtcbiAgICBpZiAoZXhpc3RpbmcubGVuZ3RoID4gMCkge1xuICAgICAgd29ya3NwYWNlLnJldmVhbExlYWYoZXhpc3RpbmdbMF0pO1xuICAgICAgcmV0dXJuIGV4aXN0aW5nWzBdLnZpZXcgYXMgQ2hhdFBhbmVsO1xuICAgIH1cblxuICAgIGNvbnN0IGxlYWYgPSB3b3Jrc3BhY2UuZ2V0UmlnaHRMZWFmKGZhbHNlKTtcbiAgICBpZiAobGVhZikge1xuICAgICAgYXdhaXQgbGVhZi5zZXRWaWV3U3RhdGUoeyB0eXBlOiBWSUVXX1RZUEVfQ0hBVCwgYWN0aXZlOiB0cnVlIH0pO1xuICAgICAgd29ya3NwYWNlLnJldmVhbExlYWYobGVhZik7XG4gICAgICByZXR1cm4gbGVhZi52aWV3IGFzIENoYXRQYW5lbDtcbiAgICB9XG5cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuXG4gIGFzeW5jIGxvYWRTZXR0aW5ncygpIHtcbiAgICB0aGlzLnNldHRpbmdzID0gT2JqZWN0LmFzc2lnbih7fSwgREVGQVVMVF9TRVRUSU5HUywgYXdhaXQgdGhpcy5sb2FkRGF0YSgpKTtcbiAgICAvLyBJZiBmbGFnQ2F0ZWdvcmllcyBpcyBtaXNzaW5nIGZyb20gc3RvcmVkIGRhdGEgKGZpcnN0IHJ1biBhZnRlciBhZGRpbmdcbiAgICAvLyB0aGUgZmllbGQpLCBwb3B1bGF0ZSBpdCBmcm9tIGRlZmF1bHRzLlxuICAgIGlmICghdGhpcy5zZXR0aW5ncy5mbGFnQ2F0ZWdvcmllcz8ubGVuZ3RoKSB7XG4gICAgICB0aGlzLnNldHRpbmdzLmZsYWdDYXRlZ29yaWVzID0gREVGQVVMVF9GTEFHX0NBVEVHT1JJRVM7XG4gICAgfVxuICAgIC8vIEJhY2tmaWxsIGZnQ29sb3IgZm9yIGNhdGVnb3JpZXMgc2F2ZWQgYmVmb3JlIHRoZSBmaWVsZCB3YXMgYWRkZWQuXG4gICAgZm9yIChjb25zdCBjYXQgb2YgdGhpcy5zZXR0aW5ncy5mbGFnQ2F0ZWdvcmllcykge1xuICAgICAgaWYgKCFjYXQuZmdDb2xvcikgY2F0LmZnQ29sb3IgPSAnI2ZmZmZmZic7XG4gICAgfVxuICAgIC8vIEJhY2tmaWxsIG5ldyBzZXR0aW5ncyBmb3IgZXhpc3RpbmcgaW5zdGFsbGF0aW9uc1xuICAgIGlmICghdGhpcy5zZXR0aW5ncy5lbmFibGVkVG9vbHMpIHtcbiAgICAgIHRoaXMuc2V0dGluZ3MuZW5hYmxlZFRvb2xzID0gREVGQVVMVF9TRVRUSU5HUy5lbmFibGVkVG9vbHM7XG4gICAgfVxuICAgIGlmICghdGhpcy5zZXR0aW5ncy5zZW5kS2V5QmluZGluZykge1xuICAgICAgdGhpcy5zZXR0aW5ncy5zZW5kS2V5QmluZGluZyA9IERFRkFVTFRfU0VUVElOR1Muc2VuZEtleUJpbmRpbmc7XG4gICAgfVxuICAgIGlmICh0aGlzLnNldHRpbmdzLmF1dG9TdW1tYXJpemUgPT09IHVuZGVmaW5lZCkge1xuICAgICAgdGhpcy5zZXR0aW5ncy5hdXRvU3VtbWFyaXplID0gREVGQVVMVF9TRVRUSU5HUy5hdXRvU3VtbWFyaXplO1xuICAgIH1cbiAgICBpZiAodGhpcy5zZXR0aW5ncy5hdXRvU3VtbWFyaXplVGhyZXNob2xkID09PSB1bmRlZmluZWQpIHtcbiAgICAgIHRoaXMuc2V0dGluZ3MuYXV0b1N1bW1hcml6ZVRocmVzaG9sZCA9IERFRkFVTFRfU0VUVElOR1MuYXV0b1N1bW1hcml6ZVRocmVzaG9sZDtcbiAgICB9XG4gICAgaWYgKHRoaXMuc2V0dGluZ3MubWF4Q29uY3VycmVudEluc3RhbmNlcyA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICB0aGlzLnNldHRpbmdzLm1heENvbmN1cnJlbnRJbnN0YW5jZXMgPSBERUZBVUxUX1NFVFRJTkdTLm1heENvbmN1cnJlbnRJbnN0YW5jZXM7XG4gICAgfVxuICAgIGlmICh0aGlzLnNldHRpbmdzLmNhcmRzUGFuZU9wZW4gPT09IHVuZGVmaW5lZCkge1xuICAgICAgdGhpcy5zZXR0aW5ncy5jYXJkc1BhbmVPcGVuID0gREVGQVVMVF9TRVRUSU5HUy5jYXJkc1BhbmVPcGVuO1xuICAgIH1cbiAgfVxuXG4gIGFzeW5jIHNhdmVTZXR0aW5ncygpIHtcbiAgICBhd2FpdCB0aGlzLnNhdmVEYXRhKHRoaXMuc2V0dGluZ3MpO1xuICAgIC8vIEtlZXAgdGhlIGJyaWRnZSBpbiBzeW5jIHdoZW4gc2V0dGluZ3MgY2hhbmdlXG4gICAgdGhpcy5icmlkZ2U/LnNldENsYXVkZVBhdGgodGhpcy5zZXR0aW5ncy5jbGF1ZGVQYXRoKTtcbiAgICB0aGlzLmJyaWRnZT8uc2V0RW5hYmxlZFRvb2xzKHRoaXMuc2V0dGluZ3MuZW5hYmxlZFRvb2xzKTtcblxuICAgIC8vIE5vdGlmeSBhbGwgb3BlbiBlZGl0b3JzIHRvIHJlYnVpbGQgYW5ub3RhdGlvbiBibG9jayB3aWRnZXRzIHdpdGggdGhlIG5ldyBzZXR0aW5ncy5cbiAgICB0aGlzLmFwcC53b3Jrc3BhY2UuaXRlcmF0ZUFsbExlYXZlcyhsZWFmID0+IHtcbiAgICAgIGNvbnN0IGNtID0gKGxlYWYudmlldyBhcyBhbnkpPy5lZGl0b3I/LmNtO1xuICAgICAgaWYgKGNtKSBjbS5kaXNwYXRjaCh7IGVmZmVjdHM6IHNldHRpbmdzQ2hhbmdlZEVmZmVjdC5vZigpIH0pO1xuICAgIH0pO1xuXG4gICAgLy8gTm90aWZ5IG9wZW4gY2hhdCBwYW5lbHMgc28ga2V5IGJpbmRpbmdzIC8gcGxhY2Vob2xkZXJzIHVwZGF0ZSBsaXZlLlxuICAgIGZvciAoY29uc3QgbGVhZiBvZiB0aGlzLmFwcC53b3Jrc3BhY2UuZ2V0TGVhdmVzT2ZUeXBlKFZJRVdfVFlQRV9DSEFUKSkge1xuICAgICAgKGxlYWYudmlldyBhcyBDaGF0UGFuZWwpLnJlZnJlc2hTZXR0aW5ncygpO1xuICAgIH1cbiAgfVxufVxuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIFNldHRpbmdzIHRhYlxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG5cbmNsYXNzIFN0b3J5RW5naW5lU2V0dGluZ1RhYiBleHRlbmRzIFBsdWdpblNldHRpbmdUYWIge1xuICBwbHVnaW46IFN0b3J5RW5naW5lUGx1Z2luO1xuXG4gIGNvbnN0cnVjdG9yKGFwcDogQXBwLCBwbHVnaW46IFN0b3J5RW5naW5lUGx1Z2luKSB7XG4gICAgc3VwZXIoYXBwLCBwbHVnaW4pO1xuICAgIHRoaXMucGx1Z2luID0gcGx1Z2luO1xuICB9XG5cbiAgZGlzcGxheSgpOiB2b2lkIHtcbiAgICBjb25zdCB7IGNvbnRhaW5lckVsIH0gPSB0aGlzO1xuICAgIGNvbnRhaW5lckVsLmVtcHR5KCk7XG5cbiAgICAvLyAtLS0tIENsYXVkZSBwYXRoIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICBuZXcgU2V0dGluZyhjb250YWluZXJFbClcbiAgICAgIC5zZXROYW1lKCdDbGF1ZGUgYmluYXJ5IHBhdGgnKVxuICAgICAgLnNldERlc2MoXG4gICAgICAgICdQYXRoIHRvIHRoZSBjbGF1ZGUgQ0xJIGV4ZWN1dGFibGUuICcgK1xuICAgICAgICAnVXNlIFwiY2xhdWRlXCIgaWYgaXRcXCdzIG9uIHlvdXIgc3lzdGVtIFBBVEgsIG9yIHByb3ZpZGUgdGhlIGZ1bGwgcGF0aCAnICtcbiAgICAgICAgJyhlLmcuIEM6XFxcXFVzZXJzXFxcXFlvdVxcXFwubG9jYWxcXFxcYmluXFxcXGNsYXVkZS5leGUpIGlmIE9ic2lkaWFuIGNhbm5vdCBmaW5kIGl0LidcbiAgICAgIClcbiAgICAgIC5hZGRUZXh0KCh0ZXh0KSA9PlxuICAgICAgICB0ZXh0XG4gICAgICAgICAgLnNldFBsYWNlaG9sZGVyKCdjbGF1ZGUnKVxuICAgICAgICAgIC5zZXRWYWx1ZSh0aGlzLnBsdWdpbi5zZXR0aW5ncy5jbGF1ZGVQYXRoKVxuICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgIHRoaXMucGx1Z2luLnNldHRpbmdzLmNsYXVkZVBhdGggPSB2YWx1ZS50cmltKCkgfHwgJ2NsYXVkZSc7XG4gICAgICAgICAgICBhd2FpdCB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICAgICAgICB9KVxuICAgICAgKTtcblxuICAgIC8vIC0tLS0gQ29uY3VycmVuY3kgLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICBuZXcgU2V0dGluZyhjb250YWluZXJFbClcbiAgICAgIC5zZXROYW1lKCdNYXggY29uY3VycmVudCBDbGF1ZGUgaW5zdGFuY2VzJylcbiAgICAgIC5zZXREZXNjKFxuICAgICAgICAnTWF4aW11bSBudW1iZXIgb2YgQ2xhdWRlIENMSSBwcm9jZXNzZXMgdGhhdCBjYW4gcnVuIHNpbXVsdGFuZW91c2x5LiAnICtcbiAgICAgICAgJ0hpZ2hlciB2YWx1ZXMgYWxsb3cgcGFyYWxsZWwgdGFza3MgKGUuZy4sIGNoYXQgKyBjbGFzc2lmaWNhdGlvbikgYnV0IHVzZSBtb3JlIHN5c3RlbSByZXNvdXJjZXMuJ1xuICAgICAgKVxuICAgICAgLmFkZFRleHQoKHRleHQpID0+IHtcbiAgICAgICAgdGV4dFxuICAgICAgICAgIC5zZXRQbGFjZWhvbGRlcignMicpXG4gICAgICAgICAgLnNldFZhbHVlKFN0cmluZyh0aGlzLnBsdWdpbi5zZXR0aW5ncy5tYXhDb25jdXJyZW50SW5zdGFuY2VzKSlcbiAgICAgICAgICAub25DaGFuZ2UoYXN5bmMgKHZhbHVlKSA9PiB7XG4gICAgICAgICAgICBjb25zdCBuID0gcGFyc2VJbnQodmFsdWUsIDEwKTtcbiAgICAgICAgICAgIGlmIChuID49IDEgJiYgbiA8PSA1KSB7XG4gICAgICAgICAgICAgIHRoaXMucGx1Z2luLnNldHRpbmdzLm1heENvbmN1cnJlbnRJbnN0YW5jZXMgPSBuO1xuICAgICAgICAgICAgICBhd2FpdCB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9KTtcbiAgICAgICAgdGV4dC5pbnB1dEVsLnR5cGUgPSAnbnVtYmVyJztcbiAgICAgICAgdGV4dC5pbnB1dEVsLm1pbiA9ICcxJztcbiAgICAgICAgdGV4dC5pbnB1dEVsLm1heCA9ICc1JztcbiAgICAgICAgdGV4dC5pbnB1dEVsLmFkZENsYXNzKCdzZS1pbnB1dC1uYXJyb3cnKTtcbiAgICAgIH0pO1xuXG4gICAgLy8gLS0tLSBBbGxvd2VkIHRvb2xzIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIG5ldyBTZXR0aW5nKGNvbnRhaW5lckVsKS5zZXROYW1lKCdBbGxvd2VkIHRvb2xzJykuc2V0SGVhZGluZygpO1xuICAgIGNvbnRhaW5lckVsLmNyZWF0ZUVsKCdwJywge1xuICAgICAgdGV4dDogJ0NvbnRyb2wgd2hpY2ggZmlsZS1vcGVyYXRpb24gdG9vbHMgQ2xhdWRlIGNhbiB1c2UgZHVyaW5nIGNoYXQgc2Vzc2lvbnMuJyxcbiAgICAgIGNsczogJ3NldHRpbmctaXRlbS1kZXNjcmlwdGlvbicsXG4gICAgfSk7XG5cbiAgICBjb25zdCB0b29sTmFtZXM6IChrZXlvZiBFbmFibGVkVG9vbHMpW10gPSBbJ1JlYWQnLCAnV3JpdGUnLCAnRWRpdCcsICdHcmVwJywgJ0dsb2InXTtcbiAgICBjb25zdCB0b29sRGVzY3M6IFJlY29yZDxzdHJpbmcsIHN0cmluZz4gPSB7XG4gICAgICBSZWFkOiAnUmVhZCBmaWxlIGNvbnRlbnRzJyxcbiAgICAgIFdyaXRlOiAnQ3JlYXRlIG9yIG92ZXJ3cml0ZSBmaWxlcycsXG4gICAgICBFZGl0OiAnTWFrZSB0YXJnZXRlZCBlZGl0cyB0byBmaWxlcycsXG4gICAgICBHcmVwOiAnU2VhcmNoIGZpbGUgY29udGVudHMgd2l0aCByZWdleCcsXG4gICAgICBHbG9iOiAnRmluZCBmaWxlcyBieSBuYW1lIHBhdHRlcm4nLFxuICAgIH07XG4gICAgZm9yIChjb25zdCB0b29sIG9mIHRvb2xOYW1lcykge1xuICAgICAgbmV3IFNldHRpbmcoY29udGFpbmVyRWwpXG4gICAgICAgIC5zZXROYW1lKHRvb2wpXG4gICAgICAgIC5zZXREZXNjKHRvb2xEZXNjc1t0b29sXSlcbiAgICAgICAgLmFkZFRvZ2dsZSgodG9nZ2xlKSA9PlxuICAgICAgICAgIHRvZ2dsZVxuICAgICAgICAgICAgLnNldFZhbHVlKHRoaXMucGx1Z2luLnNldHRpbmdzLmVuYWJsZWRUb29sc1t0b29sXSlcbiAgICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgICAgdGhpcy5wbHVnaW4uc2V0dGluZ3MuZW5hYmxlZFRvb2xzW3Rvb2xdID0gdmFsdWU7XG4gICAgICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICAgICAgfSlcbiAgICAgICAgKTtcbiAgICB9XG5cbiAgICAvLyAtLS0tIENoYXQgaW5wdXQgLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4gICAgbmV3IFNldHRpbmcoY29udGFpbmVyRWwpLnNldE5hbWUoJ0NoYXQgaW5wdXQnKS5zZXRIZWFkaW5nKCk7XG5cbiAgICBuZXcgU2V0dGluZyhjb250YWluZXJFbClcbiAgICAgIC5zZXROYW1lKCdTZW5kIG1lc3NhZ2Ugc2hvcnRjdXQnKVxuICAgICAgLnNldERlc2MoXG4gICAgICAgICdDaG9vc2UgaG93IHRvIHNlbmQgbWVzc2FnZXMgaW4gdGhlIGNoYXQgcGFuZWwuICcgK1xuICAgICAgICAnSWYgdXNpbmcgQ21kL0N0cmwrRW50ZXIgYW5kIGl0IGRvZXNuXFwndCB3b3JrLCBjaGVjayBTZXR0aW5ncyBcdTIxOTIgSG90a2V5cyBmb3IgY29uZmxpY3RpbmcgYmluZGluZ3MuJ1xuICAgICAgKVxuICAgICAgLmFkZERyb3Bkb3duKChkZCkgPT5cbiAgICAgICAgZGRcbiAgICAgICAgICAuYWRkT3B0aW9uKCdlbnRlcicsICdFbnRlciB0byBzZW5kLCBTaGlmdCtFbnRlciBmb3IgbmV3bGluZScpXG4gICAgICAgICAgLmFkZE9wdGlvbignY3RybC1lbnRlcicsICdDbWQvQ3RybCtFbnRlciB0byBzZW5kLCBFbnRlciBmb3IgbmV3bGluZScpXG4gICAgICAgICAgLnNldFZhbHVlKHRoaXMucGx1Z2luLnNldHRpbmdzLnNlbmRLZXlCaW5kaW5nKVxuICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgIHRoaXMucGx1Z2luLnNldHRpbmdzLnNlbmRLZXlCaW5kaW5nID0gdmFsdWUgYXMgJ2VudGVyJyB8ICdjdHJsLWVudGVyJztcbiAgICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICAgIH0pXG4gICAgICApO1xuXG4gICAgLy8gLS0tLSBBdXRvLXN1bW1hcml6ZSAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAgIG5ldyBTZXR0aW5nKGNvbnRhaW5lckVsKS5zZXROYW1lKCdBdXRvLXN1bW1hcml6ZScpLnNldEhlYWRpbmcoKTtcblxuICAgIGNvbnN0IHRocmVzaG9sZFNldHRpbmcgPSBuZXcgU2V0dGluZyhjb250YWluZXJFbClcbiAgICAgIC5zZXROYW1lKCdNZXNzYWdlIGNvdW50IHRocmVzaG9sZCcpXG4gICAgICAuc2V0RGVzYygnR2VuZXJhdGUgYSBuZXcgc3VtbWFyeSBldmVyeSBOIG1lc3NhZ2VzLicpXG4gICAgICAuYWRkVGV4dCgodGV4dCkgPT4ge1xuICAgICAgICB0ZXh0XG4gICAgICAgICAgLnNldFBsYWNlaG9sZGVyKCcxMCcpXG4gICAgICAgICAgLnNldFZhbHVlKFN0cmluZyh0aGlzLnBsdWdpbi5zZXR0aW5ncy5hdXRvU3VtbWFyaXplVGhyZXNob2xkKSlcbiAgICAgICAgICAub25DaGFuZ2UoYXN5bmMgKHZhbHVlKSA9PiB7XG4gICAgICAgICAgICBjb25zdCBuID0gcGFyc2VJbnQodmFsdWUsIDEwKTtcbiAgICAgICAgICAgIGlmIChuID4gMCkge1xuICAgICAgICAgICAgICB0aGlzLnBsdWdpbi5zZXR0aW5ncy5hdXRvU3VtbWFyaXplVGhyZXNob2xkID0gbjtcbiAgICAgICAgICAgICAgYXdhaXQgdGhpcy5wbHVnaW4uc2F2ZVNldHRpbmdzKCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSk7XG4gICAgICAgIHRleHQuaW5wdXRFbC50eXBlID0gJ251bWJlcic7XG4gICAgICAgIHRleHQuaW5wdXRFbC5taW4gPSAnMSc7XG4gICAgICAgIHRleHQuaW5wdXRFbC5hZGRDbGFzcygnc2UtaW5wdXQtbmFycm93Jyk7XG4gICAgICB9KTtcblxuICAgIGNvbnN0IHVwZGF0ZVRocmVzaG9sZFZpc2liaWxpdHkgPSAoZW5hYmxlZDogYm9vbGVhbikgPT4ge1xuICAgICAgdGhyZXNob2xkU2V0dGluZy5zZXR0aW5nRWwudG9nZ2xlQ2xhc3MoJ3NlLWhpZGRlbicsICFlbmFibGVkKTtcbiAgICB9O1xuICAgIHVwZGF0ZVRocmVzaG9sZFZpc2liaWxpdHkodGhpcy5wbHVnaW4uc2V0dGluZ3MuYXV0b1N1bW1hcml6ZSk7XG5cbiAgICBuZXcgU2V0dGluZyhjb250YWluZXJFbClcbiAgICAgIC5zZXROYW1lKCdBdXRvLXN1bW1hcml6ZSBjb252ZXJzYXRpb25zJylcbiAgICAgIC5zZXREZXNjKCdBdXRvbWF0aWNhbGx5IGdlbmVyYXRlIGEgb25lLXNlbnRlbmNlIHN1bW1hcnkgZm9yIHNlc3Npb24gY2FyZHMgYWZ0ZXIgYSBzZXQgbnVtYmVyIG9mIG1lc3NhZ2VzLicpXG4gICAgICAuYWRkVG9nZ2xlKCh0b2dnbGUpID0+XG4gICAgICAgIHRvZ2dsZVxuICAgICAgICAgIC5zZXRWYWx1ZSh0aGlzLnBsdWdpbi5zZXR0aW5ncy5hdXRvU3VtbWFyaXplKVxuICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgIHRoaXMucGx1Z2luLnNldHRpbmdzLmF1dG9TdW1tYXJpemUgPSB2YWx1ZTtcbiAgICAgICAgICAgIHVwZGF0ZVRocmVzaG9sZFZpc2liaWxpdHkodmFsdWUpO1xuICAgICAgICAgICAgYXdhaXQgdGhpcy5wbHVnaW4uc2F2ZVNldHRpbmdzKCk7XG4gICAgICAgICAgfSlcbiAgICAgICk7XG5cbiAgICAvLyAtLS0tIEZsYWcgY2F0ZWdvcmllcyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbiAgICBuZXcgU2V0dGluZyhjb250YWluZXJFbCkuc2V0TmFtZSgnRmxhZyBjYXRlZ29yaWVzJykuc2V0SGVhZGluZygpO1xuICAgIGNvbnRhaW5lckVsLmNyZWF0ZUVsKCdwJywge1xuICAgICAgdGV4dDpcbiAgICAgICAgJ0RlZmluZSBjYXRlZ29yeSBrZXl3b3JkcyBhbmQgdGhlaXIgZ3V0dGVyIGNvbG9ycy4gJyArXG4gICAgICAgICdVc2UgdGhlc2Uga2V5d29yZHMgaW4gY29tbWVudHM6IC8vIGZsYWc6dG9kbywgLy8gZmxhZzpjb250aW51aXR5LCBldGMuICcgK1xuICAgICAgICAnXCJub25lXCIgaXMgdGhlIGRlZmF1bHQgd2hlbiBubyBrZXl3b3JkIGlzIGdpdmVuLicsXG4gICAgICBjbHM6ICdzZXR0aW5nLWl0ZW0tZGVzY3JpcHRpb24nLFxuICAgIH0pO1xuXG4gICAgdGhpcy5yZW5kZXJDYXRlZ29yeUxpc3QoY29udGFpbmVyRWwpO1xuXG4gICAgLy8gQWRkIGNhdGVnb3J5IGJ1dHRvblxuICAgIG5ldyBTZXR0aW5nKGNvbnRhaW5lckVsKVxuICAgICAgLmFkZEJ1dHRvbigoYnRuKSA9PlxuICAgICAgICBidG5cbiAgICAgICAgICAuc2V0QnV0dG9uVGV4dCgnQWRkIENhdGVnb3J5JylcbiAgICAgICAgICAuc2V0Q3RhKClcbiAgICAgICAgICAub25DbGljayhhc3luYyAoKSA9PiB7XG4gICAgICAgICAgICB0aGlzLnBsdWdpbi5zZXR0aW5ncy5mbGFnQ2F0ZWdvcmllcy5wdXNoKHtcbiAgICAgICAgICAgICAga2V5OiAgICAgJ2N1c3RvbScsXG4gICAgICAgICAgICAgIGNvbG9yOiAgICcjNmI3MjgwJyxcbiAgICAgICAgICAgICAgZmdDb2xvcjogJyNmZmZmZmYnLFxuICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICBhd2FpdCB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICAgICAgICAgIHRoaXMuZGlzcGxheSgpO1xuICAgICAgICAgIH0pXG4gICAgICApO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJDYXRlZ29yeUxpc3QoY29udGFpbmVyRWw6IEhUTUxFbGVtZW50KTogdm9pZCB7XG4gICAgY29uc3QgY2F0ZWdvcmllcyA9IHRoaXMucGx1Z2luLnNldHRpbmdzLmZsYWdDYXRlZ29yaWVzO1xuXG4gICAgLy8gU2hhcmVkIGRhdGFsaXN0IGZvciBMdWNpZGUgaWNvbiBuYW1lIGF1dG9jb21wbGV0ZS5cbiAgICBjb25zdCBkYXRhbGlzdElkID0gJ3NlLWljb24tbGlzdCc7XG4gICAgaWYgKCFjb250YWluZXJFbC5vd25lckRvY3VtZW50LmdldEVsZW1lbnRCeUlkKGRhdGFsaXN0SWQpKSB7XG4gICAgICBjb25zdCBkbCA9IGNvbnRhaW5lckVsLm93bmVyRG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGF0YWxpc3QnKTtcbiAgICAgIGRsLmlkID0gZGF0YWxpc3RJZDtcbiAgICAgIGZvciAoY29uc3QgaWQgb2YgZ2V0SWNvbklkcygpKSB7XG4gICAgICAgIGNvbnN0IG9wdCA9IGRsLmFwcGVuZENoaWxkKGNvbnRhaW5lckVsLm93bmVyRG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnb3B0aW9uJykpO1xuICAgICAgICBvcHQudmFsdWUgPSBpZDtcbiAgICAgIH1cbiAgICAgIGNvbnRhaW5lckVsLmFwcGVuZENoaWxkKGRsKTtcbiAgICB9XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGNhdGVnb3JpZXMubGVuZ3RoOyBpKyspIHtcbiAgICAgIGNvbnN0IGNhdCA9IGNhdGVnb3JpZXNbaV07XG4gICAgICBjb25zdCBzZXR0aW5nID0gbmV3IFNldHRpbmcoY29udGFpbmVyRWwpO1xuXG4gICAgICAvLyBLZXl3b3JkIGlucHV0XG4gICAgICBzZXR0aW5nLmFkZFRleHQoKHRleHQpID0+IHtcbiAgICAgICAgdGV4dFxuICAgICAgICAgIC5zZXRQbGFjZWhvbGRlcigna2V5d29yZCcpXG4gICAgICAgICAgLnNldFZhbHVlKGNhdC5rZXkpXG4gICAgICAgICAgLm9uQ2hhbmdlKGFzeW5jICh2YWx1ZSkgPT4ge1xuICAgICAgICAgICAgY2F0ZWdvcmllc1tpXS5rZXkgPSB2YWx1ZS50cmltKCkudG9Mb3dlckNhc2UoKSB8fCAnY3VzdG9tJztcbiAgICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICAgIH0pO1xuICAgICAgICB0ZXh0LmlucHV0RWwuYWRkQ2xhc3MoJ3NlLWlucHV0LWtleXdvcmQnKTtcbiAgICAgIH0pO1xuXG4gICAgICAvLyBCYWNrZ3JvdW5kIGNvbG9yIHBpY2tlclxuICAgICAgc2V0dGluZy5hZGRUZXh0KChiZ1RleHQpID0+IHtcbiAgICAgICAgYmdUZXh0XG4gICAgICAgICAgLnNldFBsYWNlaG9sZGVyKCdCRyAjcnJnZ2JiJylcbiAgICAgICAgICAuc2V0VmFsdWUoY2F0LmNvbG9yKVxuICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgIGlmICgvXiNbMC05YS1mQS1GXXs2fSQvLnRlc3QodmFsdWUpKSB7XG4gICAgICAgICAgICAgIGNhdGVnb3JpZXNbaV0uY29sb3IgPSB2YWx1ZTtcbiAgICAgICAgICAgICAgYmdQaWNrZXIudmFsdWUgPSB2YWx1ZTtcbiAgICAgICAgICAgICAgdXBkYXRlUHJldmlldygpO1xuICAgICAgICAgICAgICBhd2FpdCB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9KTtcbiAgICAgICAgYmdUZXh0LmlucHV0RWwuYWRkQ2xhc3MoJ3NlLWlucHV0LWNvbG9yLWhleCcpO1xuICAgICAgICBiZ1RleHQuaW5wdXRFbC5zZXRBdHRyaWJ1dGUoJ21heGxlbmd0aCcsICc3Jyk7XG5cbiAgICAgICAgY29uc3QgYmdQaWNrZXIgPSBzZXR0aW5nLmNvbnRyb2xFbC5jcmVhdGVFbCgnaW5wdXQnLCB7IHR5cGU6ICdjb2xvcicgfSk7XG4gICAgICAgIGJnUGlja2VyLnZhbHVlID0gY2F0LmNvbG9yO1xuICAgICAgICBiZ1BpY2tlci50aXRsZSA9ICdCYWNrZ3JvdW5kIGNvbG9yJztcbiAgICAgICAgYmdQaWNrZXIuYWRkQ2xhc3MoJ3NlLWNvbG9yLXBpY2tlci1zd2F0Y2gnKTtcbiAgICAgICAgYmdQaWNrZXIuYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLCBhc3luYyAoKSA9PiB7XG4gICAgICAgICAgY2F0ZWdvcmllc1tpXS5jb2xvciA9IGJnUGlja2VyLnZhbHVlO1xuICAgICAgICAgIGJnVGV4dC5zZXRWYWx1ZShiZ1BpY2tlci52YWx1ZSk7XG4gICAgICAgICAgdXBkYXRlUHJldmlldygpO1xuICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICB9KTtcbiAgICAgIH0pO1xuXG4gICAgICAvLyBGb3JlZ3JvdW5kIGNvbG9yIHBpY2tlclxuICAgICAgc2V0dGluZy5hZGRUZXh0KChmZ1RleHQpID0+IHtcbiAgICAgICAgZmdUZXh0XG4gICAgICAgICAgLnNldFBsYWNlaG9sZGVyKCdGRyAjcnJnZ2JiJylcbiAgICAgICAgICAuc2V0VmFsdWUoY2F0LmZnQ29sb3IgPz8gJyNmZmZmZmYnKVxuICAgICAgICAgIC5vbkNoYW5nZShhc3luYyAodmFsdWUpID0+IHtcbiAgICAgICAgICAgIGlmICgvXiNbMC05YS1mQS1GXXs2fSQvLnRlc3QodmFsdWUpKSB7XG4gICAgICAgICAgICAgIGNhdGVnb3JpZXNbaV0uZmdDb2xvciA9IHZhbHVlO1xuICAgICAgICAgICAgICBmZ1BpY2tlci52YWx1ZSA9IHZhbHVlO1xuICAgICAgICAgICAgICB1cGRhdGVQcmV2aWV3KCk7XG4gICAgICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH0pO1xuICAgICAgICBmZ1RleHQuaW5wdXRFbC5hZGRDbGFzcygnc2UtaW5wdXQtY29sb3ItaGV4Jyk7XG4gICAgICAgIGZnVGV4dC5pbnB1dEVsLnNldEF0dHJpYnV0ZSgnbWF4bGVuZ3RoJywgJzcnKTtcblxuICAgICAgICBjb25zdCBmZ1BpY2tlciA9IHNldHRpbmcuY29udHJvbEVsLmNyZWF0ZUVsKCdpbnB1dCcsIHsgdHlwZTogJ2NvbG9yJyB9KTtcbiAgICAgICAgZmdQaWNrZXIudmFsdWUgPSBjYXQuZmdDb2xvciA/PyAnI2ZmZmZmZic7XG4gICAgICAgIGZnUGlja2VyLnRpdGxlID0gJ1RleHQgLyBpY29uIGNvbG9yJztcbiAgICAgICAgZmdQaWNrZXIuYWRkQ2xhc3MoJ3NlLWNvbG9yLXBpY2tlci1zd2F0Y2gnKTtcbiAgICAgICAgZmdQaWNrZXIuYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLCBhc3luYyAoKSA9PiB7XG4gICAgICAgICAgY2F0ZWdvcmllc1tpXS5mZ0NvbG9yID0gZmdQaWNrZXIudmFsdWU7XG4gICAgICAgICAgZmdUZXh0LnNldFZhbHVlKGZnUGlja2VyLnZhbHVlKTtcbiAgICAgICAgICB1cGRhdGVQcmV2aWV3KCk7XG4gICAgICAgICAgYXdhaXQgdGhpcy5wbHVnaW4uc2F2ZVNldHRpbmdzKCk7XG4gICAgICAgIH0pO1xuICAgICAgfSk7XG5cbiAgICAgIC8vIEljb24gaW5wdXQgXHUyMDE0IEx1Y2lkZSBpY29uIG5hbWUgd2l0aCBhdXRvY29tcGxldGUgZGF0YWxpc3QuXG4gICAgICBzZXR0aW5nLmFkZFRleHQoKHRleHQpID0+IHtcbiAgICAgICAgdGV4dFxuICAgICAgICAgIC5zZXRQbGFjZWhvbGRlcignaWNvbiBuYW1lJylcbiAgICAgICAgICAuc2V0VmFsdWUoY2F0Lmljb24gPz8gJycpXG4gICAgICAgICAgLm9uQ2hhbmdlKGFzeW5jICh2YWx1ZSkgPT4ge1xuICAgICAgICAgICAgY2F0ZWdvcmllc1tpXS5pY29uID0gdmFsdWUudHJpbSgpIHx8IHVuZGVmaW5lZDtcbiAgICAgICAgICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVTZXR0aW5ncygpO1xuICAgICAgICAgIH0pO1xuICAgICAgICB0ZXh0LmlucHV0RWwuYWRkQ2xhc3MoJ3NlLWlucHV0LWtleXdvcmQnKTtcbiAgICAgICAgdGV4dC5pbnB1dEVsLnNldEF0dHJpYnV0ZSgnbGlzdCcsICdzZS1pY29uLWxpc3QnKTtcbiAgICAgIH0pO1xuXG4gICAgICAvLyBSZW1vdmUgYnV0dG9uXG4gICAgICBzZXR0aW5nLmFkZEV4dHJhQnV0dG9uKChidG4pID0+XG4gICAgICAgIGJ0blxuICAgICAgICAgIC5zZXRJY29uKCd0cmFzaCcpXG4gICAgICAgICAgLnNldFRvb2x0aXAoJ1JlbW92ZSBjYXRlZ29yeScpXG4gICAgICAgICAgLm9uQ2xpY2soYXN5bmMgKCkgPT4ge1xuICAgICAgICAgICAgY2F0ZWdvcmllcy5zcGxpY2UoaSwgMSk7XG4gICAgICAgICAgICBhd2FpdCB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICAgICAgICAgIHRoaXMuZGlzcGxheSgpO1xuICAgICAgICAgIH0pXG4gICAgICApO1xuXG4gICAgICAvLyBNaW5pIGJsb2NrIHByZXZpZXcgc2hvd2luZyBiZyArIGZnIGNvbWJpbmF0aW9uXG4gICAgICBjb25zdCBwcmV2aWV3ID0gc2V0dGluZy5jb250cm9sRWwuY3JlYXRlRWwoJ2RpdicsIHsgY2xzOiAnc2UtY2F0ZWdvcnktcHJldmlldycgfSk7XG4gICAgICBjb25zdCB1cGRhdGVQcmV2aWV3ID0gKCkgPT4ge1xuICAgICAgICBwcmV2aWV3LnN0eWxlLnNldFByb3BlcnR5KCctLXNlLXByZXZpZXctYmcnLCBjYXRlZ29yaWVzW2ldLmNvbG9yKTtcbiAgICAgICAgcHJldmlldy5zdHlsZS5zZXRQcm9wZXJ0eSgnLS1zZS1wcmV2aWV3LWJvcmRlcicsIGNhdGVnb3JpZXNbaV0uZmdDb2xvciA/PyAnI2ZmZmZmZicpO1xuICAgICAgfTtcbiAgICAgIHVwZGF0ZVByZXZpZXcoKTtcblxuICAgICAgc2V0dGluZy5zZXROYW1lKCcnKTtcbiAgICAgIHNldHRpbmcuc2V0RGVzYygnJyk7XG4gICAgfVxuICB9XG59XG4iLCAiLyoqXG4gKiBDbGF1ZGVDb2RlQnJpZGdlLnRzIFx1MjAxNCBTb2xlIG93bmVyIG9mIENsYXVkZSBDb2RlIHN1YnByb2Nlc3Nlcy5cbiAqXG4gKiBBbGwgQ2xhdWRlIEkvTyBwYXNzZXMgdGhyb3VnaCB0aGlzIGNsYXNzLiBObyBvdGhlciBtb2R1bGUgc3Bhd25zIHByb2Nlc3Nlcy5cbiAqIFN1cHBvcnRzIG11bHRpcGxlIGNvbmN1cnJlbnQgc3VicHJvY2Vzc2VzLCBlYWNoIHRyYWNrZWQgYnkgYSB1bmlxdWUgdGFza0lkLlxuICpcbiAqIFVzZXMgLS1vdXRwdXQtZm9ybWF0IHN0cmVhbS1qc29uIC0tdmVyYm9zZSBzbyBjYWxsZXJzIGNhbiBvYnNlcnZlIHRoaW5raW5nXG4gKiBhbmQgdGV4dCBjb250ZW50IGFzIGl0IHN0cmVhbXMgaW4uXG4gKlxuICogUHVibGljIEFQSTpcbiAqICAgZGlzcGF0Y2gocHJvbXB0LCBvcHRpb25zPykgIFx1MjE5MiBQcm9taXNlPENsYXVkZVJlc3BvbnNlPlxuICogICBhYm9ydCh0YXNrSWQ/KSAgICAgICAgICAgICAgXHUyMTkyIGtpbGxzIGEgc3BlY2lmaWMgb3IgYWxsIGluLWZsaWdodCBwcm9jZXNzZXNcbiAqICAgaXNSdW5uaW5nICAgICAgICAgICAgICAgICAgIFx1MjE5MiBib29sZWFuICh0cnVlIGlmIGFueSBwcm9jZXNzIGlzIGFjdGl2ZSlcbiAqICAgYWN0aXZlQ291bnQgICAgICAgICAgICAgICAgIFx1MjE5MiBudW1iZXIgb2YgYWN0aXZlIHByb2Nlc3Nlc1xuICogICBzZXRDbGF1ZGVQYXRoKHBhdGgpICAgICAgICAgXHUyMTkyIHVwZGF0ZSBiaW5hcnkgcGF0aCBhZnRlciBzZXR0aW5ncyBjaGFuZ2VcbiAqL1xuXG5pbXBvcnQgeyBzcGF3biwgQ2hpbGRQcm9jZXNzV2l0aG91dE51bGxTdHJlYW1zIH0gZnJvbSAnY2hpbGRfcHJvY2Vzcyc7XG5cbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuLy8gVHlwZXNcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG4vKiogUGVyLW1vZGVsIHRva2VuIHVzYWdlIGJyZWFrZG93biBmcm9tIHRoZSByZXN1bHQgbWVzc2FnZS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgTW9kZWxVc2FnZSB7XG4gIGlucHV0VG9rZW5zOiBudW1iZXI7XG4gIG91dHB1dFRva2VuczogbnVtYmVyO1xuICBjYWNoZVJlYWRJbnB1dFRva2VuczogbnVtYmVyO1xuICBjYWNoZUNyZWF0aW9uSW5wdXRUb2tlbnM6IG51bWJlcjtcbiAgY29zdFVTRDogbnVtYmVyO1xuICBjb250ZXh0V2luZG93OiBudW1iZXI7XG4gIG1heE91dHB1dFRva2VuczogbnVtYmVyO1xufVxuXG4vKiogQWdncmVnYXRlIHRva2VuIHVzYWdlIGZyb20gdGhlIHJlc3VsdCBtZXNzYWdlLiAqL1xuZXhwb3J0IGludGVyZmFjZSBUb2tlblVzYWdlIHtcbiAgaW5wdXRfdG9rZW5zOiBudW1iZXI7XG4gIG91dHB1dF90b2tlbnM6IG51bWJlcjtcbiAgY2FjaGVfY3JlYXRpb25faW5wdXRfdG9rZW5zOiBudW1iZXI7XG4gIGNhY2hlX3JlYWRfaW5wdXRfdG9rZW5zOiBudW1iZXI7XG59XG5cbi8qKiBGaW5hbCByZXN1bHQgb2JqZWN0IFx1MjAxNCB0aGUgbGFzdCBtZXNzYWdlIGluIHRoZSBzdHJlYW0uICovXG5leHBvcnQgaW50ZXJmYWNlIENsYXVkZVJlc3BvbnNlIHtcbiAgdHlwZTogc3RyaW5nOyAgICAgIC8vIFwicmVzdWx0XCJcbiAgc3VidHlwZTogc3RyaW5nOyAgIC8vIFwic3VjY2Vzc1wiIHwgXCJlcnJvcl9kdXJpbmdfZXhlY3V0aW9uXCIgfCBldGMuXG4gIHJlc3VsdDogc3RyaW5nOyAgICAvLyBUaGUgYXNzaXN0YW50J3MgdGV4dCByZXNwb25zZVxuICBzZXNzaW9uX2lkOiBzdHJpbmc7XG4gIGlzX2Vycm9yOiBib29sZWFuO1xuICBjb3N0X3VzZD86IG51bWJlcjtcbiAgdG90YWxfY29zdF91c2Q/OiBudW1iZXI7XG4gIGR1cmF0aW9uX21zPzogbnVtYmVyO1xuICBudW1fdHVybnM/OiBudW1iZXI7XG4gIHVzYWdlPzogVG9rZW5Vc2FnZTtcbiAgbW9kZWxVc2FnZT86IFJlY29yZDxzdHJpbmcsIE1vZGVsVXNhZ2U+O1xufVxuXG4vKiogRXZlbnRzIGVtaXR0ZWQgZHVyaW5nIHN0cmVhbWluZy4gKi9cbmV4cG9ydCB0eXBlIFN0cmVhbUV2ZW50ID1cbiAgfCB7IHR5cGU6ICd0aGlua2luZyc7IGNvbnRlbnQ6IHN0cmluZyB9XG4gIHwgeyB0eXBlOiAndGV4dCc7IGNvbnRlbnQ6IHN0cmluZyB9XG4gIHwgeyB0eXBlOiAndG9vbF91c2UnOyB0b29sOiBzdHJpbmc7IGlucHV0OiBzdHJpbmcgfTtcblxuLyoqIFRvb2wgbmFtZSBcdTIxOTIgZW5hYmxlZCB0b2dnbGUuIFRvb2xzIGFyZSBzY29wZWQgdG8gY3dkIHZpYSByZWxhdGl2ZSBnbG9iLlxuICogIFVzZXMgcmVsYXRpdmUgcGF0aHMgYmVjYXVzZSBhYnNvbHV0ZSBXaW5kb3dzIHBhdGhzIGRvbid0IG1hdGNoIGR1ZSB0byBhXG4gKiAgYmFja3NsYXNoIGdsb2IgYnVnIChnaXRodWIuY29tL2FudGhyb3BpY3MvY2xhdWRlLWNvZGUvaXNzdWVzLzMwNzM2KS4gKi9cbmV4cG9ydCB0eXBlIEVuYWJsZWRUb29scyA9IHsgUmVhZDogYm9vbGVhbjsgV3JpdGU6IGJvb2xlYW47IEVkaXQ6IGJvb2xlYW47IEdyZXA6IGJvb2xlYW47IEdsb2I6IGJvb2xlYW4gfTtcblxuZXhwb3J0IGludGVyZmFjZSBEaXNwYXRjaE9wdGlvbnMge1xuICAvKiogUmVzdW1lIGFuIGV4aXN0aW5nIHNlc3Npb24gYnkgSUQuICovXG4gIHNlc3Npb25JZD86IHN0cmluZztcbiAgLyoqIENhbGxlZCBmb3IgZWFjaCBzdHJlYW1pbmcgZXZlbnQgKHRoaW5raW5nLCB0ZXh0LCB0b29sIHVzZSkuICovXG4gIG9uU3RyZWFtPzogKGV2ZW50OiBTdHJlYW1FdmVudCkgPT4gdm9pZDtcbiAgLyoqIE92ZXJyaWRlIHRoZSB3b3JraW5nIGRpcmVjdG9yeSBmb3IgdGhpcyBkaXNwYXRjaCAoZGVmYXVsdHMgdG8gdmF1bHQgcm9vdCkuICovXG4gIGN3ZD86IHN0cmluZztcbiAgLyoqIFVuaXF1ZSBpZGVudGlmaWVyIGZvciB0aGlzIGRpc3BhdGNoLCB1c2VkIGZvciB0YXJnZXRlZCBhYm9ydC4gQXV0by1nZW5lcmF0ZWQgaWYgb21pdHRlZC4gKi9cbiAgdGFza0lkPzogc3RyaW5nO1xufVxuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIENsYXVkZUNvZGVCcmlkZ2Vcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG5leHBvcnQgY2xhc3MgQ2xhdWRlQ29kZUJyaWRnZSB7XG4gIHByaXZhdGUgY2xhdWRlUGF0aDogc3RyaW5nO1xuICBwcml2YXRlIHZhdWx0UGF0aDogc3RyaW5nO1xuICBwcml2YXRlIGFjdGl2ZVByb2NzOiBNYXA8c3RyaW5nLCBDaGlsZFByb2Nlc3NXaXRob3V0TnVsbFN0cmVhbXM+ID0gbmV3IE1hcCgpO1xuICBwcml2YXRlIGVuYWJsZWRUb29sczogRW5hYmxlZFRvb2xzO1xuICBwcml2YXRlIG5leHRBbm9uSWQgPSAwO1xuXG4gIGNvbnN0cnVjdG9yKGNsYXVkZVBhdGg6IHN0cmluZywgdmF1bHRQYXRoOiBzdHJpbmcsIGVuYWJsZWRUb29scz86IEVuYWJsZWRUb29scykge1xuICAgIHRoaXMuY2xhdWRlUGF0aCA9IGNsYXVkZVBhdGg7XG4gICAgdGhpcy52YXVsdFBhdGggPSB2YXVsdFBhdGg7XG4gICAgdGhpcy5lbmFibGVkVG9vbHMgPSBlbmFibGVkVG9vbHMgPz8geyBSZWFkOiB0cnVlLCBXcml0ZTogdHJ1ZSwgRWRpdDogdHJ1ZSwgR3JlcDogdHJ1ZSwgR2xvYjogdHJ1ZSB9O1xuICB9XG5cbiAgLyoqIFVwZGF0ZSB0aGUgY2xhdWRlIGJpbmFyeSBwYXRoIChjYWxsZWQgd2hlbiBzZXR0aW5ncyBjaGFuZ2UpLiAqL1xuICBzZXRDbGF1ZGVQYXRoKHBhdGg6IHN0cmluZyk6IHZvaWQge1xuICAgIHRoaXMuY2xhdWRlUGF0aCA9IHBhdGg7XG4gIH1cblxuICAvKiogVXBkYXRlIHRoZSBlbmFibGVkIHRvb2xzIHNldCAoY2FsbGVkIHdoZW4gc2V0dGluZ3MgY2hhbmdlKS4gKi9cbiAgc2V0RW5hYmxlZFRvb2xzKHRvb2xzOiBFbmFibGVkVG9vbHMpOiB2b2lkIHtcbiAgICB0aGlzLmVuYWJsZWRUb29scyA9IHsgLi4udG9vbHMgfTtcbiAgfVxuXG4gIC8qKiBXaGV0aGVyIGFueSByZXF1ZXN0IGlzIGN1cnJlbnRseSBpbiBmbGlnaHQuICovXG4gIGdldCBpc1J1bm5pbmcoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuYWN0aXZlUHJvY3Muc2l6ZSA+IDA7XG4gIH1cblxuICAvKiogTnVtYmVyIG9mIGN1cnJlbnRseSBhY3RpdmUgc3VicHJvY2Vzc2VzLiAqL1xuICBnZXQgYWN0aXZlQ291bnQoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5hY3RpdmVQcm9jcy5zaXplO1xuICB9XG5cbiAgLyoqXG4gICAqIERpc3BhdGNoIGEgcHJvbXB0IHRvIENsYXVkZSBDb2RlIGFuZCByZXR1cm4gdGhlIHBhcnNlZCByZXNwb25zZS5cbiAgICpcbiAgICogVXNlcyBzdHJlYW0tanNvbiArIHZlcmJvc2UgdG8gZ2V0IHJlYWwtdGltZSB0aGlua2luZy90ZXh0IGV2ZW50cy5cbiAgICogU3Bhd25zIGNsYXVkZSB3aXRoIHNoZWxsOmZhbHNlIHNvIE5vZGUgaGFuZGxlcyBhcmd1bWVudCBxdW90aW5nIFx1MjAxNCBwcm9tcHRcbiAgICogdGV4dCBjYW4gc2FmZWx5IGNvbnRhaW4gYW55IGNoYXJhY3RlcnMgd2l0aG91dCBlc2NhcGluZy5cbiAgICovXG4gIGRpc3BhdGNoKHByb21wdDogc3RyaW5nLCBvcHRpb25zOiBEaXNwYXRjaE9wdGlvbnMgPSB7fSk6IFByb21pc2U8Q2xhdWRlUmVzcG9uc2U+IHtcbiAgICBjb25zdCB0YXNrSWQgPSBvcHRpb25zLnRhc2tJZCA/PyBgYW5vbi0keysrdGhpcy5uZXh0QW5vbklkfWA7XG5cbiAgICByZXR1cm4gbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgY29uc3QgYXJnczogc3RyaW5nW10gPSBbXG4gICAgICAgICctcCcsIHByb21wdCxcbiAgICAgICAgJy0tb3V0cHV0LWZvcm1hdCcsICdzdHJlYW0tanNvbicsXG4gICAgICAgICctLXZlcmJvc2UnLFxuICAgICAgICAnLS1wZXJtaXNzaW9uLW1vZGUnLCAnZG9udEFzaycsXG4gICAgICAgIC4uLk9iamVjdC5lbnRyaWVzKHRoaXMuZW5hYmxlZFRvb2xzKVxuICAgICAgICAgIC5maWx0ZXIoKFssIGVuYWJsZWRdKSA9PiBlbmFibGVkKVxuICAgICAgICAgIC5tYXAoKFtuYW1lXSkgPT4gYCR7bmFtZX0oLi8qKilgKVxuICAgICAgICAgIC5mbGF0TWFwKHQgPT4gWyctLWFsbG93ZWRUb29scycsIHRdKSxcbiAgICAgIF07XG5cbiAgICAgIGlmIChvcHRpb25zLnNlc3Npb25JZCkge1xuICAgICAgICBhcmdzLnB1c2goJy0tcmVzdW1lJywgb3B0aW9ucy5zZXNzaW9uSWQpO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBwcm9jID0gc3Bhd24odGhpcy5jbGF1ZGVQYXRoLCBhcmdzLCB7XG4gICAgICAgIHNoZWxsOiBmYWxzZSxcbiAgICAgICAgd2luZG93c0hpZGU6IHRydWUsXG4gICAgICAgIHN0ZGlvOiBbJ2lnbm9yZScsICdwaXBlJywgJ3BpcGUnXSxcbiAgICAgICAgY3dkOiBvcHRpb25zLmN3ZCA/PyB0aGlzLnZhdWx0UGF0aCxcbiAgICAgIH0pIGFzIHVua25vd24gYXMgQ2hpbGRQcm9jZXNzV2l0aG91dE51bGxTdHJlYW1zO1xuXG4gICAgICB0aGlzLmFjdGl2ZVByb2NzLnNldCh0YXNrSWQsIHByb2MpO1xuICAgICAgY29uc29sZS5sb2coYFtDbGF1ZGVDb2RlQnJpZGdlXSBTcGF3bmVkIFBJRCAke3Byb2MucGlkfSAodGFzazogJHt0YXNrSWR9KWApO1xuICAgICAgY29uc29sZS5sb2coYFtDbGF1ZGVDb2RlQnJpZGdlXSBhcmdzOmAsIGFyZ3MpO1xuICAgICAgY29uc29sZS5sb2coYFtDbGF1ZGVDb2RlQnJpZGdlXSBjd2Q6YCwgb3B0aW9ucy5jd2QgPz8gdGhpcy52YXVsdFBhdGgpO1xuXG4gICAgICBsZXQgc3RkZXJyID0gJyc7XG4gICAgICBsZXQgcmVzdWx0OiBDbGF1ZGVSZXNwb25zZSB8IG51bGwgPSBudWxsO1xuICAgICAgbGV0IGxpbmVCdWZmZXIgPSAnJztcblxuICAgICAgcHJvYy5zdGRvdXQub24oJ2RhdGEnLCAoY2h1bms6IEJ1ZmZlcikgPT4ge1xuICAgICAgICBsaW5lQnVmZmVyICs9IGNodW5rLnRvU3RyaW5nKCd1dGY4Jyk7XG5cbiAgICAgICAgLy8gUHJvY2VzcyBjb21wbGV0ZSBsaW5lcyAoTkRKU09OIFx1MjAxNCBvbmUgSlNPTiBvYmplY3QgcGVyIGxpbmUpXG4gICAgICAgIGNvbnN0IGxpbmVzID0gbGluZUJ1ZmZlci5zcGxpdCgnXFxuJyk7XG4gICAgICAgIC8vIEtlZXAgdGhlIGxhc3QgKHBvc3NpYmx5IGluY29tcGxldGUpIGZyYWdtZW50IGluIHRoZSBidWZmZXJcbiAgICAgICAgbGluZUJ1ZmZlciA9IGxpbmVzLnBvcCgpID8/ICcnO1xuXG4gICAgICAgIGZvciAoY29uc3QgbGluZSBvZiBsaW5lcykge1xuICAgICAgICAgIGNvbnN0IHRyaW1tZWQgPSBsaW5lLnRyaW0oKTtcbiAgICAgICAgICBpZiAoIXRyaW1tZWQpIGNvbnRpbnVlO1xuXG4gICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGNvbnN0IG1zZyA9IEpTT04ucGFyc2UodHJpbW1lZCk7XG4gICAgICAgICAgICB0aGlzLmhhbmRsZVN0cmVhbU1lc3NhZ2UobXNnLCBvcHRpb25zLm9uU3RyZWFtID8/IG51bGwpO1xuXG4gICAgICAgICAgICBpZiAobXNnLnR5cGUgPT09ICdyZXN1bHQnKSB7XG4gICAgICAgICAgICAgIHJlc3VsdCA9IG1zZyBhcyBDbGF1ZGVSZXNwb25zZTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgIGNvbnNvbGUud2FybignW0NsYXVkZUNvZGVCcmlkZ2VdIFVucGFyc2VhYmxlIHN0cmVhbSBsaW5lOicsIHRyaW1tZWQuc2xpY2UoMCwgMjAwKSk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9KTtcblxuICAgICAgcHJvYy5zdGRlcnIub24oJ2RhdGEnLCAoY2h1bms6IEJ1ZmZlcikgPT4ge1xuICAgICAgICBjb25zdCB0ZXh0ID0gY2h1bmsudG9TdHJpbmcoJ3V0ZjgnKTtcbiAgICAgICAgc3RkZXJyICs9IHRleHQ7XG4gICAgICAgIGNvbnNvbGUud2FybihgW0NsYXVkZUNvZGVCcmlkZ2VdIHN0ZGVyciAoJHt0YXNrSWR9KTpgLCB0ZXh0KTtcbiAgICAgIH0pO1xuXG4gICAgICBwcm9jLm9uKCdjbG9zZScsIChjb2RlOiBudW1iZXIgfCBudWxsKSA9PiB7XG4gICAgICAgIHRoaXMuYWN0aXZlUHJvY3MuZGVsZXRlKHRhc2tJZCk7XG4gICAgICAgIGNvbnNvbGUubG9nKGBbQ2xhdWRlQ29kZUJyaWRnZV0gUHJvY2VzcyAke3Rhc2tJZH0gY2xvc2VkIHdpdGggY29kZSAke2NvZGV9YCk7XG5cbiAgICAgICAgLy8gRmx1c2ggYW55IHJlbWFpbmluZyBkYXRhIGluIHRoZSBsaW5lIGJ1ZmZlclxuICAgICAgICBpZiAobGluZUJ1ZmZlci50cmltKCkpIHtcbiAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgY29uc3QgbXNnID0gSlNPTi5wYXJzZShsaW5lQnVmZmVyLnRyaW0oKSk7XG4gICAgICAgICAgICB0aGlzLmhhbmRsZVN0cmVhbU1lc3NhZ2UobXNnLCBvcHRpb25zLm9uU3RyZWFtID8/IG51bGwpO1xuICAgICAgICAgICAgaWYgKG1zZy50eXBlID09PSAncmVzdWx0Jykge1xuICAgICAgICAgICAgICByZXN1bHQgPSBtc2cgYXMgQ2xhdWRlUmVzcG9uc2U7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgICAvLyBpZ25vcmVcbiAgICAgICAgICB9XG4gICAgICAgIH1cblxuICAgICAgICBpZiAocmVzdWx0KSB7XG4gICAgICAgICAgcmVzb2x2ZShyZXN1bHQpO1xuICAgICAgICAgIHJldHVybjtcbiAgICAgICAgfVxuXG4gICAgICAgIGlmIChjb2RlICE9PSAwKSB7XG4gICAgICAgICAgcmVqZWN0KG5ldyBFcnJvcihcbiAgICAgICAgICAgIHN0ZGVyci50cmltKCkgfHxcbiAgICAgICAgICAgIGBjbGF1ZGUgZXhpdGVkIHdpdGggY29kZSAke2NvZGV9LiBJcyB0aGUgY2xhdWRlIGJpbmFyeSBpbnN0YWxsZWQ/XFxuYCArXG4gICAgICAgICAgICAnQ2hlY2sgU2V0dGluZ3MgXHUyMTkyIFN0b3J5IEVuZ2luZSBcdTIxOTIgQ2xhdWRlIGJpbmFyeSBwYXRoLidcbiAgICAgICAgICApKTtcbiAgICAgICAgICByZXR1cm47XG4gICAgICAgIH1cblxuICAgICAgICByZWplY3QobmV3IEVycm9yKFxuICAgICAgICAgICdDbGF1ZGUgc3RyZWFtIGVuZGVkIHdpdGhvdXQgYSByZXN1bHQgbWVzc2FnZS5cXG4nICtcbiAgICAgICAgICBgc3RkZXJyOiAke3N0ZGVyci5zbGljZSgwLCAzMDApfWBcbiAgICAgICAgKSk7XG4gICAgICB9KTtcblxuICAgICAgcHJvYy5vbignZXJyb3InLCAoZXJyOiBFcnJvcikgPT4ge1xuICAgICAgICB0aGlzLmFjdGl2ZVByb2NzLmRlbGV0ZSh0YXNrSWQpO1xuICAgICAgICByZWplY3QobmV3IEVycm9yKFxuICAgICAgICAgIGBDb3VsZCBub3Qgc3RhcnQgY2xhdWRlOiAke2Vyci5tZXNzYWdlfVxcbmAgK1xuICAgICAgICAgICdDaGVjayBTZXR0aW5ncyBcdTIxOTIgU3RvcnkgRW5naW5lIFx1MjE5MiBDbGF1ZGUgYmluYXJ5IHBhdGguJ1xuICAgICAgICApKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuICB9XG5cbiAgLyoqXG4gICAqIFByb2Nlc3MgYSBzaW5nbGUgc3RyZWFtLWpzb24gbWVzc2FnZSBhbmQgZW1pdCByZWxldmFudCBTdHJlYW1FdmVudHMuXG4gICAqXG4gICAqIHN0cmVhbS1qc29uIGVtaXRzIG1lc3NhZ2VzIHdpdGggYSB0b3AtbGV2ZWwgYHR5cGVgIGZpZWxkLiBUaGUgb25lcyB3ZVxuICAgKiBjYXJlIGFib3V0IGZvciBsaXZlIFVJOlxuICAgKiAgIC0gYXNzaXN0YW50IG1lc3NhZ2VzIHdpdGggY29udGVudCBibG9ja3MgKHRoaW5raW5nLCB0ZXh0KVxuICAgKiAgIC0gdG9vbF91c2UgbWVzc2FnZXNcbiAgICogICAtIHJlc3VsdCAoaGFuZGxlZCBieSBjYWxsZXIpXG4gICAqL1xuICBwcml2YXRlIGhhbmRsZVN0cmVhbU1lc3NhZ2UoXG4gICAgbXNnOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPixcbiAgICBvblN0cmVhbTogKChldmVudDogU3RyZWFtRXZlbnQpID0+IHZvaWQpIHwgbnVsbCxcbiAgKTogdm9pZCB7XG4gICAgaWYgKCFvblN0cmVhbSkgcmV0dXJuO1xuXG4gICAgaWYgKG1zZy50eXBlID09PSAnYXNzaXN0YW50Jykge1xuICAgICAgY29uc3QgbWVzc2FnZSA9IG1zZy5tZXNzYWdlIGFzIFJlY29yZDxzdHJpbmcsIHVua25vd24+IHwgdW5kZWZpbmVkO1xuICAgICAgY29uc3QgY29udGVudCA9IChtZXNzYWdlPy5jb250ZW50ID8/IG1zZy5jb250ZW50KSBhc1xuICAgICAgICBBcnJheTxSZWNvcmQ8c3RyaW5nLCB1bmtub3duPj4gfCB1bmRlZmluZWQ7XG5cbiAgICAgIGlmICghQXJyYXkuaXNBcnJheShjb250ZW50KSkgcmV0dXJuO1xuXG4gICAgICBmb3IgKGNvbnN0IGJsb2NrIG9mIGNvbnRlbnQpIHtcbiAgICAgICAgaWYgKGJsb2NrLnR5cGUgPT09ICd0aGlua2luZycgJiYgdHlwZW9mIGJsb2NrLnRoaW5raW5nID09PSAnc3RyaW5nJykge1xuICAgICAgICAgIG9uU3RyZWFtKHsgdHlwZTogJ3RoaW5raW5nJywgY29udGVudDogYmxvY2sudGhpbmtpbmcgfSk7XG4gICAgICAgIH0gZWxzZSBpZiAoYmxvY2sudHlwZSA9PT0gJ3RleHQnICYmIHR5cGVvZiBibG9jay50ZXh0ID09PSAnc3RyaW5nJykge1xuICAgICAgICAgIG9uU3RyZWFtKHsgdHlwZTogJ3RleHQnLCBjb250ZW50OiBibG9jay50ZXh0IH0pO1xuICAgICAgICB9IGVsc2UgaWYgKGJsb2NrLnR5cGUgPT09ICd0b29sX3VzZScpIHtcbiAgICAgICAgICBvblN0cmVhbSh7XG4gICAgICAgICAgICB0eXBlOiAndG9vbF91c2UnLFxuICAgICAgICAgICAgdG9vbDogU3RyaW5nKGJsb2NrLm5hbWUgPz8gJ3Vua25vd24nKSxcbiAgICAgICAgICAgIGlucHV0OiB0eXBlb2YgYmxvY2suaW5wdXQgPT09ICdzdHJpbmcnXG4gICAgICAgICAgICAgID8gYmxvY2suaW5wdXRcbiAgICAgICAgICAgICAgOiBKU09OLnN0cmluZ2lmeShibG9jay5pbnB1dCA/PyB7fSksXG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvKipcbiAgICogQWJvcnQgaW4tZmxpZ2h0IHJlcXVlc3QocykuXG4gICAqIElmIHRhc2tJZCBpcyBwcm92aWRlZCwga2lsbHMgb25seSB0aGF0IHByb2Nlc3MuXG4gICAqIElmIG9taXR0ZWQsIGtpbGxzIGFsbCBhY3RpdmUgcHJvY2Vzc2VzLlxuICAgKi9cbiAgYWJvcnQodGFza0lkPzogc3RyaW5nKTogdm9pZCB7XG4gICAgaWYgKHRhc2tJZCkge1xuICAgICAgY29uc3QgcHJvYyA9IHRoaXMuYWN0aXZlUHJvY3MuZ2V0KHRhc2tJZCk7XG4gICAgICBpZiAocHJvYykge1xuICAgICAgICBwcm9jLmtpbGwoKTtcbiAgICAgICAgdGhpcy5hY3RpdmVQcm9jcy5kZWxldGUodGFza0lkKTtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgZm9yIChjb25zdCBbaWQsIHByb2NdIG9mIHRoaXMuYWN0aXZlUHJvY3MpIHtcbiAgICAgICAgcHJvYy5raWxsKCk7XG4gICAgICAgIHRoaXMuYWN0aXZlUHJvY3MuZGVsZXRlKGlkKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cbn1cbiIsICIvKipcbiAqIFRhc2tRdWV1ZS50cyBcdTIwMTQgUHJpb3JpdHktYmFzZWQgYXN5bmMgam9iIHF1ZXVlIGFuZCByZXNwb25zZSByb3V0aW5nLlxuICpcbiAqIEFsbCBtb2R1bGVzIHN1Ym1pdCB3b3JrIHRocm91Z2ggVGFza1F1ZXVlIHJhdGhlciB0aGFuIGNhbGxpbmdcbiAqIENsYXVkZUNvZGVCcmlkZ2UgZGlyZWN0bHkuIFRoZSBxdWV1ZSBtYW5hZ2VzIGNvbmN1cnJlbmN5IHVwIHRvIGFcbiAqIGNvbmZpZ3VyYWJsZSBsaW1pdCBhbmQgc2NoZWR1bGVzIHRhc2tzIGJ5IHByaW9yaXR5LlxuICpcbiAqIFB1YmxpYyBBUEk6XG4gKiAgIHN1Ym1pdChwcm9tcHQsIG9wdGlvbnM/KSAgXHUyMTkyIFRhc2tIYW5kbGUgKHdpdGggcHJvbWlzZSwgYWJvcnQsIGlkKVxuICogICBhYm9ydEFsbCgpICAgICAgICAgICAgICAgIFx1MjE5MiBraWxscyBhbGwgcGVuZGluZyBhbmQgYWN0aXZlIHRhc2tzXG4gKiAgIGFjdGl2ZUNvdW50ICAgICAgICAgICAgICAgXHUyMTkyIG51bWJlciBvZiBydW5uaW5nIHRhc2tzXG4gKiAgIHBlbmRpbmdDb3VudCAgICAgICAgICAgICAgXHUyMTkyIG51bWJlciBvZiBxdWV1ZWQgdGFza3NcbiAqL1xuXG5pbXBvcnQgdHlwZSB7IENsYXVkZUNvZGVCcmlkZ2UsIENsYXVkZVJlc3BvbnNlLCBEaXNwYXRjaE9wdGlvbnMgfSBmcm9tICcuL0NsYXVkZUNvZGVCcmlkZ2UnO1xuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIFR5cGVzXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuLyoqIFRhc2sgcHJpb3JpdHkgXHUyMDE0IGxvd2VyIG51bWVyaWMgdmFsdWUgPSBoaWdoZXIgcHJpb3JpdHkuICovXG5leHBvcnQgZW51bSBQcmlvcml0eSB7XG4gIENyaXRpY2FsICAgPSAwLFxuICBIaWdoICAgICAgID0gMSxcbiAgTm9ybWFsICAgICA9IDIsXG4gIExvdyAgICAgICAgPSAzLFxuICBCYWNrZ3JvdW5kID0gNCxcbn1cblxuLyoqIE9wdGlvbnMgZm9yIHN1Ym1pdHRpbmcgYSB0YXNrLCBleHRlbmRpbmcgRGlzcGF0Y2hPcHRpb25zIHdpdGggcHJpb3JpdHkuICovXG5leHBvcnQgaW50ZXJmYWNlIFRhc2tPcHRpb25zIGV4dGVuZHMgRGlzcGF0Y2hPcHRpb25zIHtcbiAgcHJpb3JpdHk/OiBQcmlvcml0eTtcbn1cblxuLyoqIEhhbmRsZSByZXR1cm5lZCBieSBzdWJtaXQoKSBcdTIwMTQgbGV0cyBjYWxsZXJzIGF3YWl0IG9yIGFib3J0IHRoZWlyIHRhc2suICovXG5leHBvcnQgaW50ZXJmYWNlIFRhc2tIYW5kbGUge1xuICByZWFkb25seSBpZDogc3RyaW5nO1xuICByZWFkb25seSBwcm9taXNlOiBQcm9taXNlPENsYXVkZVJlc3BvbnNlPjtcbiAgYWJvcnQoKTogdm9pZDtcbn1cblxuLyoqIEVycm9yIHRocm93biB3aGVuIGEgdGFzayBpcyBhYm9ydGVkIChwcmVlbXB0ZWQgb3IgZXhwbGljaXRseSBjYW5jZWxsZWQpLiAqL1xuZXhwb3J0IGNsYXNzIFRhc2tBYm9ydEVycm9yIGV4dGVuZHMgRXJyb3Ige1xuICBjb25zdHJ1Y3Rvcih0YXNrSWQ6IHN0cmluZykge1xuICAgIHN1cGVyKGBUYXNrICR7dGFza0lkfSB3YXMgYWJvcnRlZGApO1xuICAgIHRoaXMubmFtZSA9ICdUYXNrQWJvcnRFcnJvcic7XG4gIH1cbn1cblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBJbnRlcm5hbCB0eXBlc1xuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG5cbmludGVyZmFjZSBRdWV1ZWRUYXNrIHtcbiAgaWQ6ICAgICAgIHN0cmluZztcbiAgcHJvbXB0OiAgIHN0cmluZztcbiAgb3B0aW9uczogIERpc3BhdGNoT3B0aW9ucztcbiAgcHJpb3JpdHk6IFByaW9yaXR5O1xuICByZXNvbHZlOiAgKHZhbHVlOiBDbGF1ZGVSZXNwb25zZSkgPT4gdm9pZDtcbiAgcmVqZWN0OiAgIChyZWFzb246IEVycm9yKSA9PiB2b2lkO1xuICBhYm9ydGVkOiAgYm9vbGVhbjtcbn1cblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBUYXNrUXVldWVcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG5leHBvcnQgY2xhc3MgVGFza1F1ZXVlIHtcbiAgcHJpdmF0ZSBicmlkZ2U6IENsYXVkZUNvZGVCcmlkZ2U7XG4gIHByaXZhdGUgZ2V0TWF4Q29uY3VycmVudDogKCkgPT4gbnVtYmVyO1xuICBwcml2YXRlIG5leHRJZCA9IDA7XG5cbiAgLyoqIFRhc2tzIHdhaXRpbmcgdG8gYmUgZGlzcGF0Y2hlZCwga2VwdCBzb3J0ZWQgYnkgcHJpb3JpdHkgKGxvd2VzdCB2YWx1ZSBmaXJzdCkuICovXG4gIHByaXZhdGUgcGVuZGluZzogUXVldWVkVGFza1tdID0gW107XG5cbiAgLyoqIFRhc2tzIGN1cnJlbnRseSBydW5uaW5nIGluIHRoZSBicmlkZ2UsIGtleWVkIGJ5IHRhc2sgSUQuICovXG4gIHByaXZhdGUgYWN0aXZlOiBNYXA8c3RyaW5nLCB7IHRhc2s6IFF1ZXVlZFRhc2s7IHByaW9yaXR5OiBQcmlvcml0eSB9PiA9IG5ldyBNYXAoKTtcblxuICBjb25zdHJ1Y3RvcihicmlkZ2U6IENsYXVkZUNvZGVCcmlkZ2UsIGdldE1heENvbmN1cnJlbnQ6ICgpID0+IG51bWJlcikge1xuICAgIHRoaXMuYnJpZGdlID0gYnJpZGdlO1xuICAgIHRoaXMuZ2V0TWF4Q29uY3VycmVudCA9IGdldE1heENvbmN1cnJlbnQ7XG4gIH1cblxuICAvKiogTnVtYmVyIG9mIGN1cnJlbnRseSBydW5uaW5nIHRhc2tzLiAqL1xuICBnZXQgYWN0aXZlQ291bnQoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5hY3RpdmUuc2l6ZTtcbiAgfVxuXG4gIC8qKiBOdW1iZXIgb2YgcXVldWVkIGJ1dCBub3QgeWV0IHN0YXJ0ZWQgdGFza3MuICovXG4gIGdldCBwZW5kaW5nQ291bnQoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5wZW5kaW5nLmxlbmd0aDtcbiAgfVxuXG4gIC8qKlxuICAgKiBTdWJtaXQgYSB0YXNrIHRvIHRoZSBxdWV1ZS4gUmV0dXJucyBhIFRhc2tIYW5kbGUgc28gdGhlIGNhbGxlciBjYW5cbiAgICogYXdhaXQgdGhlIHJlc3VsdCBvciBhYm9ydCB0aGUgdGFzay5cbiAgICovXG4gIHN1Ym1pdChwcm9tcHQ6IHN0cmluZywgb3B0aW9uczogVGFza09wdGlvbnMgPSB7fSk6IFRhc2tIYW5kbGUge1xuICAgIGNvbnN0IGlkID0gYHRhc2stJHsrK3RoaXMubmV4dElkfWA7XG4gICAgY29uc3QgcHJpb3JpdHkgPSBvcHRpb25zLnByaW9yaXR5ID8/IFByaW9yaXR5Lk5vcm1hbDtcblxuICAgIC8vIFN0cmlwIHByaW9yaXR5IGZyb20gdGhlIG9wdGlvbnMgcGFzc2VkIHRvIGJyaWRnZS5kaXNwYXRjaFxuICAgIGNvbnN0IHsgcHJpb3JpdHk6IF8sIC4uLmRpc3BhdGNoT3B0aW9ucyB9ID0gb3B0aW9ucztcblxuICAgIGxldCByZXNvbHZlITogKHZhbHVlOiBDbGF1ZGVSZXNwb25zZSkgPT4gdm9pZDtcbiAgICBsZXQgcmVqZWN0ITogKHJlYXNvbjogRXJyb3IpID0+IHZvaWQ7XG5cbiAgICBjb25zdCBwcm9taXNlID0gbmV3IFByb21pc2U8Q2xhdWRlUmVzcG9uc2U+KChyZXMsIHJlaikgPT4ge1xuICAgICAgcmVzb2x2ZSA9IHJlcztcbiAgICAgIHJlamVjdCA9IHJlajtcbiAgICB9KTtcblxuICAgIGNvbnN0IHRhc2s6IFF1ZXVlZFRhc2sgPSB7XG4gICAgICBpZCxcbiAgICAgIHByb21wdCxcbiAgICAgIG9wdGlvbnM6IGRpc3BhdGNoT3B0aW9ucyxcbiAgICAgIHByaW9yaXR5LFxuICAgICAgcmVzb2x2ZSxcbiAgICAgIHJlamVjdCxcbiAgICAgIGFib3J0ZWQ6IGZhbHNlLFxuICAgIH07XG5cbiAgICAvLyBJbnNlcnQgaW50byBwZW5kaW5nIHF1ZXVlIHNvcnRlZCBieSBwcmlvcml0eSAoc3RhYmxlOiBhcHBlbmQgYW1vbmcgZXF1YWxzKS5cbiAgICBjb25zdCBpbnNlcnRJZHggPSB0aGlzLnBlbmRpbmcuZmluZEluZGV4KHQgPT4gdC5wcmlvcml0eSA+IHByaW9yaXR5KTtcbiAgICBpZiAoaW5zZXJ0SWR4ID09PSAtMSkge1xuICAgICAgdGhpcy5wZW5kaW5nLnB1c2godGFzayk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMucGVuZGluZy5zcGxpY2UoaW5zZXJ0SWR4LCAwLCB0YXNrKTtcbiAgICB9XG5cbiAgICB0aGlzLmRyYWluKCk7XG5cbiAgICByZXR1cm4ge1xuICAgICAgaWQsXG4gICAgICBwcm9taXNlLFxuICAgICAgYWJvcnQ6ICgpID0+IHRoaXMuYWJvcnQoaWQpLFxuICAgIH07XG4gIH1cblxuICAvKiogQWJvcnQgYSBzcGVjaWZpYyB0YXNrIGJ5IElEIChwZW5kaW5nIG9yIGFjdGl2ZSkuICovXG4gIGFib3J0KHRhc2tJZDogc3RyaW5nKTogdm9pZCB7XG4gICAgLy8gQ2hlY2sgcGVuZGluZyBxdWV1ZSBmaXJzdFxuICAgIGNvbnN0IHBlbmRpbmdJZHggPSB0aGlzLnBlbmRpbmcuZmluZEluZGV4KHQgPT4gdC5pZCA9PT0gdGFza0lkKTtcbiAgICBpZiAocGVuZGluZ0lkeCAhPT0gLTEpIHtcbiAgICAgIGNvbnN0IHRhc2sgPSB0aGlzLnBlbmRpbmcuc3BsaWNlKHBlbmRpbmdJZHgsIDEpWzBdO1xuICAgICAgdGFzay5hYm9ydGVkID0gdHJ1ZTtcbiAgICAgIHRhc2sucmVqZWN0KG5ldyBUYXNrQWJvcnRFcnJvcih0YXNrSWQpKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBDaGVjayBhY3RpdmUgdGFza3NcbiAgICBjb25zdCBlbnRyeSA9IHRoaXMuYWN0aXZlLmdldCh0YXNrSWQpO1xuICAgIGlmIChlbnRyeSkge1xuICAgICAgZW50cnkudGFzay5hYm9ydGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMuYnJpZGdlLmFib3J0KHRhc2tJZCk7XG4gICAgICB0aGlzLmFjdGl2ZS5kZWxldGUodGFza0lkKTtcbiAgICAgIGVudHJ5LnRhc2sucmVqZWN0KG5ldyBUYXNrQWJvcnRFcnJvcih0YXNrSWQpKTtcbiAgICAgIC8vIERyYWluIHRvIGZpbGwgdGhlIGZyZWVkIHNsb3RcbiAgICAgIHRoaXMuZHJhaW4oKTtcbiAgICB9XG4gIH1cblxuICAvKiogQWJvcnQgYWxsIHBlbmRpbmcgYW5kIGFjdGl2ZSB0YXNrcy4gVXNlZCBkdXJpbmcgcGx1Z2luIHVubG9hZC4gKi9cbiAgYWJvcnRBbGwoKTogdm9pZCB7XG4gICAgLy8gQWJvcnQgYWxsIHBlbmRpbmdcbiAgICBmb3IgKGNvbnN0IHRhc2sgb2YgdGhpcy5wZW5kaW5nKSB7XG4gICAgICB0YXNrLmFib3J0ZWQgPSB0cnVlO1xuICAgICAgdGFzay5yZWplY3QobmV3IFRhc2tBYm9ydEVycm9yKHRhc2suaWQpKTtcbiAgICB9XG4gICAgdGhpcy5wZW5kaW5nID0gW107XG5cbiAgICAvLyBBYm9ydCBhbGwgYWN0aXZlXG4gICAgZm9yIChjb25zdCBbdGFza0lkLCBlbnRyeV0gb2YgdGhpcy5hY3RpdmUpIHtcbiAgICAgIGVudHJ5LnRhc2suYWJvcnRlZCA9IHRydWU7XG4gICAgICBlbnRyeS50YXNrLnJlamVjdChuZXcgVGFza0Fib3J0RXJyb3IodGFza0lkKSk7XG4gICAgfVxuICAgIHRoaXMuYWN0aXZlLmNsZWFyKCk7XG4gICAgdGhpcy5icmlkZ2UuYWJvcnQoKTsgLy8gS2lsbCBhbGwgYnJpZGdlIHByb2Nlc3Nlc1xuICB9XG5cbiAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuICAvLyBTY2hlZHVsZXJcbiAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG4gIC8qKlxuICAgKiBBdHRlbXB0IHRvIHN0YXJ0IHBlbmRpbmcgdGFza3MgdXAgdG8gdGhlIGNvbmN1cnJlbmN5IGxpbWl0LlxuICAgKiBBbHNvIGhhbmRsZXMgcHJlZW1wdGlvbjogaWYgYSBoaWdoZXItcHJpb3JpdHkgdGFzayBpcyB3YWl0aW5nIGFuZCBhbGxcbiAgICogc2xvdHMgYXJlIGZ1bGwsIGFib3J0IHRoZSBsb3dlc3QtcHJpb3JpdHkgYWN0aXZlIHRhc2suXG4gICAqL1xuICBwcml2YXRlIGRyYWluKCk6IHZvaWQge1xuICAgIC8vIFJlbW92ZSBhbnkgYWJvcnRlZCB0YXNrcyB0aGF0IG1pZ2h0IHN0aWxsIGJlIGluIHRoZSBwZW5kaW5nIHF1ZXVlXG4gICAgdGhpcy5wZW5kaW5nID0gdGhpcy5wZW5kaW5nLmZpbHRlcih0ID0+ICF0LmFib3J0ZWQpO1xuXG4gICAgY29uc3QgbWF4ID0gdGhpcy5nZXRNYXhDb25jdXJyZW50KCk7XG5cbiAgICAvLyBTdGFydCB0YXNrcyB3aGlsZSBzbG90cyBhcmUgYXZhaWxhYmxlXG4gICAgd2hpbGUgKHRoaXMuYWN0aXZlLnNpemUgPCBtYXggJiYgdGhpcy5wZW5kaW5nLmxlbmd0aCA+IDApIHtcbiAgICAgIGNvbnN0IHRhc2sgPSB0aGlzLnBlbmRpbmcuc2hpZnQoKSE7XG4gICAgICB0aGlzLnN0YXJ0VGFzayh0YXNrKTtcbiAgICB9XG5cbiAgICAvLyBQcmVlbXB0aW9uOiBpZiB0aGUgaGlnaGVzdC1wcmlvcml0eSBwZW5kaW5nIHRhc2sgaXMgbW9yZSBpbXBvcnRhbnRcbiAgICAvLyB0aGFuIHRoZSBsb3dlc3QtcHJpb3JpdHkgYWN0aXZlIHRhc2ssIHByZWVtcHQuXG4gICAgaWYgKHRoaXMucGVuZGluZy5sZW5ndGggPiAwICYmIHRoaXMuYWN0aXZlLnNpemUgPj0gbWF4KSB7XG4gICAgICBjb25zdCBoaWdoZXN0UGVuZGluZyA9IHRoaXMucGVuZGluZ1swXTsgLy8gc29ydGVkLCBzbyBpbmRleCAwIGlzIGhpZ2hlc3QgcHJpb3JpdHlcbiAgICAgIGNvbnN0IGxvd2VzdEFjdGl2ZSA9IHRoaXMuZmluZExvd2VzdFByaW9yaXR5QWN0aXZlKCk7XG5cbiAgICAgIGlmIChsb3dlc3RBY3RpdmUgJiYgaGlnaGVzdFBlbmRpbmcucHJpb3JpdHkgPCBsb3dlc3RBY3RpdmUucHJpb3JpdHkpIHtcbiAgICAgICAgLy8gUHJlZW1wdCB0aGUgbG93ZXN0LXByaW9yaXR5IGFjdGl2ZSB0YXNrXG4gICAgICAgIGNvbnNvbGUubG9nKFxuICAgICAgICAgIGBbVGFza1F1ZXVlXSBQcmVlbXB0aW5nICR7bG93ZXN0QWN0aXZlLnRhc2suaWR9IChwcmlvcml0eSAke2xvd2VzdEFjdGl2ZS5wcmlvcml0eX0pIGAgK1xuICAgICAgICAgIGBmb3IgJHtoaWdoZXN0UGVuZGluZy5pZH0gKHByaW9yaXR5ICR7aGlnaGVzdFBlbmRpbmcucHJpb3JpdHl9KWBcbiAgICAgICAgKTtcbiAgICAgICAgdGhpcy5hYm9ydChsb3dlc3RBY3RpdmUudGFzay5pZCk7XG4gICAgICAgIC8vIGFib3J0KCkgY2FsbHMgZHJhaW4oKSByZWN1cnNpdmVseSwgd2hpY2ggd2lsbCBzdGFydCB0aGUgcGVuZGluZyB0YXNrXG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgLyoqIFN0YXJ0IGEgc2luZ2xlIHRhc2sgYnkgZGlzcGF0Y2hpbmcgaXQgdG8gdGhlIGJyaWRnZS4gKi9cbiAgcHJpdmF0ZSBzdGFydFRhc2sodGFzazogUXVldWVkVGFzayk6IHZvaWQge1xuICAgIGlmICh0YXNrLmFib3J0ZWQpIHJldHVybjtcblxuICAgIHRoaXMuYWN0aXZlLnNldCh0YXNrLmlkLCB7IHRhc2ssIHByaW9yaXR5OiB0YXNrLnByaW9yaXR5IH0pO1xuXG4gICAgdGhpcy5icmlkZ2VcbiAgICAgIC5kaXNwYXRjaCh0YXNrLnByb21wdCwgeyAuLi50YXNrLm9wdGlvbnMsIHRhc2tJZDogdGFzay5pZCB9KVxuICAgICAgLnRoZW4oKHJlc3BvbnNlKSA9PiB7XG4gICAgICAgIGlmICghdGFzay5hYm9ydGVkKSB7XG4gICAgICAgICAgdGFzay5yZXNvbHZlKHJlc3BvbnNlKTtcbiAgICAgICAgfVxuICAgICAgfSlcbiAgICAgIC5jYXRjaCgoZXJyOiBFcnJvcikgPT4ge1xuICAgICAgICBpZiAoIXRhc2suYWJvcnRlZCkge1xuICAgICAgICAgIHRhc2sucmVqZWN0KGVycik7XG4gICAgICAgIH1cbiAgICAgIH0pXG4gICAgICAuZmluYWxseSgoKSA9PiB7XG4gICAgICAgIHRoaXMuYWN0aXZlLmRlbGV0ZSh0YXNrLmlkKTtcbiAgICAgICAgdGhpcy5kcmFpbigpO1xuICAgICAgfSk7XG4gIH1cblxuICAvKiogRmluZCB0aGUgYWN0aXZlIHRhc2sgd2l0aCB0aGUgaGlnaGVzdCBwcmlvcml0eSB2YWx1ZSAoPSBsb3dlc3QgaW1wb3J0YW5jZSkuICovXG4gIHByaXZhdGUgZmluZExvd2VzdFByaW9yaXR5QWN0aXZlKCk6IHsgdGFzazogUXVldWVkVGFzazsgcHJpb3JpdHk6IFByaW9yaXR5IH0gfCBudWxsIHtcbiAgICBsZXQgbG93ZXN0OiB7IHRhc2s6IFF1ZXVlZFRhc2s7IHByaW9yaXR5OiBQcmlvcml0eSB9IHwgbnVsbCA9IG51bGw7XG4gICAgZm9yIChjb25zdCBlbnRyeSBvZiB0aGlzLmFjdGl2ZS52YWx1ZXMoKSkge1xuICAgICAgaWYgKCFsb3dlc3QgfHwgZW50cnkucHJpb3JpdHkgPiBsb3dlc3QucHJpb3JpdHkpIHtcbiAgICAgICAgbG93ZXN0ID0gZW50cnk7XG4gICAgICB9XG4gICAgfVxuICAgIHJldHVybiBsb3dlc3Q7XG4gIH1cbn1cbiIsICIvKipcbiAqIENoYXRQYW5lbC50cyBcdTIwMTQgVGhlIHBlcnNpc3RlbnQgc2lkZWJhciBjaGF0IHBhbmVsLlxuICpcbiAqIExheW91dDpcbiAqICAgXHUyNTBDXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTJDXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTJDXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTEwXG4gKiAgIFx1MjUwMiAgIFZlcnNpb24gYmFyICAgIFx1MjUwMiAgICAgXHUyNTAyICAgICAgICAgICAgICAgIFx1MjUwMlxuICogICBcdTI1MUNcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MjQgVEFCIFx1MjUwMiAgICAgICAgICAgICAgICBcdTI1MDJcbiAqICAgXHUyNTAyICAgSW5mbyBiYXIgICAgICAgXHUyNTAyIEJBUiBcdTI1MDIgICBDYXJkcyBwYW5lICAgXHUyNTAyXG4gKiAgIFx1MjUxQ1x1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUwMFx1MjUyNCAgKyAgXHUyNTAyICAgKHNlc3Npb25zLCAgIFx1MjUwMlxuICogICBcdTI1MDIgICAgICAgICAgICAgICAgICBcdTI1MDIgdG9nIFx1MjUwMiAgICBjb250ZXh0KSAgICBcdTI1MDJcbiAqICAgXHUyNTAyICAgQ2hhdCBhcmVhICAgICAgXHUyNTAyIGdsZSBcdTI1MDIgICAgICAgICAgICAgICAgXHUyNTAyXG4gKiAgIFx1MjUwMiAgIChtZXNzYWdlcykgICAgIFx1MjUwMiAgICAgXHUyNTAyICAgICAgICAgICAgICAgIFx1MjUwMlxuICogICBcdTI1MDIgICAgICAgICAgICAgICAgICBcdTI1MDIgICAgIFx1MjUwMiAgICAgICAgICAgICAgICBcdTI1MDJcbiAqICAgXHUyNTFDXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTAwXHUyNTI0ICAgICBcdTI1MDIgICAgICAgICAgICAgICAgXHUyNTAyXG4gKiAgIFx1MjUwMiAgIElucHV0IHJvdyAgICAgIFx1MjUwMiAgICAgXHUyNTAyICAgICAgICAgICAgICAgIFx1MjUwMlxuICogICBcdTI1MTRcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MzRcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MzRcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MDBcdTI1MThcbiAqXG4gKiBUaGUgdmVydGljYWwgdGFiIGJhciBzaXRzIGJldHdlZW4gdGhlIGNoYXQgYW5kIHRoZSBjYXJkcyBwYW5lLlxuICogSXQgY29udHJvbHMgd2hhdCBhcHBlYXJzIGluIHRoZSBjYXJkcyBwYW5lIGFuZCBpbmNsdWRlcyBhXG4gKiBjb2xsYXBzZS9leHBhbmQgdG9nZ2xlLiBUaGUgY2FyZHMgcGFuZSBpcyByZXNpemFibGUgdmlhIGRyYWcuXG4gKi9cblxuaW1wb3J0IHsgSXRlbVZpZXcsIFdvcmtzcGFjZUxlYWYsIE5vdGljZSwgTWFya2Rvd25SZW5kZXJlciwgc2V0SWNvbiwgTWVudSB9IGZyb20gJ29ic2lkaWFuJztcbmltcG9ydCB0eXBlIENsYXVkZUNvZGVQbHVnaW4gZnJvbSAnLi4vbWFpbic7XG5pbXBvcnQgdHlwZSB7IENsYXVkZVJlc3BvbnNlLCBTdHJlYW1FdmVudCB9IGZyb20gJy4uL2NvcmUvQ2xhdWRlQ29kZUJyaWRnZSc7XG5pbXBvcnQgeyBUYXNrUXVldWUsIHR5cGUgVGFza0hhbmRsZSwgUHJpb3JpdHksIFRhc2tBYm9ydEVycm9yIH0gZnJvbSAnLi4vY29yZS9UYXNrUXVldWUnO1xuaW1wb3J0IHsgU2Vzc2lvblN0b3JlLCBDaGF0U2Vzc2lvbiwgQ29udGV4dFVzYWdlIH0gZnJvbSAnLi9TZXNzaW9uU3RvcmUnO1xuaW1wb3J0IHsgc3VtbWFyaXplU2Vzc2lvblByb21wdCB9IGZyb20gJy4uL3Byb21wdHMnO1xuXG5leHBvcnQgY29uc3QgVklFV19UWVBFX0NIQVQgPSAnc3RvcnktZW5naW5lLWNoYXQnO1xuXG4vLyBUYWIgZGVmaW5pdGlvbnMgZm9yIHRoZSB2ZXJ0aWNhbCB0YWIgYmFyXG5pbnRlcmZhY2UgVGFiRGVmIHtcbiAgaWQ6IHN0cmluZztcbiAgaWNvbjogc3RyaW5nO1xuICB0b29sdGlwOiBzdHJpbmc7XG59XG5cbmNvbnN0IFRBQlM6IFRhYkRlZltdID0gW1xuICB7IGlkOiAnc2Vzc2lvbnMnLCBpY29uOiAnbWVzc2FnZXMtc3F1YXJlJywgdG9vbHRpcDogJ0NoYXQgU2Vzc2lvbnMnIH0sXG4gIC8vIEZ1dHVyZSB0YWJzOiBjb250ZXh0IGNhcmRzLCBjaGFyYWN0ZXJzLCB3b3JsZCwgZXRjLlxuXTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBDaGF0UGFuZWxcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG5leHBvcnQgY2xhc3MgQ2hhdFBhbmVsIGV4dGVuZHMgSXRlbVZpZXcge1xuICBwcml2YXRlIHBsdWdpbjogQ2xhdWRlQ29kZVBsdWdpbjtcbiAgcHJpdmF0ZSB0YXNrUXVldWU6IFRhc2tRdWV1ZTtcbiAgc2Vzc2lvblN0b3JlOiBTZXNzaW9uU3RvcmU7XG5cbiAgLy8gQ3VycmVudCBhY3RpdmUgc2Vzc2lvbiBzdGF0ZVxuICBwcml2YXRlIGFjdGl2ZVNlc3Npb246IENoYXRTZXNzaW9uIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgaXNSdW5uaW5nID0gZmFsc2U7XG5cbiAgLyoqIFJ1bm5pbmcgdGFza3Mga2V5ZWQgYnkgc2Vzc2lvbiBJRCBcdTIwMTQgbGV0cyBiYWNrZ3JvdW5kIHRhc2tzIGNvbXBsZXRlIGFmdGVyIHNlc3Npb24gc3dpdGNoLiAqL1xuICBwcml2YXRlIHJ1bm5pbmdUYXNrczogTWFwPHN0cmluZywgVGFza0hhbmRsZT4gPSBuZXcgTWFwKCk7XG5cbiAgLyoqXG4gICAqIE1vbm90b25pY2FsbHkgaW5jcmVhc2luZyBjb3VudGVyLCBidW1wZWQgb24gZXZlcnkgc2Vzc2lvbiBzd2l0Y2guXG4gICAqIHNlbmRNZXNzYWdlIGNhcHR1cmVzIHRoZSBjdXJyZW50IHZhbHVlOyBpZiBpdCBjaGFuZ2VzIG1pZC1mbGlnaHQgdGhlXG4gICAqIFVJIHVwZGF0ZSBpcyBza2lwcGVkICh0aGUgdXNlciBzd2l0Y2hlZCBhd2F5KS5cbiAgICovXG4gIHByaXZhdGUgdmlld0Vwb2NoID0gMDtcblxuICAvLyBET00gcmVmc1xuICBwcml2YXRlIG91dHB1dEVsITogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgaW5wdXRFbCE6IEhUTUxUZXh0QXJlYUVsZW1lbnQ7XG4gIHByaXZhdGUgc2VuZEJ0biE6IEhUTUxCdXR0b25FbGVtZW50O1xuICBwcml2YXRlIHNlc3Npb25MYWJlbCE6IEhUTUxTcGFuRWxlbWVudDtcbiAgcHJpdmF0ZSBmb2xkZXJMYWJlbCE6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGNhcmRzUGFuZUVsITogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgY2FyZHNDb250ZW50RWwhOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSB0YWJCYXJFbCE6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFjdGl2ZVRhYklkOiBzdHJpbmcgPSAnc2Vzc2lvbnMnO1xuXG4gIC8qKiBJbnRlcnZhbCB0aGF0IHJlZnJlc2hlcyByZWxhdGl2ZSB0aW1lc3RhbXBzIG9uIHNlc3Npb24gY2FyZHMuICovXG4gIHByaXZhdGUgcmVmcmVzaFRpbWVyOiBSZXR1cm5UeXBlPHR5cGVvZiBzZXRJbnRlcnZhbD4gfCBudWxsID0gbnVsbDtcblxuICBjb25zdHJ1Y3RvcihsZWFmOiBXb3Jrc3BhY2VMZWFmLCBwbHVnaW46IENsYXVkZUNvZGVQbHVnaW4sIHRhc2tRdWV1ZTogVGFza1F1ZXVlKSB7XG4gICAgc3VwZXIobGVhZik7XG4gICAgdGhpcy5wbHVnaW4gPSBwbHVnaW47XG4gICAgdGhpcy50YXNrUXVldWUgPSB0YXNrUXVldWU7XG4gICAgdGhpcy5zZXNzaW9uU3RvcmUgPSBuZXcgU2Vzc2lvblN0b3JlKHBsdWdpbik7XG4gIH1cblxuICBnZXRWaWV3VHlwZSgpOiBzdHJpbmcgeyByZXR1cm4gVklFV19UWVBFX0NIQVQ7IH1cbiAgZ2V0RGlzcGxheVRleHQoKTogc3RyaW5nIHsgcmV0dXJuICdTdG9yeSBFbmdpbmUnOyB9XG4gIGdldEljb24oKTogc3RyaW5nIHsgcmV0dXJuICdib3QnOyB9XG5cbiAgLy8gLS0tIExpZmVjeWNsZSAtLS1cblxuICBhc3luYyBvbk9wZW4oKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgY29uc3QgY29udGFpbmVyID0gdGhpcy5jb250YWluZXJFbC5jaGlsZHJlblsxXSBhcyBIVE1MRWxlbWVudDtcbiAgICBjb250YWluZXIuZW1wdHkoKTtcbiAgICBjb250YWluZXIuYWRkQ2xhc3MoJ3NlLXJvb3QnKTtcblxuICAgIGF3YWl0IHRoaXMuc2Vzc2lvblN0b3JlLmxvYWQoKTtcbiAgICB0aGlzLmJ1aWxkVUkoY29udGFpbmVyKTtcblxuICAgIC8vIFJlc3RvcmUgYWN0aXZlIHNlc3Npb24gaWYgb25lIHdhcyBzYXZlZFxuICAgIGNvbnN0IGFjdGl2ZUlkID0gdGhpcy5zZXNzaW9uU3RvcmUuZ2V0QWN0aXZlU2Vzc2lvbklkKCk7XG4gICAgaWYgKGFjdGl2ZUlkKSB7XG4gICAgICBjb25zdCBzZXNzaW9uID0gdGhpcy5zZXNzaW9uU3RvcmUuZ2V0U2Vzc2lvbihhY3RpdmVJZCk7XG4gICAgICBpZiAoc2Vzc2lvbikge1xuICAgICAgICB0aGlzLmxvYWRTZXNzaW9uKHNlc3Npb24pO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIFJlZnJlc2ggcmVsYXRpdmUgdGltZXN0YW1wcyBldmVyeSAzMCBzZWNvbmRzXG4gICAgdGhpcy5yZWZyZXNoVGltZXIgPSBzZXRJbnRlcnZhbCgoKSA9PiB0aGlzLnJlZnJlc2hUaW1lc3RhbXBzKCksIDMwXzAwMCk7XG4gIH1cblxuICBhc3luYyBvbkNsb3NlKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIC8vIFBhbmVsIGlzIGNsb3NpbmcgXHUyMDE0IGFib3J0IGFsbCBydW5uaW5nIHRhc2tzIGFjcm9zcyBhbGwgc2Vzc2lvbnNcbiAgICBmb3IgKGNvbnN0IGhhbmRsZSBvZiB0aGlzLnJ1bm5pbmdUYXNrcy52YWx1ZXMoKSkge1xuICAgICAgaGFuZGxlLmFib3J0KCk7XG4gICAgfVxuICAgIHRoaXMucnVubmluZ1Rhc2tzLmNsZWFyKCk7XG4gICAgaWYgKHRoaXMucmVmcmVzaFRpbWVyKSB7XG4gICAgICBjbGVhckludGVydmFsKHRoaXMucmVmcmVzaFRpbWVyKTtcbiAgICAgIHRoaXMucmVmcmVzaFRpbWVyID0gbnVsbDtcbiAgICB9XG4gIH1cblxuICAvLyAtLS0gVUkgQ29uc3RydWN0aW9uIC0tLVxuXG4gIHByaXZhdGUgYnVpbGRVSShjb250YWluZXI6IEhUTUxFbGVtZW50KTogdm9pZCB7XG4gICAgLy8gXHUyNTAwXHUyNTAwIE1haW4gaG9yaXpvbnRhbCBsYXlvdXQ6IGNlbnRlciB8IHRhYiBiYXIgfCBjYXJkcyBwYW5lIFx1MjUwMFx1MjUwMFxuICAgIGNvbnN0IGxheW91dCA9IGNvbnRhaW5lci5jcmVhdGVEaXYoeyBjbHM6ICdzZS1sYXlvdXQnIH0pO1xuXG4gICAgLy8gXHUyNTAwXHUyNTAwIENlbnRlciBjb2x1bW46IHZlcnNpb24gKyBpbmZvICsgY2hhdCArIGlucHV0IFx1MjUwMFx1MjUwMFxuICAgIGNvbnN0IGNlbnRlckNvbCA9IGxheW91dC5jcmVhdGVEaXYoeyBjbHM6ICdzZS1jZW50ZXItY29sJyB9KTtcbiAgICB0aGlzLmJ1aWxkQ2VudGVyQ29sdW1uKGNlbnRlckNvbCk7XG5cbiAgICAvLyBcdTI1MDBcdTI1MDAgVmVydGljYWwgdGFiIGJhciAoYmV0d2VlbiBjZW50ZXIgYW5kIGNhcmRzKSBcdTI1MDBcdTI1MDBcbiAgICB0aGlzLnRhYkJhckVsID0gbGF5b3V0LmNyZWF0ZURpdih7IGNsczogJ3NlLXRhYi1iYXInIH0pO1xuICAgIHRoaXMuYnVpbGRUYWJCYXIoKTtcblxuICAgIC8vIFx1MjUwMFx1MjUwMCBDYXJkcyBwYW5lIChyaWdodCkgd2l0aCByZXNpemUgaGFuZGxlIFx1MjUwMFx1MjUwMFxuICAgIGNvbnN0IGNvbGxhcHNlZCA9ICF0aGlzLnBsdWdpbi5zZXR0aW5ncy5jYXJkc1BhbmVPcGVuO1xuICAgIHRoaXMuY2FyZHNQYW5lRWwgPSBsYXlvdXQuY3JlYXRlRGl2KHtcbiAgICAgIGNsczogYHNlLWNhcmRzLXBhbmUke2NvbGxhcHNlZCA/ICcgc2UtY2FyZHMtY29sbGFwc2VkJyA6ICcnfWAsXG4gICAgfSk7XG5cbiAgICAvLyBSZXNpemUgaGFuZGxlIG9uIHRoZSBsZWZ0IGVkZ2Ugb2YgdGhlIGNhcmRzIHBhbmVcbiAgICBjb25zdCByZXNpemVIYW5kbGUgPSB0aGlzLmNhcmRzUGFuZUVsLmNyZWF0ZURpdih7IGNsczogJ3NlLWNhcmRzLXJlc2l6ZS1oYW5kbGUnIH0pO1xuICAgIHRoaXMuc2V0dXBSZXNpemVIYW5kbGUocmVzaXplSGFuZGxlKTtcblxuICAgIHRoaXMuY2FyZHNDb250ZW50RWwgPSB0aGlzLmNhcmRzUGFuZUVsLmNyZWF0ZURpdih7IGNsczogJ3NlLWNhcmRzLWNvbnRlbnQnIH0pO1xuXG4gICAgLy8gUmVuZGVyIGluaXRpYWwgdGFiIGNvbnRlbnRcbiAgICB0aGlzLnJlbmRlckNhcmRzQ29udGVudCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBidWlsZFRhYkJhcigpOiB2b2lkIHtcbiAgICAvLyBDb2xsYXBzZS9leHBhbmQgdG9nZ2xlIGF0IHRoZSB0b3Agb2YgdGhlIHRhYiBiYXJcbiAgICBjb25zdCB0b2dnbGVCdG4gPSB0aGlzLnRhYkJhckVsLmNyZWF0ZURpdih7XG4gICAgICBjbHM6ICdzZS10YWItYnRuIHNlLXRhYi10b2dnbGUnLFxuICAgICAgYXR0cjogeyAnYXJpYS1sYWJlbCc6ICdUb2dnbGUgY2FyZHMgcGFuZScsIHRpdGxlOiAnVG9nZ2xlIGNhcmRzIHBhbmUnIH0sXG4gICAgfSk7XG4gICAgc2V0SWNvbih0b2dnbGVCdG4sIHRoaXMucGx1Z2luLnNldHRpbmdzLmNhcmRzUGFuZU9wZW4gPyAncGFuZWwtcmlnaHQtY2xvc2UnIDogJ3BhbmVsLXJpZ2h0LW9wZW4nKTtcbiAgICB0b2dnbGVCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB0aGlzLnRvZ2dsZUNhcmRzUGFuZSgpKTtcblxuICAgIGZvciAoY29uc3QgdGFiIG9mIFRBQlMpIHtcbiAgICAgIGNvbnN0IGJ0biA9IHRoaXMudGFiQmFyRWwuY3JlYXRlRGl2KHtcbiAgICAgICAgY2xzOiBgc2UtdGFiLWJ0biAke3RhYi5pZCA9PT0gdGhpcy5hY3RpdmVUYWJJZCA/ICdzZS10YWItYWN0aXZlJyA6ICcnfWAsXG4gICAgICAgIGF0dHI6IHsgJ2FyaWEtbGFiZWwnOiB0YWIudG9vbHRpcCwgdGl0bGU6IHRhYi50b29sdGlwIH0sXG4gICAgICB9KTtcbiAgICAgIHNldEljb24oYnRuLCB0YWIuaWNvbik7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB0aGlzLnN3aXRjaFRhYih0YWIuaWQpKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGJ1aWxkQ2VudGVyQ29sdW1uKGNvbDogSFRNTEVsZW1lbnQpOiB2b2lkIHtcbiAgICAvLyBcdTI1MDBcdTI1MDAgVmVyc2lvbiBsYWJlbCBcdTI1MDBcdTI1MDBcbiAgICBjb25zdCB2ZXJzaW9uQmFyID0gY29sLmNyZWF0ZURpdih7IGNsczogJ3NlLXZlcnNpb24tYmFyJyB9KTtcbiAgICB2ZXJzaW9uQmFyLmNyZWF0ZVNwYW4oe1xuICAgICAgY2xzOiAnc2UtdmVyc2lvbi1sYWJlbCcsXG4gICAgICB0ZXh0OiBgU3RvcnkgRW5naW5lIHYke0JVSUxEX1ZFUlNJT059IChidWlsZCAke0JVSUxEX05VTUJFUn0pYCxcbiAgICB9KTtcblxuICAgIC8vIFx1MjUwMFx1MjUwMCBJbmZvIGJhciBcdTI1MDBcdTI1MDBcbiAgICBjb25zdCBpbmZvQmFyID0gY29sLmNyZWF0ZURpdih7IGNsczogJ3NlLWluZm8tYmFyJyB9KTtcblxuICAgIHRoaXMuc2Vzc2lvbkxhYmVsID0gaW5mb0Jhci5jcmVhdGVTcGFuKHtcbiAgICAgIGNsczogJ3NlLXNlc3Npb24tbGFiZWwnLFxuICAgICAgdGV4dDogJ05vIGFjdGl2ZSBzZXNzaW9uJyxcbiAgICB9KTtcblxuICAgIGNvbnN0IG5ld1Nlc3Npb25CdG4gPSBpbmZvQmFyLmNyZWF0ZUVsKCdidXR0b24nLCB7XG4gICAgICBjbHM6ICdzZS1idG4tc2Vjb25kYXJ5JyxcbiAgICAgIHRleHQ6ICcrIE5ldycsXG4gICAgfSk7XG4gICAgbmV3U2Vzc2lvbkJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHRoaXMubmV3U2Vzc2lvbigpKTtcblxuICAgIC8vIEZvbGRlciBjb250ZXh0IGluZGljYXRvclxuICAgIHRoaXMuZm9sZGVyTGFiZWwgPSBjb2wuY3JlYXRlRGl2KHsgY2xzOiAnc2UtZm9sZGVyLWxhYmVsIHNlLWhpZGRlbicgfSk7XG5cbiAgICAvLyBcdTI1MDBcdTI1MDAgTWVzc2FnZSBvdXRwdXQgYXJlYSBcdTI1MDBcdTI1MDBcbiAgICB0aGlzLm91dHB1dEVsID0gY29sLmNyZWF0ZURpdih7IGNsczogJ3NlLW91dHB1dCcgfSk7XG5cbiAgICAvLyBcdTI1MDBcdTI1MDAgSW5wdXQgcm93IFx1MjUwMFx1MjUwMFxuICAgIGNvbnN0IGlucHV0Um93ID0gY29sLmNyZWF0ZURpdih7IGNsczogJ3NlLWlucHV0LXJvdycgfSk7XG5cbiAgICB0aGlzLmlucHV0RWwgPSBpbnB1dFJvdy5jcmVhdGVFbCgndGV4dGFyZWEnLCB7IGNsczogJ3NlLWlucHV0JyB9KTtcbiAgICB0aGlzLnVwZGF0ZUlucHV0UGxhY2Vob2xkZXIoKTtcblxuICAgIHRoaXMuaW5wdXRFbC5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0VudGVyJykge1xuICAgICAgICBjb25zdCBiaW5kaW5nID0gdGhpcy5wbHVnaW4uc2V0dGluZ3Muc2VuZEtleUJpbmRpbmc7XG4gICAgICAgIGlmIChiaW5kaW5nID09PSAnZW50ZXInICYmICFlLnNoaWZ0S2V5KSB7XG4gICAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICAgIGUuc3RvcFByb3BhZ2F0aW9uKCk7XG4gICAgICAgICAgdGhpcy5zZW5kTWVzc2FnZSgpO1xuICAgICAgICB9IGVsc2UgaWYgKGJpbmRpbmcgPT09ICdjdHJsLWVudGVyJyAmJiAoZS5jdHJsS2V5IHx8IGUubWV0YUtleSkpIHtcbiAgICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgICAgZS5zdG9wUHJvcGFnYXRpb24oKTtcbiAgICAgICAgICB0aGlzLnNlbmRNZXNzYWdlKCk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9KTtcblxuICAgIHRoaXMuc2VuZEJ0biA9IGlucHV0Um93LmNyZWF0ZUVsKCdidXR0b24nLCB7XG4gICAgICBjbHM6ICdzZS1idG4tcHJpbWFyeScsXG4gICAgICB0ZXh0OiAnU2VuZCcsXG4gICAgfSk7XG4gICAgdGhpcy5zZW5kQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gdGhpcy5zZW5kTWVzc2FnZSgpKTtcbiAgfVxuXG4gIC8vIC0tLSBUYWIgbWFuYWdlbWVudCAtLS1cblxuICBwcml2YXRlIHN3aXRjaFRhYih0YWJJZDogc3RyaW5nKTogdm9pZCB7XG4gICAgdGhpcy5hY3RpdmVUYWJJZCA9IHRhYklkO1xuXG4gICAgLy8gVXBkYXRlIHRhYiBidXR0b24gc3R5bGVzIChleGNsdWRlIHRoZSB0b2dnbGUgYnV0dG9uKVxuICAgIGNvbnN0IGJ1dHRvbnMgPSB0aGlzLnRhYkJhckVsLnF1ZXJ5U2VsZWN0b3JBbGwoJy5zZS10YWItYnRuOm5vdCguc2UtdGFiLXRvZ2dsZSknKTtcbiAgICBidXR0b25zLmZvckVhY2goKGJ0biwgaSkgPT4ge1xuICAgICAgYnRuLnRvZ2dsZUNsYXNzKCdzZS10YWItYWN0aXZlJywgVEFCU1tpXS5pZCA9PT0gdGFiSWQpO1xuICAgIH0pO1xuXG4gICAgLy8gT3BlbiB0aGUgY2FyZHMgcGFuZSBpZiBjb2xsYXBzZWRcbiAgICBpZiAodGhpcy5jYXJkc1BhbmVFbC5oYXNDbGFzcygnc2UtY2FyZHMtY29sbGFwc2VkJykpIHtcbiAgICAgIHRoaXMuY2FyZHNQYW5lRWwucmVtb3ZlQ2xhc3MoJ3NlLWNhcmRzLWNvbGxhcHNlZCcpO1xuICAgICAgY29uc3QgdG9nZ2xlQnRuID0gdGhpcy50YWJCYXJFbC5xdWVyeVNlbGVjdG9yKCcuc2UtdGFiLXRvZ2dsZScpO1xuICAgICAgaWYgKHRvZ2dsZUJ0bikge1xuICAgICAgICB0b2dnbGVCdG4uZW1wdHkoKTtcbiAgICAgICAgc2V0SWNvbih0b2dnbGVCdG4gYXMgSFRNTEVsZW1lbnQsICdwYW5lbC1yaWdodC1jbG9zZScpO1xuICAgICAgfVxuICAgICAgdGhpcy5wbHVnaW4uc2V0dGluZ3MuY2FyZHNQYW5lT3BlbiA9IHRydWU7XG4gICAgICB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgICB9XG5cbiAgICB0aGlzLnJlbmRlckNhcmRzQ29udGVudCgpO1xuICB9XG5cbiAgcHJpdmF0ZSB0b2dnbGVDYXJkc1BhbmUoKTogdm9pZCB7XG4gICAgY29uc3QgaXNDb2xsYXBzZWQgPSB0aGlzLmNhcmRzUGFuZUVsLmhhc0NsYXNzKCdzZS1jYXJkcy1jb2xsYXBzZWQnKTtcbiAgICB0aGlzLmNhcmRzUGFuZUVsLnRvZ2dsZUNsYXNzKCdzZS1jYXJkcy1jb2xsYXBzZWQnLCAhaXNDb2xsYXBzZWQpO1xuXG4gICAgLy8gQ2xlYXIgYW55IGlubGluZSB3aWR0aCBzZXQgYnkgcmVzaXplIGRyYWdnaW5nIHNvIHRoZSBDU1MgY2xhc3MgdGFrZXMgZWZmZWN0XG4gICAgdGhpcy5jYXJkc1BhbmVFbC5zdHlsZS5yZW1vdmVQcm9wZXJ0eSgnd2lkdGgnKTtcblxuICAgIC8vIFVwZGF0ZSB0aGUgdG9nZ2xlIGljb24gaW4gdGhlIHRhYiBiYXJcbiAgICBjb25zdCB0b2dnbGVCdG4gPSB0aGlzLnRhYkJhckVsLnF1ZXJ5U2VsZWN0b3IoJy5zZS10YWItdG9nZ2xlJyk7XG4gICAgaWYgKHRvZ2dsZUJ0bikge1xuICAgICAgdG9nZ2xlQnRuLmVtcHR5KCk7XG4gICAgICBzZXRJY29uKHRvZ2dsZUJ0biBhcyBIVE1MRWxlbWVudCwgaXNDb2xsYXBzZWQgPyAncGFuZWwtcmlnaHQtY2xvc2UnIDogJ3BhbmVsLXJpZ2h0LW9wZW4nKTtcbiAgICB9XG5cbiAgICAvLyBQZXJzaXN0IHRoZSBvcGVuL2NvbGxhcHNlZCBzdGF0ZVxuICAgIHRoaXMucGx1Z2luLnNldHRpbmdzLmNhcmRzUGFuZU9wZW4gPSBpc0NvbGxhcHNlZDsgLy8gd2FzIGNvbGxhcHNlZCwgbm93IG9wZW5cbiAgICB0aGlzLnBsdWdpbi5zYXZlU2V0dGluZ3MoKTtcbiAgfVxuXG4gIC8vIC0tLSBDYXJkcyBwYW5lIHJlc2l6ZSAtLS1cblxuICBwcml2YXRlIHNldHVwUmVzaXplSGFuZGxlKGhhbmRsZTogSFRNTEVsZW1lbnQpOiB2b2lkIHtcbiAgICBsZXQgc3RhcnRYID0gMDtcbiAgICBsZXQgc3RhcnRXaWR0aCA9IDA7XG5cbiAgICBjb25zdCBvbk1vdXNlTW92ZSA9IChlOiBNb3VzZUV2ZW50KSA9PiB7XG4gICAgICAvLyBEcmFnZ2luZyBsZWZ0IGluY3JlYXNlcyB3aWR0aCwgZHJhZ2dpbmcgcmlnaHQgZGVjcmVhc2VzXG4gICAgICBjb25zdCBkZWx0YSA9IHN0YXJ0WCAtIGUuY2xpZW50WDtcbiAgICAgIGNvbnN0IG5ld1dpZHRoID0gTWF0aC5tYXgoMTIwLCBNYXRoLm1pbig1MDAsIHN0YXJ0V2lkdGggKyBkZWx0YSkpO1xuICAgICAgdGhpcy5jYXJkc1BhbmVFbC5zdHlsZS53aWR0aCA9IGAke25ld1dpZHRofXB4YDtcbiAgICB9O1xuXG4gICAgY29uc3Qgb25Nb3VzZVVwID0gKCkgPT4ge1xuICAgICAgZG9jdW1lbnQucmVtb3ZlRXZlbnRMaXN0ZW5lcignbW91c2Vtb3ZlJywgb25Nb3VzZU1vdmUpO1xuICAgICAgZG9jdW1lbnQucmVtb3ZlRXZlbnRMaXN0ZW5lcignbW91c2V1cCcsIG9uTW91c2VVcCk7XG4gICAgICBkb2N1bWVudC5ib2R5LnJlbW92ZUNsYXNzKCdzZS1yZXNpemluZycpO1xuICAgIH07XG5cbiAgICBoYW5kbGUuYWRkRXZlbnRMaXN0ZW5lcignbW91c2Vkb3duJywgKGU6IE1vdXNlRXZlbnQpID0+IHtcbiAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgIHN0YXJ0WCA9IGUuY2xpZW50WDtcbiAgICAgIHN0YXJ0V2lkdGggPSB0aGlzLmNhcmRzUGFuZUVsLm9mZnNldFdpZHRoO1xuICAgICAgZG9jdW1lbnQuYm9keS5hZGRDbGFzcygnc2UtcmVzaXppbmcnKTtcbiAgICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ21vdXNlbW92ZScsIG9uTW91c2VNb3ZlKTtcbiAgICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ21vdXNldXAnLCBvbk1vdXNlVXApO1xuICAgIH0pO1xuICB9XG5cbiAgLy8gLS0tIENhcmRzIHBhbmUgcmVuZGVyaW5nIC0tLVxuXG4gIHByaXZhdGUgcmVuZGVyQ2FyZHNDb250ZW50KCk6IHZvaWQge1xuICAgIHRoaXMuY2FyZHNDb250ZW50RWwuZW1wdHkoKTtcblxuICAgIHN3aXRjaCAodGhpcy5hY3RpdmVUYWJJZCkge1xuICAgICAgY2FzZSAnc2Vzc2lvbnMnOlxuICAgICAgICB0aGlzLnJlbmRlclNlc3Npb25DYXJkcygpO1xuICAgICAgICBicmVhaztcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHJlbmRlclNlc3Npb25DYXJkcygpOiB2b2lkIHtcbiAgICBjb25zdCBzZXNzaW9ucyA9IHRoaXMuc2Vzc2lvblN0b3JlLmdldFNlc3Npb25zKCk7XG5cbiAgICBpZiAoc2Vzc2lvbnMubGVuZ3RoID09PSAwKSB7XG4gICAgICBjb25zdCBlbXB0eSA9IHRoaXMuY2FyZHNDb250ZW50RWwuY3JlYXRlRGl2KHsgY2xzOiAnc2UtY2FyZC1lbXB0eScgfSk7XG4gICAgICBlbXB0eS5jcmVhdGVTcGFuKHsgdGV4dDogJ05vIHNlc3Npb25zIHlldCcgfSk7XG4gICAgICBlbXB0eS5jcmVhdGVFbCgnYnInKTtcbiAgICAgIGVtcHR5LmNyZWF0ZVNwYW4oeyBjbHM6ICdzZS10ZXh0LW11dGVkJywgdGV4dDogJ0NsaWNrIFwiKyBOZXdcIiB0byBzdGFydCcgfSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgZm9yIChjb25zdCBzZXNzaW9uIG9mIHNlc3Npb25zKSB7XG4gICAgICBjb25zdCBpc0FjdGl2ZSA9IHRoaXMuYWN0aXZlU2Vzc2lvbj8uaWQgPT09IHNlc3Npb24uaWQ7XG4gICAgICBjb25zdCBjYXJkID0gdGhpcy5jYXJkc0NvbnRlbnRFbC5jcmVhdGVEaXYoe1xuICAgICAgICBjbHM6IGBzZS1zZXNzaW9uLWNhcmQgJHtpc0FjdGl2ZSA/ICdzZS1zZXNzaW9uLWNhcmQtYWN0aXZlJyA6ICcnfWAsXG4gICAgICB9KTtcblxuICAgICAgLy8gQ2FyZCBoZWFkZXI6IG5hbWUgKyBhY3Rpb25zXG4gICAgICBjb25zdCBoZWFkZXIgPSBjYXJkLmNyZWF0ZURpdih7IGNsczogJ3NlLXNlc3Npb24tY2FyZC1oZWFkZXInIH0pO1xuXG4gICAgICBjb25zdCBuYW1lRWwgPSBoZWFkZXIuY3JlYXRlU3Bhbih7IGNsczogJ3NlLXNlc3Npb24tY2FyZC1uYW1lJywgdGV4dDogc2Vzc2lvbi5uYW1lIH0pO1xuICAgICAgbmFtZUVsLmNvbnRlbnRFZGl0YWJsZSA9ICdmYWxzZSc7XG5cbiAgICAgIGNvbnN0IGFjdGlvbnMgPSBoZWFkZXIuY3JlYXRlRGl2KHsgY2xzOiAnc2Utc2Vzc2lvbi1jYXJkLWFjdGlvbnMnIH0pO1xuXG4gICAgICAvLyBSZW5hbWUgYnV0dG9uXG4gICAgICBjb25zdCByZW5hbWVCdG4gPSBhY3Rpb25zLmNyZWF0ZUVsKCdidXR0b24nLCB7XG4gICAgICAgIGNsczogJ3NlLWNhcmQtYWN0aW9uLWJ0bicsXG4gICAgICAgIGF0dHI6IHsgJ2FyaWEtbGFiZWwnOiAnUmVuYW1lJywgdGl0bGU6ICdSZW5hbWUnIH0sXG4gICAgICB9KTtcbiAgICAgIHNldEljb24ocmVuYW1lQnRuLCAncGVuY2lsJyk7XG4gICAgICByZW5hbWVCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgICBlLnN0b3BQcm9wYWdhdGlvbigpO1xuICAgICAgICB0aGlzLnN0YXJ0UmVuYW1lU2Vzc2lvbihzZXNzaW9uLCBuYW1lRWwpO1xuICAgICAgfSk7XG5cbiAgICAgIC8vIERlbGV0ZSBidXR0b25cbiAgICAgIGNvbnN0IGRlbGV0ZUJ0biA9IGFjdGlvbnMuY3JlYXRlRWwoJ2J1dHRvbicsIHtcbiAgICAgICAgY2xzOiAnc2UtY2FyZC1hY3Rpb24tYnRuIHNlLWNhcmQtYWN0aW9uLWRlbGV0ZScsXG4gICAgICAgIGF0dHI6IHsgJ2FyaWEtbGFiZWwnOiAnRGVsZXRlJywgdGl0bGU6ICdEZWxldGUnIH0sXG4gICAgICB9KTtcbiAgICAgIHNldEljb24oZGVsZXRlQnRuLCAndHJhc2gtMicpO1xuICAgICAgZGVsZXRlQnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKGUpID0+IHtcbiAgICAgICAgZS5zdG9wUHJvcGFnYXRpb24oKTtcbiAgICAgICAgdGhpcy5kZWxldGVTZXNzaW9uV2l0aENvbmZpcm0oc2Vzc2lvbik7XG4gICAgICB9KTtcblxuICAgICAgLy8gQ2FyZCBib2R5OiBwcmV2aWV3ICsgbWV0YWRhdGFcbiAgICAgIGNvbnN0IGJvZHkgPSBjYXJkLmNyZWF0ZURpdih7IGNsczogJ3NlLXNlc3Npb24tY2FyZC1ib2R5JyB9KTtcblxuICAgICAgLy8gQ2FyZCBwcmV2aWV3OiBzdW1tYXJ5IGlmIGF2YWlsYWJsZSwgb3RoZXJ3aXNlIGxhc3QgbWVzc2FnZVxuICAgICAgaWYgKHNlc3Npb24uc3VtbWFyeSkge1xuICAgICAgICBib2R5LmNyZWF0ZURpdih7XG4gICAgICAgICAgY2xzOiAnc2Utc2Vzc2lvbi1jYXJkLXByZXZpZXcnLFxuICAgICAgICAgIHRleHQ6IHNlc3Npb24uc3VtbWFyeSxcbiAgICAgICAgICBhdHRyOiB7IHRpdGxlOiBzZXNzaW9uLnN1bW1hcnkgfSxcbiAgICAgICAgfSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjb25zdCBsYXN0TXNnID0gc2Vzc2lvbi5tZXNzYWdlcy5maWx0ZXIobSA9PiBtLnJvbGUgIT09ICdzeXN0ZW0nKS5wb3AoKTtcbiAgICAgICAgaWYgKGxhc3RNc2cpIHtcbiAgICAgICAgICBjb25zdCBwcmV2aWV3ID0gbGFzdE1zZy50ZXh0Lmxlbmd0aCA+IDgwXG4gICAgICAgICAgICA/IGxhc3RNc2cudGV4dC5zbGljZSgwLCA4MCkgKyAnLi4uJ1xuICAgICAgICAgICAgOiBsYXN0TXNnLnRleHQ7XG4gICAgICAgICAgYm9keS5jcmVhdGVEaXYoe1xuICAgICAgICAgICAgY2xzOiAnc2Utc2Vzc2lvbi1jYXJkLXByZXZpZXcnLFxuICAgICAgICAgICAgdGV4dDogcHJldmlldyxcbiAgICAgICAgICAgIGF0dHI6IHsgdGl0bGU6IGxhc3RNc2cudGV4dCB9LFxuICAgICAgICAgIH0pO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGJvZHkuY3JlYXRlRGl2KHsgY2xzOiAnc2Utc2Vzc2lvbi1jYXJkLXByZXZpZXcgc2UtdGV4dC1tdXRlZCcsIHRleHQ6ICdFbXB0eSBzZXNzaW9uJyB9KTtcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICAvLyBNZXRhZGF0YSBsaW5lXG4gICAgICBjb25zdCBtZXRhID0gYm9keS5jcmVhdGVEaXYoeyBjbHM6ICdzZS1zZXNzaW9uLWNhcmQtbWV0YScgfSk7XG4gICAgICBjb25zdCBtc2dDb3VudCA9IHNlc3Npb24ubWVzc2FnZXMuZmlsdGVyKG0gPT4gbS5yb2xlICE9PSAnc3lzdGVtJykubGVuZ3RoO1xuICAgICAgbWV0YS5jcmVhdGVTcGFuKHsgdGV4dDogYCR7bXNnQ291bnR9IG1lc3NhZ2Uke21zZ0NvdW50ICE9PSAxID8gJ3MnIDogJyd9YCB9KTtcbiAgICAgIG1ldGEuY3JlYXRlU3Bhbih7IHRleHQ6ICcgXHUwMEI3ICcgfSk7XG4gICAgICBjb25zdCB0aW1lU3BhbiA9IG1ldGEuY3JlYXRlU3Bhbih7XG4gICAgICAgIHRleHQ6IHRoaXMuZm9ybWF0UmVsYXRpdmVUaW1lKHNlc3Npb24ubGFzdEFjdGl2ZUF0KSxcbiAgICAgICAgYXR0cjogeyAnZGF0YS10aW1lc3RhbXAnOiBTdHJpbmcoc2Vzc2lvbi5sYXN0QWN0aXZlQXQpIH0sXG4gICAgICB9KTtcbiAgICAgIC8vIEtlZXAgdGhlIHNwYW4gcmVmZXJlbmNlIGZvciB0aGUgcmVmcmVzaCB0aW1lclxuICAgICAgdm9pZCB0aW1lU3BhbjtcblxuICAgICAgaWYgKHNlc3Npb24uZm9sZGVyRGlzcGxheVBhdGgpIHtcbiAgICAgICAgbWV0YS5jcmVhdGVTcGFuKHsgdGV4dDogJyBcdTAwQjcgJyB9KTtcbiAgICAgICAgY29uc3QgZm9sZGVyU3BhbiA9IG1ldGEuY3JlYXRlU3Bhbih7IGNsczogJ3NlLXNlc3Npb24tY2FyZC1mb2xkZXInIH0pO1xuICAgICAgICBzZXRJY29uKGZvbGRlclNwYW4sICdmb2xkZXInKTtcbiAgICAgICAgZm9sZGVyU3Bhbi5hcHBlbmRUZXh0KGAgJHtzZXNzaW9uLmZvbGRlckRpc3BsYXlQYXRofWApO1xuICAgICAgfVxuXG4gICAgICAvLyBDb250ZXh0IHVzYWdlIHByb2dyZXNzIGJhclxuICAgICAgaWYgKHNlc3Npb24uY29udGV4dFVzYWdlKSB7XG4gICAgICAgIGNvbnN0IGN1ID0gc2Vzc2lvbi5jb250ZXh0VXNhZ2U7XG4gICAgICAgIGNvbnN0IHRvdGFsVG9rZW5zID0gY3UuaW5wdXRUb2tlbnMgKyBjdS5vdXRwdXRUb2tlbnM7XG4gICAgICAgIGNvbnN0IHBjdCA9IE1hdGgubWluKDEwMCwgKHRvdGFsVG9rZW5zIC8gY3UuY29udGV4dFdpbmRvdykgKiAxMDApO1xuICAgICAgICBjb25zdCBiYXJDb2xvciA9IHBjdCA+IDg1ID8gJ3ZhcigtLXRleHQtZXJyb3IpJyA6IHBjdCA+IDYwID8gJyNmNTllMGInIDogJ3ZhcigtLWludGVyYWN0aXZlLWFjY2VudCknO1xuXG4gICAgICAgIGNvbnN0IGJhckNvbnRhaW5lciA9IGJvZHkuY3JlYXRlRGl2KHsgY2xzOiAnc2UtY29udGV4dC1iYXInIH0pO1xuICAgICAgICBjb25zdCB0cmFjayA9IGJhckNvbnRhaW5lci5jcmVhdGVEaXYoeyBjbHM6ICdzZS1jb250ZXh0LWJhci10cmFjaycgfSk7XG4gICAgICAgIGNvbnN0IGZpbGwgPSB0cmFjay5jcmVhdGVEaXYoeyBjbHM6ICdzZS1jb250ZXh0LWJhci1maWxsJyB9KTtcbiAgICAgICAgZmlsbC5zdHlsZS5zZXRQcm9wZXJ0eSgnLS1zZS1iYXItd2lkdGgnLCBgJHtwY3R9JWApO1xuICAgICAgICBmaWxsLnN0eWxlLnNldFByb3BlcnR5KCctLXNlLWJhci1jb2xvcicsIGJhckNvbG9yKTtcblxuICAgICAgICBjb25zdCBsYWJlbCA9IGJhckNvbnRhaW5lci5jcmVhdGVEaXYoeyBjbHM6ICdzZS1jb250ZXh0LWJhci1sYWJlbCcgfSk7XG4gICAgICAgIGxhYmVsLnRleHRDb250ZW50ID0gYCR7dGhpcy5mb3JtYXRUb2tlbkNvdW50KHRvdGFsVG9rZW5zKX0gLyAke3RoaXMuZm9ybWF0VG9rZW5Db3VudChjdS5jb250ZXh0V2luZG93KX1gO1xuICAgICAgICBpZiAoY3UudG90YWxDb3N0VXNkID4gMCkge1xuICAgICAgICAgIGxhYmVsLnRleHRDb250ZW50ICs9IGAgXHUwMEI3ICQke2N1LnRvdGFsQ29zdFVzZC50b0ZpeGVkKDMpfWA7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgLy8gQ2xpY2sgdG8gc3dpdGNoIHNlc3Npb25cbiAgICAgIGNhcmQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIGlmICghaXNBY3RpdmUpIHtcbiAgICAgICAgICB0aGlzLmxvYWRTZXNzaW9uKHNlc3Npb24pO1xuICAgICAgICAgIHRoaXMucmVuZGVyQ2FyZHNDb250ZW50KCk7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuXG4gICAgICAvLyBDb250ZXh0IG1lbnVcbiAgICAgIGNhcmQuYWRkRXZlbnRMaXN0ZW5lcignY29udGV4dG1lbnUnLCAoZSkgPT4ge1xuICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgIGNvbnN0IG1lbnUgPSBuZXcgTWVudSgpO1xuICAgICAgICBtZW51LmFkZEl0ZW0oKGl0ZW0pID0+IHtcbiAgICAgICAgICBpdGVtXG4gICAgICAgICAgICAuc2V0VGl0bGUoJ1VwZGF0ZSBTdW1tYXJ5JylcbiAgICAgICAgICAgIC5zZXRJY29uKCdzcGFya2xlcycpXG4gICAgICAgICAgICAub25DbGljayhhc3luYyAoKSA9PiB7XG4gICAgICAgICAgICAgIGF3YWl0IHRoaXMuZ2VuZXJhdGVTdW1tYXJ5KHNlc3Npb24pO1xuICAgICAgICAgICAgICBuZXcgTm90aWNlKCdTdW1tYXJ5IHVwZGF0ZWQnKTtcbiAgICAgICAgICAgIH0pO1xuICAgICAgICB9KTtcbiAgICAgICAgbWVudS5zaG93QXRNb3VzZUV2ZW50KGUpO1xuICAgICAgfSk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBzdGFydFJlbmFtZVNlc3Npb24oc2Vzc2lvbjogQ2hhdFNlc3Npb24sIG5hbWVFbDogSFRNTFNwYW5FbGVtZW50KTogdm9pZCB7XG4gICAgbmFtZUVsLmNvbnRlbnRFZGl0YWJsZSA9ICd0cnVlJztcbiAgICBuYW1lRWwuZm9jdXMoKTtcblxuICAgIC8vIFNlbGVjdCBhbGwgdGV4dFxuICAgIGNvbnN0IHJhbmdlID0gZG9jdW1lbnQuY3JlYXRlUmFuZ2UoKTtcbiAgICByYW5nZS5zZWxlY3ROb2RlQ29udGVudHMobmFtZUVsKTtcbiAgICBjb25zdCBzZWwgPSB3aW5kb3cuZ2V0U2VsZWN0aW9uKCk7XG4gICAgc2VsPy5yZW1vdmVBbGxSYW5nZXMoKTtcbiAgICBzZWw/LmFkZFJhbmdlKHJhbmdlKTtcblxuICAgIGNvbnN0IGZpbmlzaCA9IGFzeW5jICgpID0+IHtcbiAgICAgIG5hbWVFbC5jb250ZW50RWRpdGFibGUgPSAnZmFsc2UnO1xuICAgICAgY29uc3QgbmV3TmFtZSA9IG5hbWVFbC50ZXh0Q29udGVudD8udHJpbSgpO1xuICAgICAgaWYgKG5ld05hbWUgJiYgbmV3TmFtZSAhPT0gc2Vzc2lvbi5uYW1lKSB7XG4gICAgICAgIGF3YWl0IHRoaXMuc2Vzc2lvblN0b3JlLnJlbmFtZVNlc3Npb24oc2Vzc2lvbi5pZCwgbmV3TmFtZSk7XG4gICAgICAgIHNlc3Npb24ubmFtZSA9IG5ld05hbWU7XG4gICAgICAgIGlmICh0aGlzLmFjdGl2ZVNlc3Npb24/LmlkID09PSBzZXNzaW9uLmlkKSB7XG4gICAgICAgICAgdGhpcy5zZXNzaW9uTGFiZWwuc2V0VGV4dChuZXdOYW1lKTtcbiAgICAgICAgfVxuICAgICAgfSBlbHNlIHtcbiAgICAgICAgbmFtZUVsLnRleHRDb250ZW50ID0gc2Vzc2lvbi5uYW1lO1xuICAgICAgfVxuICAgIH07XG5cbiAgICBuYW1lRWwuYWRkRXZlbnRMaXN0ZW5lcignYmx1cicsIGZpbmlzaCwgeyBvbmNlOiB0cnVlIH0pO1xuICAgIG5hbWVFbC5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0VudGVyJykge1xuICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgIG5hbWVFbC5ibHVyKCk7XG4gICAgICB9IGVsc2UgaWYgKGUua2V5ID09PSAnRXNjYXBlJykge1xuICAgICAgICBuYW1lRWwudGV4dENvbnRlbnQgPSBzZXNzaW9uLm5hbWU7XG4gICAgICAgIG5hbWVFbC5ibHVyKCk7XG4gICAgICB9XG4gICAgfSwgeyBvbmNlOiB0cnVlIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBkZWxldGVTZXNzaW9uV2l0aENvbmZpcm0oc2Vzc2lvbjogQ2hhdFNlc3Npb24pOiBQcm9taXNlPHZvaWQ+IHtcbiAgICAvLyBTaW1wbGUgY29uZmlybWF0aW9uIFx1MjAxNCBjb3VsZCBiZSB1cGdyYWRlZCB0byBhIG1vZGFsIGxhdGVyXG4gICAgY29uc3QgbXNnQ291bnQgPSBzZXNzaW9uLm1lc3NhZ2VzLmxlbmd0aDtcbiAgICBpZiAobXNnQ291bnQgPiAwKSB7XG4gICAgICBjb25zdCBjb25maXJtZWQgPSBjb25maXJtKGBEZWxldGUgXCIke3Nlc3Npb24ubmFtZX1cIiAoJHttc2dDb3VudH0gbWVzc2FnZXMpP2ApO1xuICAgICAgaWYgKCFjb25maXJtZWQpIHJldHVybjtcbiAgICB9XG5cbiAgICBhd2FpdCB0aGlzLnNlc3Npb25TdG9yZS5kZWxldGVTZXNzaW9uKHNlc3Npb24uaWQpO1xuXG4gICAgaWYgKHRoaXMuYWN0aXZlU2Vzc2lvbj8uaWQgPT09IHNlc3Npb24uaWQpIHtcbiAgICAgIHRoaXMuYWN0aXZlU2Vzc2lvbiA9IG51bGw7XG4gICAgICB0aGlzLm91dHB1dEVsLmVtcHR5KCk7XG4gICAgICB0aGlzLnNlc3Npb25MYWJlbC5zZXRUZXh0KCdObyBhY3RpdmUgc2Vzc2lvbicpO1xuICAgICAgdGhpcy5mb2xkZXJMYWJlbC5hZGRDbGFzcygnc2UtaGlkZGVuJyk7XG4gICAgICB0aGlzLmZvbGRlckxhYmVsLmVtcHR5KCk7XG4gICAgfVxuXG4gICAgdGhpcy5yZW5kZXJDYXJkc0NvbnRlbnQoKTtcbiAgfVxuXG4gIC8vIC0tLSBTZXNzaW9uIG1hbmFnZW1lbnQgLS0tXG5cbiAgcHJpdmF0ZSBhc3luYyBsb2FkU2Vzc2lvbihzZXNzaW9uOiBDaGF0U2Vzc2lvbik6IFByb21pc2U8dm9pZD4ge1xuICAgIC8vIEJ1bXAgZXBvY2ggc28gYW55IGluLWZsaWdodCBzZW5kTWVzc2FnZSBza2lwcyBVSSB1cGRhdGVzIGZvciB0aGUgb2xkIHNlc3Npb25cbiAgICB0aGlzLnZpZXdFcG9jaCsrO1xuICAgIHRoaXMuYWN0aXZlU2Vzc2lvbiA9IHNlc3Npb247XG5cbiAgICAvLyBJZiB0aGUgc2Vzc2lvbiB3ZSdyZSBzd2l0Y2hpbmcgVE8gaGFzIGEgcnVubmluZyB0YXNrLCByZWZsZWN0IHRoYXRcbiAgICB0aGlzLnNldFJ1bm5pbmdTdGF0ZSh0aGlzLnJ1bm5pbmdUYXNrcy5oYXMoc2Vzc2lvbi5pZCkpO1xuXG4gICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUuc2V0QWN0aXZlU2Vzc2lvbklkKHNlc3Npb24uaWQpO1xuXG4gICAgLy8gVXBkYXRlIFVJXG4gICAgdGhpcy5zZXNzaW9uTGFiZWwuc2V0VGV4dChzZXNzaW9uLm5hbWUpO1xuXG4gICAgaWYgKHNlc3Npb24uZm9sZGVyQ3dkICYmIHNlc3Npb24uZm9sZGVyRGlzcGxheVBhdGgpIHtcbiAgICAgIHRoaXMuZm9sZGVyTGFiZWwuZW1wdHkoKTtcbiAgICAgIHRoaXMuZm9sZGVyTGFiZWwuY3JlYXRlU3Bhbih7IHRleHQ6IGBcdUQ4M0RcdURDQzEgJHtzZXNzaW9uLmZvbGRlckRpc3BsYXlQYXRofWAgfSk7XG4gICAgICB0aGlzLmZvbGRlckxhYmVsLnJlbW92ZUNsYXNzKCdzZS1oaWRkZW4nKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5mb2xkZXJMYWJlbC5hZGRDbGFzcygnc2UtaGlkZGVuJyk7XG4gICAgICB0aGlzLmZvbGRlckxhYmVsLmVtcHR5KCk7XG4gICAgfVxuXG4gICAgLy8gUmVwbGF5IG1lc3NhZ2VzXG4gICAgdGhpcy5vdXRwdXRFbC5lbXB0eSgpO1xuICAgIGZvciAoY29uc3QgbXNnIG9mIHNlc3Npb24ubWVzc2FnZXMpIHtcbiAgICAgIHRoaXMuYXBwZW5kTWVzc2FnZShtc2cucm9sZSwgbXNnLnRleHQsIGZhbHNlKTtcbiAgICB9XG4gIH1cblxuICBhc3luYyBuZXdTZXNzaW9uKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIC8vIEJ1bXAgZXBvY2ggc28gYW55IGluLWZsaWdodCBzZW5kTWVzc2FnZSBza2lwcyBVSSB1cGRhdGVzIGZvciB0aGUgb2xkIHNlc3Npb25cbiAgICB0aGlzLnZpZXdFcG9jaCsrO1xuICAgIHRoaXMuc2V0UnVubmluZ1N0YXRlKGZhbHNlKTtcblxuICAgIGNvbnN0IHNlc3Npb24gPSBhd2FpdCB0aGlzLnNlc3Npb25TdG9yZS5jcmVhdGVTZXNzaW9uKCk7XG4gICAgdGhpcy5hY3RpdmVTZXNzaW9uID0gc2Vzc2lvbjtcblxuICAgIHRoaXMuc2Vzc2lvbkxhYmVsLnNldFRleHQoc2Vzc2lvbi5uYW1lKTtcbiAgICB0aGlzLmZvbGRlckxhYmVsLmFkZENsYXNzKCdzZS1oaWRkZW4nKTtcbiAgICB0aGlzLmZvbGRlckxhYmVsLmVtcHR5KCk7XG4gICAgdGhpcy5vdXRwdXRFbC5lbXB0eSgpO1xuICAgIHRoaXMuYXBwZW5kTWVzc2FnZSgnc3lzdGVtJywgJ1x1MjUwMFx1MjUwMFx1MjUwMCBOZXcgc2Vzc2lvbiBcdTI1MDBcdTI1MDBcdTI1MDAnLCBmYWxzZSk7XG5cbiAgICB0aGlzLnJlbmRlckNhcmRzQ29udGVudCgpO1xuICAgIHRoaXMuaW5wdXRFbC5mb2N1cygpO1xuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBzZW5kTWVzc2FnZSgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBjb25zdCBwcm9tcHQgPSB0aGlzLmlucHV0RWwudmFsdWUudHJpbSgpO1xuICAgIGlmICghcHJvbXB0IHx8IHRoaXMuaXNSdW5uaW5nKSByZXR1cm47XG5cbiAgICAvLyBBdXRvLWNyZWF0ZSBhIHNlc3Npb24gaWYgbm9uZSBhY3RpdmVcbiAgICBpZiAoIXRoaXMuYWN0aXZlU2Vzc2lvbikge1xuICAgICAgYXdhaXQgdGhpcy5uZXdTZXNzaW9uKCk7XG4gICAgfVxuICAgIGNvbnN0IHNlc3Npb24gPSB0aGlzLmFjdGl2ZVNlc3Npb24hO1xuICAgIGNvbnN0IGVwb2NoID0gdGhpcy52aWV3RXBvY2g7XG5cbiAgICAvKiogVHJ1ZSB3aGlsZSB0aGUgdXNlciBpcyBzdGlsbCB2aWV3aW5nIHRoZSBzZXNzaW9uIHRoYXQgZmlyZWQgdGhpcyBzZW5kLiAqL1xuICAgIGNvbnN0IGlzU3RpbGxWaWV3aW5nID0gKCkgPT4gdGhpcy52aWV3RXBvY2ggPT09IGVwb2NoO1xuXG4gICAgdGhpcy5pbnB1dEVsLnZhbHVlID0gJyc7XG4gICAgdGhpcy5zZXRSdW5uaW5nU3RhdGUodHJ1ZSk7XG4gICAgdGhpcy5hcHBlbmRNZXNzYWdlKCd1c2VyJywgcHJvbXB0KTtcbiAgICBhd2FpdCB0aGlzLnNlc3Npb25TdG9yZS5hZGRNZXNzYWdlKHNlc3Npb24uaWQsICd1c2VyJywgcHJvbXB0KTtcblxuICAgIC8vIENvbGxlY3QgYWxsIHRyYW5zaWVudCB0aGlua2luZy9zdHJlYW1pbmcgYnViYmxlcyBzbyB3ZSBjYW4gcmVtb3ZlIHRoZW0gb24gY29tcGxldGlvblxuICAgIGNvbnN0IHN0cmVhbUJ1YmJsZXM6IEhUTUxFbGVtZW50W10gPSBbXTtcbiAgICBsZXQgdGhpbmtpbmdUZXh0ID0gJyc7XG4gICAgbGV0IGN1cnJlbnRUaGlua2luZ0VsOiBIVE1MRWxlbWVudCB8IG51bGwgPSBudWxsO1xuXG4gICAgLy8gUGVyc2lzdGVudCBcIlRoaW5raW5nLi4uXCIgaW5kaWNhdG9yIFx1MjAxNCBhbHdheXMgc3RheXMgYXQgdGhlIGJvdHRvbVxuICAgIGNvbnN0IGluZGljYXRvckVsID0gdGhpcy5vdXRwdXRFbC5jcmVhdGVEaXYoeyBjbHM6ICdzZS1tZXNzYWdlIHNlLW1zZy10aGlua2luZy1pbmRpY2F0b3InIH0pO1xuICAgIGluZGljYXRvckVsLmNyZWF0ZVNwYW4oeyBjbHM6ICdzZS1yb2xlLWxhYmVsJywgdGV4dDogJ0NsYXVkZScgfSk7XG4gICAgaW5kaWNhdG9yRWwuY3JlYXRlRGl2KHsgY2xzOiAnc2UtbWVzc2FnZS1jb250ZW50JywgdGV4dDogJ1RoaW5raW5nLi4uJyB9KTtcbiAgICB0aGlzLm91dHB1dEVsLnNjcm9sbFRvcCA9IHRoaXMub3V0cHV0RWwuc2Nyb2xsSGVpZ2h0O1xuXG4gICAgY29uc3Qgb25TdHJlYW0gPSAoZXZlbnQ6IFN0cmVhbUV2ZW50KTogdm9pZCA9PiB7XG4gICAgICAvLyBJZiB0aGUgdXNlciBzd2l0Y2hlZCBhd2F5LCBza2lwIGFsbCBET00gdXBkYXRlcyAodGhlIHRhc2sga2VlcHMgcnVubmluZylcbiAgICAgIGlmICghaXNTdGlsbFZpZXdpbmcoKSkgcmV0dXJuO1xuXG4gICAgICBpZiAoZXZlbnQudHlwZSA9PT0gJ3RoaW5raW5nJykge1xuICAgICAgICB0aGlua2luZ1RleHQgKz0gZXZlbnQuY29udGVudDtcbiAgICAgICAgLy8gQ3JlYXRlIGEgbmV3IGJ1YmJsZSBmb3IgdGhlIGZpcnN0IHRoaW5raW5nIGNodW5rLCByZXVzZSBmb3Igc3Vic2VxdWVudFxuICAgICAgICBpZiAoIWN1cnJlbnRUaGlua2luZ0VsKSB7XG4gICAgICAgICAgY3VycmVudFRoaW5raW5nRWwgPSB0aGlzLmFwcGVuZFN0cmVhbUJ1YmJsZSgnJyk7XG4gICAgICAgICAgc3RyZWFtQnViYmxlcy5wdXNoKGN1cnJlbnRUaGlua2luZ0VsKTtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBjb250ZW50RWwgPSBjdXJyZW50VGhpbmtpbmdFbCEucXVlcnlTZWxlY3RvcignLnNlLW1lc3NhZ2UtY29udGVudCcpIGFzIEhUTUxFbGVtZW50O1xuICAgICAgICBjb25zdCBkaXNwbGF5ID0gdGhpbmtpbmdUZXh0Lmxlbmd0aCA+IDUwMFxuICAgICAgICAgID8gJ1x1MjAyNicgKyB0aGlua2luZ1RleHQuc2xpY2UoLTUwMClcbiAgICAgICAgICA6IHRoaW5raW5nVGV4dDtcbiAgICAgICAgY29udGVudEVsLnRleHRDb250ZW50ID0gZGlzcGxheTtcbiAgICAgICAgLy8gS2VlcCBpbmRpY2F0b3IgYXQgdGhlIGJvdHRvbVxuICAgICAgICB0aGlzLm91dHB1dEVsLmFwcGVuZENoaWxkKGluZGljYXRvckVsKTtcbiAgICAgICAgdGhpcy5vdXRwdXRFbC5zY3JvbGxUb3AgPSB0aGlzLm91dHB1dEVsLnNjcm9sbEhlaWdodDtcbiAgICAgIH0gZWxzZSBpZiAoZXZlbnQudHlwZSA9PT0gJ3Rvb2xfdXNlJykge1xuICAgICAgICAvLyBFYWNoIHRvb2wgdXNlIGdldHMgaXRzIG93biBidWJibGU7IHJlc2V0IHRoaW5raW5nIGFjY3VtdWxhdG9yIGZvciBuZXh0IGJsb2NrXG4gICAgICAgIGN1cnJlbnRUaGlua2luZ0VsID0gbnVsbDtcbiAgICAgICAgdGhpbmtpbmdUZXh0ID0gJyc7XG4gICAgICAgIGNvbnN0IHRvb2xFbCA9IHRoaXMuYXBwZW5kU3RyZWFtQnViYmxlKGBVc2luZyB0b29sOiAke2V2ZW50LnRvb2x9YCk7XG4gICAgICAgIHN0cmVhbUJ1YmJsZXMucHVzaCh0b29sRWwpO1xuICAgICAgICB0aGlzLm91dHB1dEVsLmFwcGVuZENoaWxkKGluZGljYXRvckVsKTtcbiAgICAgICAgdGhpcy5vdXRwdXRFbC5zY3JvbGxUb3AgPSB0aGlzLm91dHB1dEVsLnNjcm9sbEhlaWdodDtcbiAgICAgIH0gZWxzZSBpZiAoZXZlbnQudHlwZSA9PT0gJ3RleHQnKSB7XG4gICAgICAgIC8vIFRleHQgYXJyaXZpbmcgbWVhbnMgYSBuZXcgdHVybiBvZiBvdXRwdXQ7IHJlc2V0IHRoaW5raW5nIGZvciBuZXh0IHJvdW5kXG4gICAgICAgIGN1cnJlbnRUaGlua2luZ0VsID0gbnVsbDtcbiAgICAgICAgdGhpbmtpbmdUZXh0ID0gJyc7XG4gICAgICAgIGNvbnN0IHRleHRFbCA9IHRoaXMuYXBwZW5kU3RyZWFtQnViYmxlKGV2ZW50LmNvbnRlbnQpO1xuICAgICAgICBzdHJlYW1CdWJibGVzLnB1c2godGV4dEVsKTtcbiAgICAgICAgdGhpcy5vdXRwdXRFbC5hcHBlbmRDaGlsZChpbmRpY2F0b3JFbCk7XG4gICAgICAgIHRoaXMub3V0cHV0RWwuc2Nyb2xsVG9wID0gdGhpcy5vdXRwdXRFbC5zY3JvbGxIZWlnaHQ7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHRyeSB7XG4gICAgICBjb25zdCBoYW5kbGUgPSB0aGlzLnRhc2tRdWV1ZS5zdWJtaXQocHJvbXB0LCB7XG4gICAgICAgIHByaW9yaXR5OiBQcmlvcml0eS5IaWdoLFxuICAgICAgICBzZXNzaW9uSWQ6IHNlc3Npb24uY2xhdWRlU2Vzc2lvbklkID8/IHVuZGVmaW5lZCxcbiAgICAgICAgY3dkOiBzZXNzaW9uLmZvbGRlckN3ZCA/PyB1bmRlZmluZWQsXG4gICAgICAgIG9uU3RyZWFtLFxuICAgICAgfSk7XG4gICAgICB0aGlzLnJ1bm5pbmdUYXNrcy5zZXQoc2Vzc2lvbi5pZCwgaGFuZGxlKTtcbiAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgaGFuZGxlLnByb21pc2U7XG5cbiAgICAgIC8vIC0tLSBBbHdheXMgcGVyc2lzdCB0byB0aGUgc3RvcmUgKHJlZ2FyZGxlc3Mgb2Ygd2hpY2ggc2Vzc2lvbiBpcyB2aWV3ZWQpIC0tLVxuXG4gICAgICBpZiAocmVzcG9uc2UuaXNfZXJyb3IpIHtcbiAgICAgICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUuYWRkTWVzc2FnZShzZXNzaW9uLmlkLCAnZXJyb3InLCByZXNwb25zZS5yZXN1bHQpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUuYWRkTWVzc2FnZShzZXNzaW9uLmlkLCAnYXNzaXN0YW50JywgcmVzcG9uc2UucmVzdWx0KTtcbiAgICAgICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUudXBkYXRlQ2xhdWRlU2Vzc2lvbklkKHNlc3Npb24uaWQsIHJlc3BvbnNlLnNlc3Npb25faWQpO1xuICAgICAgICBzZXNzaW9uLmNsYXVkZVNlc3Npb25JZCA9IHJlc3BvbnNlLnNlc3Npb25faWQ7XG4gICAgICAgIGF3YWl0IHRoaXMuZXh0cmFjdEFuZFNhdmVVc2FnZShzZXNzaW9uLmlkLCByZXNwb25zZSk7XG5cbiAgICAgICAgaWYgKHJlc3BvbnNlLnRvdGFsX2Nvc3RfdXNkICE9PSB1bmRlZmluZWQgfHwgcmVzcG9uc2UuY29zdF91c2QgIT09IHVuZGVmaW5lZCkge1xuICAgICAgICAgIGNvbnN0IGNvc3QgPSByZXNwb25zZS50b3RhbF9jb3N0X3VzZCA/PyByZXNwb25zZS5jb3N0X3VzZCA/PyAwO1xuICAgICAgICAgIGNvbnNvbGUuZGVidWcoYFtDaGF0UGFuZWxdIENvc3Q6ICQke2Nvc3QudG9GaXhlZCg0KX0sIER1cmF0aW9uOiAke3Jlc3BvbnNlLmR1cmF0aW9uX21zfW1zYCk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgLy8gLS0tIE9ubHkgdG91Y2ggdGhlIERPTSBpZiB0aGUgdXNlciBpcyBzdGlsbCB2aWV3aW5nIHRoaXMgc2Vzc2lvbiAtLS1cblxuICAgICAgaWYgKGlzU3RpbGxWaWV3aW5nKCkpIHtcbiAgICAgICAgZm9yIChjb25zdCBlbCBvZiBzdHJlYW1CdWJibGVzKSBlbC5yZW1vdmUoKTtcbiAgICAgICAgaW5kaWNhdG9yRWwucmVtb3ZlKCk7XG5cbiAgICAgICAgaWYgKHJlc3BvbnNlLmlzX2Vycm9yKSB7XG4gICAgICAgICAgdGhpcy5hcHBlbmRNZXNzYWdlKCdlcnJvcicsIGBDbGF1ZGUgZXJyb3I6ICR7cmVzcG9uc2UucmVzdWx0fWApO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMuYXBwZW5kTWVzc2FnZSgnYXNzaXN0YW50JywgcmVzcG9uc2UucmVzdWx0KTtcbiAgICAgICAgICB0aGlzLnNlc3Npb25MYWJlbC5zZXRUZXh0KHNlc3Npb24ubmFtZSk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgLy8gQ2FyZHMgYWx3YXlzIHJlZmxlY3QgYWxsIHNlc3Npb25zIFx1MjAxNCB1cGRhdGUgcmVnYXJkbGVzc1xuICAgICAgdGhpcy5yZW5kZXJDYXJkc0NvbnRlbnQoKTtcblxuICAgICAgLy8gRmlyZS1hbmQtZm9yZ2V0IGF1dG8tc3VtbWFyaXplIGNoZWNrIChkb2Vzbid0IGJsb2NrIHRoZSB1c2VyKVxuICAgICAgdGhpcy5tYXliZVRyaWdnZXJBdXRvU3VtbWFyaXplKHNlc3Npb24pO1xuICAgIH0gY2F0Y2ggKGVycikge1xuICAgICAgLy8gU2lsZW50bHkgc3dhbGxvdyBhYm9ydCBlcnJvcnMgKHBhbmVsIGNsb3NlZClcbiAgICAgIGlmIChlcnIgaW5zdGFuY2VvZiBUYXNrQWJvcnRFcnJvcikge1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIGNvbnN0IG1lc3NhZ2UgPSBlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyci5tZXNzYWdlIDogU3RyaW5nKGVycik7XG4gICAgICBhd2FpdCB0aGlzLnNlc3Npb25TdG9yZS5hZGRNZXNzYWdlKHNlc3Npb24uaWQsICdlcnJvcicsIG1lc3NhZ2UpO1xuXG4gICAgICBpZiAoaXNTdGlsbFZpZXdpbmcoKSkge1xuICAgICAgICBmb3IgKGNvbnN0IGVsIG9mIHN0cmVhbUJ1YmJsZXMpIGVsLnJlbW92ZSgpO1xuICAgICAgICBpbmRpY2F0b3JFbC5yZW1vdmUoKTtcbiAgICAgICAgdGhpcy5hcHBlbmRNZXNzYWdlKCdlcnJvcicsIGBGYWlsZWQgdG8gcnVuIGNsYXVkZTogJHttZXNzYWdlfWApO1xuICAgICAgICBuZXcgTm90aWNlKGBTdG9yeSBFbmdpbmUgZXJyb3I6ICR7bWVzc2FnZX1gLCA1MDAwKTtcbiAgICAgIH1cbiAgICB9IGZpbmFsbHkge1xuICAgICAgdGhpcy5ydW5uaW5nVGFza3MuZGVsZXRlKHNlc3Npb24uaWQpO1xuXG4gICAgICAvLyBPbmx5IHJlc2V0IHJ1bm5pbmcgc3RhdGUgaWYgdGhlIHVzZXIgaXMgc3RpbGwgdmlld2luZyB0aGlzIHNlc3Npb25cbiAgICAgIGlmIChpc1N0aWxsVmlld2luZygpKSB7XG4gICAgICAgIHRoaXMuc2V0UnVubmluZ1N0YXRlKGZhbHNlKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyAtLS0gVUkgSGVscGVycyAtLS1cblxuICBwcml2YXRlIGFwcGVuZE1lc3NhZ2UoXG4gICAgcm9sZTogJ3VzZXInIHwgJ2Fzc2lzdGFudCcgfCAnYXNzaXN0YW50LXRoaW5raW5nJyB8ICdzeXN0ZW0nIHwgJ2Vycm9yJyxcbiAgICB0ZXh0OiBzdHJpbmcsXG4gICAgX3BlcnNpc3QgPSB0cnVlLFxuICApOiBIVE1MRWxlbWVudCB7XG4gICAgY29uc3QgbXNnRWwgPSB0aGlzLm91dHB1dEVsLmNyZWF0ZURpdih7IGNsczogYHNlLW1lc3NhZ2Ugc2UtbXNnLSR7cm9sZX1gIH0pO1xuXG4gICAgY29uc3Qgcm9sZUxhYmVsczogUmVjb3JkPHN0cmluZywgc3RyaW5nPiA9IHtcbiAgICAgIHVzZXI6ICdZb3UnLFxuICAgICAgYXNzaXN0YW50OiAnQ2xhdWRlJyxcbiAgICAgICdhc3Npc3RhbnQtdGhpbmtpbmcnOiAnQ2xhdWRlJyxcbiAgICAgIHN5c3RlbTogJycsXG4gICAgICBlcnJvcjogJ0Vycm9yJyxcbiAgICB9O1xuXG4gICAgY29uc3QgbGFiZWwgPSByb2xlTGFiZWxzW3JvbGVdO1xuICAgIGlmIChsYWJlbCkge1xuICAgICAgbXNnRWwuY3JlYXRlU3Bhbih7IGNsczogJ3NlLXJvbGUtbGFiZWwnLCB0ZXh0OiBsYWJlbCB9KTtcbiAgICB9XG5cbiAgICBjb25zdCBjb250ZW50RWwgPSBtc2dFbC5jcmVhdGVEaXYoeyBjbHM6ICdzZS1tZXNzYWdlLWNvbnRlbnQnIH0pO1xuXG4gICAgaWYgKHJvbGUgPT09ICdhc3Npc3RhbnQnKSB7XG4gICAgICBNYXJrZG93blJlbmRlcmVyLnJlbmRlcih0aGlzLmFwcCwgdGV4dCwgY29udGVudEVsLCAnJywgdGhpcy5wbHVnaW4pO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb250ZW50RWwudGV4dENvbnRlbnQgPSB0ZXh0O1xuICAgIH1cblxuICAgIHRoaXMub3V0cHV0RWwuc2Nyb2xsVG9wID0gdGhpcy5vdXRwdXRFbC5zY3JvbGxIZWlnaHQ7XG4gICAgcmV0dXJuIG1zZ0VsO1xuICB9XG5cbiAgLyoqIEFwcGVuZCBhIG11dGVkIHRoaW5raW5nLXN0eWxlIGJ1YmJsZSBmb3Igc3RyZWFtaW5nIGV2ZW50cy4gKi9cbiAgcHJpdmF0ZSBhcHBlbmRTdHJlYW1CdWJibGUodGV4dDogc3RyaW5nKTogSFRNTEVsZW1lbnQge1xuICAgIGNvbnN0IG1zZ0VsID0gdGhpcy5vdXRwdXRFbC5jcmVhdGVEaXYoeyBjbHM6ICdzZS1tZXNzYWdlIHNlLW1zZy1hc3Npc3RhbnQtdGhpbmtpbmcnIH0pO1xuICAgIG1zZ0VsLmNyZWF0ZVNwYW4oeyBjbHM6ICdzZS1yb2xlLWxhYmVsJywgdGV4dDogJ0NsYXVkZScgfSk7XG4gICAgbXNnRWwuY3JlYXRlRGl2KHsgY2xzOiAnc2UtbWVzc2FnZS1jb250ZW50JywgdGV4dCB9KTtcbiAgICB0aGlzLm91dHB1dEVsLnNjcm9sbFRvcCA9IHRoaXMub3V0cHV0RWwuc2Nyb2xsSGVpZ2h0O1xuICAgIHJldHVybiBtc2dFbDtcbiAgfVxuXG4gIHByaXZhdGUgc2V0UnVubmluZ1N0YXRlKHJ1bm5pbmc6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLmlzUnVubmluZyA9IHJ1bm5pbmc7XG4gICAgdGhpcy5zZW5kQnRuLmRpc2FibGVkID0gcnVubmluZztcbiAgICB0aGlzLnNlbmRCdG4uc2V0VGV4dChydW5uaW5nID8gJy4uLicgOiAnU2VuZCcpO1xuICAgIHRoaXMuaW5wdXRFbC5kaXNhYmxlZCA9IHJ1bm5pbmc7XG4gIH1cblxuICAvKipcbiAgICogVXBkYXRlIGp1c3QgdGhlIHRpbWVzdGFtcCBzcGFucyBpbiBzZXNzaW9uIGNhcmRzIHdpdGhvdXQgYSBmdWxsIHJlLXJlbmRlci5cbiAgICogQ2FsbGVkIG9uIGEgMzAtc2Vjb25kIGludGVydmFsIHNvIFwianVzdCBub3dcIiAvIFwiMm0gYWdvXCIgc3RheSBjdXJyZW50LlxuICAgKi9cbiAgcHJpdmF0ZSByZWZyZXNoVGltZXN0YW1wcygpOiB2b2lkIHtcbiAgICBjb25zdCBzcGFucyA9IHRoaXMuY2FyZHNDb250ZW50RWwucXVlcnlTZWxlY3RvckFsbCgnW2RhdGEtdGltZXN0YW1wXScpO1xuICAgIGZvciAoY29uc3Qgc3BhbiBvZiBBcnJheS5mcm9tKHNwYW5zKSkge1xuICAgICAgY29uc3QgdHMgPSBOdW1iZXIoc3Bhbi5nZXRBdHRyaWJ1dGUoJ2RhdGEtdGltZXN0YW1wJykpO1xuICAgICAgaWYgKHRzKSB7XG4gICAgICAgIHNwYW4udGV4dENvbnRlbnQgPSB0aGlzLmZvcm1hdFJlbGF0aXZlVGltZSh0cyk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgLyoqXG4gICAqIEV4dHJhY3QgY29udGV4dCB1c2FnZSBmcm9tIGEgQ2xhdWRlIHJlc3BvbnNlIGFuZCBwZXJzaXN0IGl0IHRvIHRoZSBzZXNzaW9uLlxuICAgKi9cbiAgcHJpdmF0ZSBhc3luYyBleHRyYWN0QW5kU2F2ZVVzYWdlKHNlc3Npb25JZDogc3RyaW5nLCByZXNwb25zZTogQ2xhdWRlUmVzcG9uc2UpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBpZiAoIXJlc3BvbnNlLnVzYWdlIHx8ICFyZXNwb25zZS5tb2RlbFVzYWdlKSByZXR1cm47XG5cbiAgICAvLyBGaW5kIHRoZSBjb250ZXh0IHdpbmRvdyBmcm9tIHRoZSBmaXJzdCAodXN1YWxseSBvbmx5KSBtb2RlbCBlbnRyeVxuICAgIGNvbnN0IG1vZGVscyA9IE9iamVjdC52YWx1ZXMocmVzcG9uc2UubW9kZWxVc2FnZSk7XG4gICAgY29uc3QgY29udGV4dFdpbmRvdyA9IG1vZGVscy5sZW5ndGggPiAwID8gbW9kZWxzWzBdLmNvbnRleHRXaW5kb3cgOiAyMDBfMDAwO1xuXG4gICAgY29uc3QgdXNhZ2U6IENvbnRleHRVc2FnZSA9IHtcbiAgICAgIGlucHV0VG9rZW5zOiByZXNwb25zZS51c2FnZS5pbnB1dF90b2tlbnMsXG4gICAgICBvdXRwdXRUb2tlbnM6IHJlc3BvbnNlLnVzYWdlLm91dHB1dF90b2tlbnMsXG4gICAgICBjYWNoZVJlYWRUb2tlbnM6IHJlc3BvbnNlLnVzYWdlLmNhY2hlX3JlYWRfaW5wdXRfdG9rZW5zLFxuICAgICAgY2FjaGVDcmVhdGlvblRva2VuczogcmVzcG9uc2UudXNhZ2UuY2FjaGVfY3JlYXRpb25faW5wdXRfdG9rZW5zLFxuICAgICAgY29udGV4dFdpbmRvdyxcbiAgICAgIHRvdGFsQ29zdFVzZDogcmVzcG9uc2UudG90YWxfY29zdF91c2QgPz8gcmVzcG9uc2UuY29zdF91c2QgPz8gMCxcbiAgICB9O1xuXG4gICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUudXBkYXRlQ29udGV4dFVzYWdlKHNlc3Npb25JZCwgdXNhZ2UpO1xuXG4gICAgLy8gVXBkYXRlIGxvY2FsIHJlZmVyZW5jZSB0b29cbiAgICBjb25zdCBzZXNzaW9uID0gdGhpcy5zZXNzaW9uU3RvcmUuZ2V0U2Vzc2lvbihzZXNzaW9uSWQpO1xuICAgIGlmIChzZXNzaW9uKSBzZXNzaW9uLmNvbnRleHRVc2FnZSA9IHVzYWdlO1xuICB9XG5cbiAgcHJpdmF0ZSBmb3JtYXRUb2tlbkNvdW50KHRva2VuczogbnVtYmVyKTogc3RyaW5nIHtcbiAgICBpZiAodG9rZW5zID49IDFfMDAwXzAwMCkgcmV0dXJuIGAkeyh0b2tlbnMgLyAxXzAwMF8wMDApLnRvRml4ZWQoMSl9TWA7XG4gICAgaWYgKHRva2VucyA+PSAxXzAwMCkgcmV0dXJuIGAkeyh0b2tlbnMgLyAxXzAwMCkudG9GaXhlZCgxKX1rYDtcbiAgICByZXR1cm4gU3RyaW5nKHRva2Vucyk7XG4gIH1cblxuICBwcml2YXRlIGZvcm1hdFJlbGF0aXZlVGltZSh0aW1lc3RhbXA6IG51bWJlcik6IHN0cmluZyB7XG4gICAgY29uc3QgZGlmZiA9IERhdGUubm93KCkgLSB0aW1lc3RhbXA7XG4gICAgY29uc3QgbWlucyA9IE1hdGguZmxvb3IoZGlmZiAvIDYwXzAwMCk7XG4gICAgaWYgKG1pbnMgPCAxKSByZXR1cm4gJ2p1c3Qgbm93JztcbiAgICBpZiAobWlucyA8IDYwKSByZXR1cm4gYCR7bWluc31tIGFnb2A7XG4gICAgY29uc3QgaG91cnMgPSBNYXRoLmZsb29yKG1pbnMgLyA2MCk7XG4gICAgaWYgKGhvdXJzIDwgMjQpIHJldHVybiBgJHtob3Vyc31oIGFnb2A7XG4gICAgY29uc3QgZGF5cyA9IE1hdGguZmxvb3IoaG91cnMgLyAyNCk7XG4gICAgaWYgKGRheXMgPCA3KSByZXR1cm4gYCR7ZGF5c31kIGFnb2A7XG4gICAgcmV0dXJuIG5ldyBEYXRlKHRpbWVzdGFtcCkudG9Mb2NhbGVEYXRlU3RyaW5nKCk7XG4gIH1cblxuICAvKipcbiAgICogU3RhcnQgYSBuZXcgY2hhdCBzZXNzaW9uIHNjb3BlZCB0byBhIHZhdWx0IGZvbGRlci5cbiAgICovXG4gIGFzeW5jIHN0YXJ0Rm9sZGVyU2Vzc2lvbihhYnNvbHV0ZVBhdGg6IHN0cmluZywgZGlzcGxheVBhdGg6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xuICAgIGF3YWl0IHRoaXMubmV3U2Vzc2lvbigpO1xuICAgIGNvbnN0IHNlc3Npb24gPSB0aGlzLmFjdGl2ZVNlc3Npb24hO1xuICAgIGF3YWl0IHRoaXMuc2Vzc2lvblN0b3JlLnVwZGF0ZUZvbGRlckNvbnRleHQoc2Vzc2lvbi5pZCwgYWJzb2x1dGVQYXRoLCBkaXNwbGF5UGF0aCk7XG4gICAgc2Vzc2lvbi5mb2xkZXJDd2QgPSBhYnNvbHV0ZVBhdGg7XG4gICAgc2Vzc2lvbi5mb2xkZXJEaXNwbGF5UGF0aCA9IGRpc3BsYXlQYXRoO1xuXG4gICAgdGhpcy5mb2xkZXJMYWJlbC5lbXB0eSgpO1xuICAgIHRoaXMuZm9sZGVyTGFiZWwuY3JlYXRlU3Bhbih7IHRleHQ6IGBcdUQ4M0RcdURDQzEgJHtkaXNwbGF5UGF0aH1gIH0pO1xuICAgIHRoaXMuZm9sZGVyTGFiZWwucmVtb3ZlQ2xhc3MoJ3NlLWhpZGRlbicpO1xuICAgIHRoaXMucmVuZGVyQ2FyZHNDb250ZW50KCk7XG4gICAgdGhpcy5pbnB1dEVsLmZvY3VzKCk7XG4gIH1cblxuICAvKiogVXBkYXRlIHRoZSBpbnB1dCBwbGFjZWhvbGRlciB0ZXh0IGJhc2VkIG9uIHRoZSBjdXJyZW50IHNlbmQga2V5IGJpbmRpbmcuICovXG4gIHByaXZhdGUgdXBkYXRlSW5wdXRQbGFjZWhvbGRlcigpOiB2b2lkIHtcbiAgICBjb25zdCBoaW50ID0gdGhpcy5wbHVnaW4uc2V0dGluZ3Muc2VuZEtleUJpbmRpbmcgPT09ICdlbnRlcidcbiAgICAgID8gJ0VudGVyIHRvIHNlbmQsIFNoaWZ0K0VudGVyIGZvciBuZXdsaW5lJ1xuICAgICAgOiAnQ21kL0N0cmwrRW50ZXIgdG8gc2VuZCwgRW50ZXIgZm9yIG5ld2xpbmUnO1xuICAgIHRoaXMuaW5wdXRFbC5zZXRBdHRyaWJ1dGUoJ3BsYWNlaG9sZGVyJywgYEFzayBDbGF1ZGUgc29tZXRoaW5nLi4uICgke2hpbnR9KWApO1xuICB9XG5cbiAgLyoqIENhbGxlZCBmcm9tIG1haW4udHMgd2hlbiBzZXR0aW5ncyBjaGFuZ2Ugc28gdGhlIHBhbmVsIHVwZGF0ZXMgbGl2ZS4gKi9cbiAgcmVmcmVzaFNldHRpbmdzKCk6IHZvaWQge1xuICAgIHRoaXMudXBkYXRlSW5wdXRQbGFjZWhvbGRlcigpO1xuICB9XG5cbiAgLyoqXG4gICAqIEdlbmVyYXRlIGEgb25lLXNlbnRlbmNlIHN1bW1hcnkgZm9yIGEgc2Vzc2lvbiBieSBkaXNwYXRjaGluZyB0byBDbGF1ZGUuXG4gICAqIEZpcmUtYW5kLWZvcmdldCBzYWZlIFx1MjAxNCBmYWlsdXJlcyBhcmUgbG9nZ2VkIGJ1dCBkb24ndCBhZmZlY3QgdGhlIHVzZXIuXG4gICAqL1xuICBwcml2YXRlIGFzeW5jIGdlbmVyYXRlU3VtbWFyeShzZXNzaW9uOiBDaGF0U2Vzc2lvbik6IFByb21pc2U8dm9pZD4ge1xuICAgIGNvbnN0IG5vblN5c3RlbSA9IHNlc3Npb24ubWVzc2FnZXMuZmlsdGVyKG0gPT4gbS5yb2xlICE9PSAnc3lzdGVtJyk7XG4gICAgaWYgKG5vblN5c3RlbS5sZW5ndGggPT09IDApIHJldHVybjtcblxuICAgIGNvbnN0IGNvbnZlcnNhdGlvbiA9IG5vblN5c3RlbVxuICAgICAgLm1hcChtID0+IGAke20ucm9sZX06ICR7bS50ZXh0fWApXG4gICAgICAuam9pbignXFxuXFxuJyk7XG5cbiAgICBjb25zdCBwcm9tcHQgPSBzdW1tYXJpemVTZXNzaW9uUHJvbXB0KGNvbnZlcnNhdGlvbik7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGhhbmRsZSA9IHRoaXMudGFza1F1ZXVlLnN1Ym1pdChwcm9tcHQsIHsgcHJpb3JpdHk6IFByaW9yaXR5LkJhY2tncm91bmQgfSk7XG4gICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGhhbmRsZS5wcm9taXNlO1xuICAgICAgaWYgKCFyZXNwb25zZS5pc19lcnJvcikge1xuICAgICAgICBjb25zdCBzdW1tYXJ5ID0gcmVzcG9uc2UucmVzdWx0LnRyaW0oKTtcbiAgICAgICAgYXdhaXQgdGhpcy5zZXNzaW9uU3RvcmUudXBkYXRlU3VtbWFyeShzZXNzaW9uLmlkLCBzdW1tYXJ5KTtcbiAgICAgICAgc2Vzc2lvbi5zdW1tYXJ5ID0gc3VtbWFyeTtcbiAgICAgICAgdGhpcy5yZW5kZXJDYXJkc0NvbnRlbnQoKTtcbiAgICAgIH1cbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGNvbnNvbGUud2FybignW0NoYXRQYW5lbF0gQXV0by1zdW1tYXJpemUgZmFpbGVkOicsIGVycik7XG4gICAgfVxuICB9XG5cbiAgLyoqXG4gICAqIENoZWNrIHdoZXRoZXIgYXV0by1zdW1tYXJpemUgc2hvdWxkIGZpcmUgZm9yIHRoaXMgc2Vzc2lvbixcbiAgICogYW5kIHRyaWdnZXIgaXQgaWYgc28uIENhbGxlZCBmaXJlLWFuZC1mb3JnZXQgYWZ0ZXIgc2VuZE1lc3NhZ2UuXG4gICAqL1xuICBwcml2YXRlIG1heWJlVHJpZ2dlckF1dG9TdW1tYXJpemUoc2Vzc2lvbjogQ2hhdFNlc3Npb24pOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMucGx1Z2luLnNldHRpbmdzLmF1dG9TdW1tYXJpemUpIHJldHVybjtcblxuICAgIGNvbnN0IG5vblN5c3RlbSA9IHNlc3Npb24ubWVzc2FnZXMuZmlsdGVyKG0gPT4gbS5yb2xlICE9PSAnc3lzdGVtJyk7XG4gICAgY29uc3QgdGhyZXNob2xkID0gdGhpcy5wbHVnaW4uc2V0dGluZ3MuYXV0b1N1bW1hcml6ZVRocmVzaG9sZDtcblxuICAgIGlmIChub25TeXN0ZW0ubGVuZ3RoID4gMCAmJiBub25TeXN0ZW0ubGVuZ3RoICUgdGhyZXNob2xkID09PSAwKSB7XG4gICAgICAvLyBGaXJlLWFuZC1mb3JnZXQgXHUyMDE0IGRvbid0IGJsb2NrIHRoZSB1c2VyXG4gICAgICB0aGlzLmdlbmVyYXRlU3VtbWFyeShzZXNzaW9uKTtcbiAgICB9XG4gIH1cbn1cbiIsICIvKipcclxuICogU2Vzc2lvblN0b3JlLnRzIFx1MjAxNCBDaGF0IHNlc3Npb24gcGVyc2lzdGVuY2UgYW5kIG1hbmFnZW1lbnQuXHJcbiAqXHJcbiAqIFN0b3JlcyBjaGF0IHNlc3Npb25zIChtZXNzYWdlcywgbWV0YWRhdGEpIGluIHRoZSBwbHVnaW4ncyBkYXRhIHN0b3JlLlxyXG4gKiBFYWNoIHNlc3Npb24gaGFzIGFuIElELCBkaXNwbGF5IG5hbWUsIHRpbWVzdGFtcHMsIGFuZCBhIG1lc3NhZ2UgaGlzdG9yeS5cclxuICogVGhlIENoYXRQYW5lbCBkZWxlZ2F0ZXMgYWxsIHNlc3Npb24gQ1JVRCB0byB0aGlzIGNsYXNzLlxyXG4gKi9cclxuXHJcbmltcG9ydCB0eXBlIFN0b3J5RW5naW5lUGx1Z2luIGZyb20gJy4uL21haW4nO1xyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIFR5cGVzXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuZXhwb3J0IGludGVyZmFjZSBDaGF0TWVzc2FnZSB7XHJcbiAgcm9sZTogJ3VzZXInIHwgJ2Fzc2lzdGFudCcgfCAnc3lzdGVtJyB8ICdlcnJvcic7XHJcbiAgdGV4dDogc3RyaW5nO1xyXG4gIHRpbWVzdGFtcDogbnVtYmVyO1xyXG59XHJcblxyXG4vKiogU25hcHNob3Qgb2YgY29udGV4dCB3aW5kb3cgdXNhZ2UgYWZ0ZXIgdGhlIGxhc3QgQ2xhdWRlIHJlc3BvbnNlLiAqL1xyXG5leHBvcnQgaW50ZXJmYWNlIENvbnRleHRVc2FnZSB7XHJcbiAgLyoqIFRvdGFsIGlucHV0ICsgb3V0cHV0IHRva2VucyB1c2VkIGluIHRoZSBsYXN0IHJlc3BvbnNlLiAqL1xyXG4gIGlucHV0VG9rZW5zOiBudW1iZXI7XHJcbiAgb3V0cHV0VG9rZW5zOiBudW1iZXI7XHJcbiAgY2FjaGVSZWFkVG9rZW5zOiBudW1iZXI7XHJcbiAgY2FjaGVDcmVhdGlvblRva2VuczogbnVtYmVyO1xyXG4gIC8qKiBUaGUgY29udGV4dCB3aW5kb3cgc2l6ZSBmb3IgdGhlIG1vZGVsIHVzZWQuICovXHJcbiAgY29udGV4dFdpbmRvdzogbnVtYmVyO1xyXG4gIC8qKiBDdW11bGF0aXZlIGNvc3QgZm9yIHRoaXMgc2Vzc2lvbiBpbiBVU0QuICovXHJcbiAgdG90YWxDb3N0VXNkOiBudW1iZXI7XHJcbn1cclxuXHJcbmV4cG9ydCBpbnRlcmZhY2UgQ2hhdFNlc3Npb24ge1xyXG4gIGlkOiBzdHJpbmc7XHJcbiAgbmFtZTogc3RyaW5nO1xyXG4gIGNyZWF0ZWRBdDogbnVtYmVyO1xyXG4gIGxhc3RBY3RpdmVBdDogbnVtYmVyO1xyXG4gIC8qKiBDbGF1ZGUgc2Vzc2lvbiBJRCBmb3IgcmVzdW1pbmcgY29udmVyc2F0aW9ucy4gKi9cclxuICBjbGF1ZGVTZXNzaW9uSWQ6IHN0cmluZyB8IG51bGw7XHJcbiAgLyoqIElmIHNjb3BlZCB0byBhIGZvbGRlciwgdGhlIGFic29sdXRlIHBhdGguICovXHJcbiAgZm9sZGVyQ3dkOiBzdHJpbmcgfCBudWxsO1xyXG4gIC8qKiBWYXVsdC1yZWxhdGl2ZSBkaXNwbGF5IHBhdGggZm9yIGZvbGRlciBzZXNzaW9ucy4gKi9cclxuICBmb2xkZXJEaXNwbGF5UGF0aDogc3RyaW5nIHwgbnVsbDtcclxuICBtZXNzYWdlczogQ2hhdE1lc3NhZ2VbXTtcclxuICAvKiogTGF0ZXN0IGNvbnRleHQgdXNhZ2Ugc25hcHNob3QsIHVwZGF0ZWQgYWZ0ZXIgZWFjaCBDbGF1ZGUgcmVzcG9uc2UuICovXHJcbiAgY29udGV4dFVzYWdlOiBDb250ZXh0VXNhZ2UgfCBudWxsO1xyXG4gIC8qKiBPbmUtc2VudGVuY2Ugc3VtbWFyeSBvZiB0aGUgY29udmVyc2F0aW9uLCBnZW5lcmF0ZWQgYnkgQ2xhdWRlLiAqL1xyXG4gIHN1bW1hcnk6IHN0cmluZyB8IG51bGw7XHJcbn1cclxuXHJcbmludGVyZmFjZSBTZXNzaW9uRGF0YSB7XHJcbiAgc2Vzc2lvbnM6IENoYXRTZXNzaW9uW107XHJcbiAgYWN0aXZlU2Vzc2lvbklkOiBzdHJpbmcgfCBudWxsO1xyXG59XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gU2Vzc2lvblN0b3JlXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuZXhwb3J0IGNsYXNzIFNlc3Npb25TdG9yZSB7XHJcbiAgcHJpdmF0ZSBwbHVnaW46IFN0b3J5RW5naW5lUGx1Z2luO1xyXG4gIHByaXZhdGUgZGF0YTogU2Vzc2lvbkRhdGEgPSB7IHNlc3Npb25zOiBbXSwgYWN0aXZlU2Vzc2lvbklkOiBudWxsIH07XHJcblxyXG4gIGNvbnN0cnVjdG9yKHBsdWdpbjogU3RvcnlFbmdpbmVQbHVnaW4pIHtcclxuICAgIHRoaXMucGx1Z2luID0gcGx1Z2luO1xyXG4gIH1cclxuXHJcbiAgLyoqIExvYWQgc2Vzc2lvbiBkYXRhIGZyb20gcGx1Z2luIHN0b3JhZ2UuIENhbGwgb25jZSBvbiBwbHVnaW4gbG9hZC4gKi9cclxuICBhc3luYyBsb2FkKCk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgY29uc3QgcmF3ID0gYXdhaXQgdGhpcy5wbHVnaW4ubG9hZERhdGEoKTtcclxuICAgIGlmIChyYXc/LnNlc3Npb25EYXRhKSB7XHJcbiAgICAgIHRoaXMuZGF0YSA9IHJhdy5zZXNzaW9uRGF0YTtcclxuICAgIH1cclxuICB9XHJcblxyXG4gIC8qKiBQZXJzaXN0IGN1cnJlbnQgc2Vzc2lvbiBkYXRhLiAqL1xyXG4gIHByaXZhdGUgYXN5bmMgc2F2ZSgpOiBQcm9taXNlPHZvaWQ+IHtcclxuICAgIGNvbnN0IHJhdyA9IChhd2FpdCB0aGlzLnBsdWdpbi5sb2FkRGF0YSgpKSA/PyB7fTtcclxuICAgIHJhdy5zZXNzaW9uRGF0YSA9IHRoaXMuZGF0YTtcclxuICAgIGF3YWl0IHRoaXMucGx1Z2luLnNhdmVEYXRhKHJhdyk7XHJcbiAgfVxyXG5cclxuICAvKiogR2V0IGFsbCBzZXNzaW9ucywgbW9zdCByZWNlbnQgZmlyc3QuICovXHJcbiAgZ2V0U2Vzc2lvbnMoKTogQ2hhdFNlc3Npb25bXSB7XHJcbiAgICByZXR1cm4gWy4uLnRoaXMuZGF0YS5zZXNzaW9uc10uc29ydCgoYSwgYikgPT4gYi5sYXN0QWN0aXZlQXQgLSBhLmxhc3RBY3RpdmVBdCk7XHJcbiAgfVxyXG5cclxuICAvKiogR2V0IGEgc2Vzc2lvbiBieSBJRC4gKi9cclxuICBnZXRTZXNzaW9uKGlkOiBzdHJpbmcpOiBDaGF0U2Vzc2lvbiB8IHVuZGVmaW5lZCB7XHJcbiAgICByZXR1cm4gdGhpcy5kYXRhLnNlc3Npb25zLmZpbmQocyA9PiBzLmlkID09PSBpZCk7XHJcbiAgfVxyXG5cclxuICAvKiogR2V0IHRoZSBhY3RpdmUgc2Vzc2lvbiBJRC4gKi9cclxuICBnZXRBY3RpdmVTZXNzaW9uSWQoKTogc3RyaW5nIHwgbnVsbCB7XHJcbiAgICByZXR1cm4gdGhpcy5kYXRhLmFjdGl2ZVNlc3Npb25JZDtcclxuICB9XHJcblxyXG4gIC8qKiBTZXQgdGhlIGFjdGl2ZSBzZXNzaW9uIElELiAqL1xyXG4gIGFzeW5jIHNldEFjdGl2ZVNlc3Npb25JZChpZDogc3RyaW5nIHwgbnVsbCk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgdGhpcy5kYXRhLmFjdGl2ZVNlc3Npb25JZCA9IGlkO1xyXG4gICAgYXdhaXQgdGhpcy5zYXZlKCk7XHJcbiAgfVxyXG5cclxuICAvKiogQ3JlYXRlIGEgbmV3IHNlc3Npb24gYW5kIHJldHVybiBpdC4gKi9cclxuICBhc3luYyBjcmVhdGVTZXNzaW9uKG5hbWU/OiBzdHJpbmcpOiBQcm9taXNlPENoYXRTZXNzaW9uPiB7XHJcbiAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgY29uc3Qgc2Vzc2lvbjogQ2hhdFNlc3Npb24gPSB7XHJcbiAgICAgIGlkOiB0aGlzLmdlbmVyYXRlSWQoKSxcclxuICAgICAgbmFtZTogbmFtZSA/PyB0aGlzLmdlbmVyYXRlRGVmYXVsdE5hbWUoKSxcclxuICAgICAgY3JlYXRlZEF0OiBub3csXHJcbiAgICAgIGxhc3RBY3RpdmVBdDogbm93LFxyXG4gICAgICBjbGF1ZGVTZXNzaW9uSWQ6IG51bGwsXHJcbiAgICAgIGZvbGRlckN3ZDogbnVsbCxcclxuICAgICAgZm9sZGVyRGlzcGxheVBhdGg6IG51bGwsXHJcbiAgICAgIG1lc3NhZ2VzOiBbXSxcclxuICAgICAgY29udGV4dFVzYWdlOiBudWxsLFxyXG4gICAgICBzdW1tYXJ5OiBudWxsLFxyXG4gICAgfTtcclxuICAgIHRoaXMuZGF0YS5zZXNzaW9ucy5wdXNoKHNlc3Npb24pO1xyXG4gICAgdGhpcy5kYXRhLmFjdGl2ZVNlc3Npb25JZCA9IHNlc3Npb24uaWQ7XHJcbiAgICBhd2FpdCB0aGlzLnNhdmUoKTtcclxuICAgIHJldHVybiBzZXNzaW9uO1xyXG4gIH1cclxuXHJcbiAgLyoqIEFkZCBhIG1lc3NhZ2UgdG8gYSBzZXNzaW9uIGFuZCBwZXJzaXN0LiAqL1xyXG4gIGFzeW5jIGFkZE1lc3NhZ2Uoc2Vzc2lvbklkOiBzdHJpbmcsIHJvbGU6IENoYXRNZXNzYWdlWydyb2xlJ10sIHRleHQ6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgY29uc3Qgc2Vzc2lvbiA9IHRoaXMuZ2V0U2Vzc2lvbihzZXNzaW9uSWQpO1xyXG4gICAgaWYgKCFzZXNzaW9uKSByZXR1cm47XHJcbiAgICBzZXNzaW9uLm1lc3NhZ2VzLnB1c2goeyByb2xlLCB0ZXh0LCB0aW1lc3RhbXA6IERhdGUubm93KCkgfSk7XHJcbiAgICBzZXNzaW9uLmxhc3RBY3RpdmVBdCA9IERhdGUubm93KCk7XHJcbiAgICBhd2FpdCB0aGlzLnNhdmUoKTtcclxuICB9XHJcblxyXG4gIC8qKiBVcGRhdGUgdGhlIENsYXVkZSBzZXNzaW9uIElEIGZvciByZXN1bWluZy4gKi9cclxuICBhc3luYyB1cGRhdGVDbGF1ZGVTZXNzaW9uSWQoc2Vzc2lvbklkOiBzdHJpbmcsIGNsYXVkZVNlc3Npb25JZDogc3RyaW5nKTogUHJvbWlzZTx2b2lkPiB7XHJcbiAgICBjb25zdCBzZXNzaW9uID0gdGhpcy5nZXRTZXNzaW9uKHNlc3Npb25JZCk7XHJcbiAgICBpZiAoIXNlc3Npb24pIHJldHVybjtcclxuICAgIHNlc3Npb24uY2xhdWRlU2Vzc2lvbklkID0gY2xhdWRlU2Vzc2lvbklkO1xyXG4gICAgYXdhaXQgdGhpcy5zYXZlKCk7XHJcbiAgfVxyXG5cclxuICAvKiogVXBkYXRlIGZvbGRlciBjb250ZXh0IGZvciBhIHNlc3Npb24uICovXHJcbiAgYXN5bmMgdXBkYXRlRm9sZGVyQ29udGV4dChzZXNzaW9uSWQ6IHN0cmluZywgYWJzb2x1dGVQYXRoOiBzdHJpbmcsIGRpc3BsYXlQYXRoOiBzdHJpbmcpOiBQcm9taXNlPHZvaWQ+IHtcclxuICAgIGNvbnN0IHNlc3Npb24gPSB0aGlzLmdldFNlc3Npb24oc2Vzc2lvbklkKTtcclxuICAgIGlmICghc2Vzc2lvbikgcmV0dXJuO1xyXG4gICAgc2Vzc2lvbi5mb2xkZXJDd2QgPSBhYnNvbHV0ZVBhdGg7XHJcbiAgICBzZXNzaW9uLmZvbGRlckRpc3BsYXlQYXRoID0gZGlzcGxheVBhdGg7XHJcbiAgICBhd2FpdCB0aGlzLnNhdmUoKTtcclxuICB9XHJcblxyXG4gIC8qKiBSZW5hbWUgYSBzZXNzaW9uLiAqL1xyXG4gIGFzeW5jIHJlbmFtZVNlc3Npb24oc2Vzc2lvbklkOiBzdHJpbmcsIG5hbWU6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgY29uc3Qgc2Vzc2lvbiA9IHRoaXMuZ2V0U2Vzc2lvbihzZXNzaW9uSWQpO1xyXG4gICAgaWYgKCFzZXNzaW9uKSByZXR1cm47XHJcbiAgICBzZXNzaW9uLm5hbWUgPSBuYW1lO1xyXG4gICAgYXdhaXQgdGhpcy5zYXZlKCk7XHJcbiAgfVxyXG5cclxuICAvKiogVXBkYXRlIGNvbnRleHQgdXNhZ2Ugc25hcHNob3QgZm9yIGEgc2Vzc2lvbi4gKi9cclxuICBhc3luYyB1cGRhdGVDb250ZXh0VXNhZ2Uoc2Vzc2lvbklkOiBzdHJpbmcsIHVzYWdlOiBDb250ZXh0VXNhZ2UpOiBQcm9taXNlPHZvaWQ+IHtcclxuICAgIGNvbnN0IHNlc3Npb24gPSB0aGlzLmdldFNlc3Npb24oc2Vzc2lvbklkKTtcclxuICAgIGlmICghc2Vzc2lvbikgcmV0dXJuO1xyXG4gICAgc2Vzc2lvbi5jb250ZXh0VXNhZ2UgPSB1c2FnZTtcclxuICAgIGF3YWl0IHRoaXMuc2F2ZSgpO1xyXG4gIH1cclxuXHJcbiAgLyoqIFVwZGF0ZSB0aGUgb25lLXNlbnRlbmNlIHN1bW1hcnkgZm9yIGEgc2Vzc2lvbi4gKi9cclxuICBhc3luYyB1cGRhdGVTdW1tYXJ5KHNlc3Npb25JZDogc3RyaW5nLCBzdW1tYXJ5OiBzdHJpbmcpOiBQcm9taXNlPHZvaWQ+IHtcclxuICAgIGNvbnN0IHNlc3Npb24gPSB0aGlzLmdldFNlc3Npb24oc2Vzc2lvbklkKTtcclxuICAgIGlmICghc2Vzc2lvbikgcmV0dXJuO1xyXG4gICAgc2Vzc2lvbi5zdW1tYXJ5ID0gc3VtbWFyeTtcclxuICAgIGF3YWl0IHRoaXMuc2F2ZSgpO1xyXG4gIH1cclxuXHJcbiAgLyoqIERlbGV0ZSBhIHNlc3Npb24uICovXHJcbiAgYXN5bmMgZGVsZXRlU2Vzc2lvbihzZXNzaW9uSWQ6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgdGhpcy5kYXRhLnNlc3Npb25zID0gdGhpcy5kYXRhLnNlc3Npb25zLmZpbHRlcihzID0+IHMuaWQgIT09IHNlc3Npb25JZCk7XHJcbiAgICBpZiAodGhpcy5kYXRhLmFjdGl2ZVNlc3Npb25JZCA9PT0gc2Vzc2lvbklkKSB7XHJcbiAgICAgIHRoaXMuZGF0YS5hY3RpdmVTZXNzaW9uSWQgPSBudWxsO1xyXG4gICAgfVxyXG4gICAgYXdhaXQgdGhpcy5zYXZlKCk7XHJcbiAgfVxyXG5cclxuICBwcml2YXRlIGdlbmVyYXRlSWQoKTogc3RyaW5nIHtcclxuICAgIHJldHVybiBgc2UtJHtEYXRlLm5vdygpLnRvU3RyaW5nKDM2KX0tJHtNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyLCA4KX1gO1xyXG4gIH1cclxuXHJcbiAgcHJpdmF0ZSBnZW5lcmF0ZURlZmF1bHROYW1lKCk6IHN0cmluZyB7XHJcbiAgICBjb25zdCBkID0gbmV3IERhdGUoKTtcclxuICAgIGNvbnN0IHBhZCA9IChuOiBudW1iZXIpID0+IG4udG9TdHJpbmcoKS5wYWRTdGFydCgyLCAnMCcpO1xyXG4gICAgcmV0dXJuIGBDaGF0ICR7cGFkKGQuZ2V0TW9udGgoKSArIDEpfS8ke3BhZChkLmdldERhdGUoKSl9ICR7cGFkKGQuZ2V0SG91cnMoKSl9OiR7cGFkKGQuZ2V0TWludXRlcygpKX1gO1xyXG4gIH1cclxufVxyXG4iLCAiLyoqXHJcbiAqIHByb21wdHMudHMgXHUyMDE0IFByb21wdCB0ZW1wbGF0ZXMgZm9yIGFsbCBjbGFzc2lmaWNhdGlvbiBhbmQgcHJvY2Vzc2luZyBwaXBlbGluZXMuXHJcbiAqXHJcbiAqIFByb21wdHMgYXJlIGNvbXBpbGVkIGluIGFzIGRlZmF1bHQgc3RyaW5ncyBhbmQgY2FuIGJlIG92ZXJyaWRkZW4gYXQgcnVudGltZVxyXG4gKiBieSBwbGFjaW5nIE1hcmtkb3duIGZpbGVzIGluIHt2YXVsdH0vc3RvcnktZW5naW5lL3Byb21wdHMve25hbWV9Lm1kLlxyXG4gKiBUaGUgb3ZlcnJpZGUgZGlyZWN0b3J5IGlzIGNoZWNrZWQgb25jZSBwZXIgc2Vzc2lvbjsgdGhlIGNhY2hlIGNsZWFycyBvbiByZWluaXQuXHJcbiAqXHJcbiAqIFBsYWNlaG9sZGVyIHN5bnRheCBpbiBwcm9tcHQgc3RyaW5nczoge3tuYW1lfX1cclxuICogRWFjaCBleHBvcnRlZCBidWlsZGVyIGZ1bmN0aW9uIHN1YnN0aXR1dGVzIHRoZSBwbGFjZWhvbGRlcnMgZm9yIGl0cyBwaXBlbGluZS5cclxuICovXHJcblxyXG5pbXBvcnQgeyBleGlzdHNTeW5jLCByZWFkRmlsZVN5bmMgfSBmcm9tICdmcyc7XHJcbmltcG9ydCB7IGpvaW4gfSBmcm9tICdwYXRoJztcclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBUeXBlc1xyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuXHJcbmV4cG9ydCB0eXBlIFByb21wdE5hbWUgPVxyXG4gIHwgJ2NsYXNzaWZ5J1xyXG4gIHwgJ3ZlcmlmeS1zZWdtZW50J1xyXG4gIHwgJ3ZlcmlmeS1jaGVjaydcclxuICB8ICdkcmFmdCdcclxuICB8ICdub3RlLXJpcHBsZSdcclxuICB8ICd0aHJlYWQtY2xhc3NpZnknXHJcbiAgfCAnc3VtbWFyaXplLXNlc3Npb24nO1xyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIENvbXBpbGVkIGRlZmF1bHRzXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuY29uc3QgREVGQVVMVFM6IFJlY29yZDxQcm9tcHROYW1lLCBzdHJpbmc+ID0ge1xyXG5cclxuICBjbGFzc2lmeTpcclxuYFlvdSBhcmUgY2xhc3NpZnlpbmcgYW4gaW5saW5lIGNvbW1lbnQgd3JpdHRlbiBieSBhIGZpY3Rpb24gYXV0aG9yIGluIGEgd3JpdGluZyBhc3Npc3RhbnQgdG9vbC5cclxuXHJcblRoZSBhdXRob3IgdHlwZXMgLy8gY29tbWVudHMgd2hpbGUgd3JpdGluZyBwcm9zZS4gQ2xhc3NpZnkgdGhlIGNvbW1lbnQgaW50byBleGFjdGx5IG9uZSBjYXRlZ29yeTpcclxuXHJcbi0gZmxhZyAgICAgXHUyMDE0IEEgbm90ZSB0byBzZWxmLiBObyByZXNwb25zZSBuZWVkZWQuIE9mdGVuIHN0YXJ0cyB3aXRoIFwiZmxhZzpcIiwgXCJmbGFnOnRvZG9cIiwgZXRjLlxyXG4tIGxvb2t1cCAgIFx1MjAxNCBBIHF1ZXN0aW9uIHdoZXJlIHRoZSBhbnN3ZXIgaXMgcmVmZXJlbmNlIGluZm9ybWF0aW9uLCBub3QgcHJvc2UuIFRoZSBhbnN3ZXIgd2lsbFxyXG4gICAgICAgICAgICAgYXBwZWFyIGFzIGEgc2VwYXJhdGUgYW5ub3RhdGVkIGJsb2NrIHRoZSBhdXRob3IgY2FuIHJlZmVyZW5jZSBhbmQgZGlzbWlzcy5cclxuLSB2ZXJpZnkgICBcdTIwMTQgQSByZXF1ZXN0IHRvIGNoZWNrIGFuZC9vciBjb3JyZWN0IHNwZWNpZmljIHByb3NlIGFib3ZlIHRoZSBjb21tZW50LlxyXG4tIGRyYWZ0ICAgIFx1MjAxNCBBIHJlcXVlc3QgZm9yIGdlbmVyYXRlZCBwcm9zZSwgYSB0cmFuc2l0aW9uLCBzY2FmZm9sZGluZywgb3IgY29udGludWF0aW9uLlxyXG4tIG5vdGUgICAgIFx1MjAxNCBUaGUgYXV0aG9yIHJlY29yZGluZyBhIGRlY2lzaW9uIHRoZXkganVzdCBtYWRlIChcIm5vdGUgSSBjaGFuZ2VkIFggdG8gWVwiKS4gRGlyZWN0ZWRcclxuICAgICAgICAgICAgIGF0IHRoZSBXQSwgbm90IHRoZW1zZWx2ZXMuIE9mdGVuIHN0YXJ0cyB3aXRoIFwibm90ZSBcIi5cclxuLSB0aHJlYWQgICBcdTIwMTQgQW4gb3Blbi1lbmRlZCB0aG91Z2h0IHRvbyBjb21wbGV4IGZvciBhbnkgb3RoZXIgY2F0ZWdvcnkuIE5lZWRzIGNvbnZlcnNhdGlvbixcclxuICAgICAgICAgICAgIG5vdCBhIHJlc3VsdC5cclxuXHJcbkNvbW1lbnQ6IHt7Y29tbWVudH19XHJcblxyXG5Qcm9zZSBhYm92ZSB0aGUgY29tbWVudDpcclxue3twcm9zZX19XHJcblxyXG5SZXNwb25kIHdpdGggT05MWSB2YWxpZCBKU09OIFx1MjAxNCBubyBtYXJrZG93biBmZW5jZXMsIG5vIGV4cGxhbmF0aW9uOlxyXG57XHJcbiAgXCJjYXRlZ29yeVwiOiBcIjxmbGFnfGxvb2t1cHx2ZXJpZnl8ZHJhZnR8bm90ZXx0aHJlYWQ+XCIsXHJcbiAgXCJjb25maWRlbmNlXCI6IFwiPGhpZ2h8bWVkaXVtfGxvdz5cIixcclxuICBcInJlYXNvbmluZ1wiOiBcIjxvbmUgc2VudGVuY2U+XCJcclxufWAsXHJcblxyXG4gICd2ZXJpZnktc2VnbWVudCc6XHJcbmBZb3UgYXJlIGhlbHBpbmcgaWRlbnRpZnkgd2hpY2ggcGFydCBvZiBhIHByb3NlIHBhc3NhZ2UgYSB3cml0ZXIncyBjb21tZW50IHJlZmVycyB0by5cclxuXHJcblByb3NlIGJsb2NrOlxyXG57e3Byb3NlfX1cclxuXHJcbldyaXRlcidzIGNvbW1lbnQ6IHt7Y29tbWVudH19XHJcblxyXG5JZGVudGlmeSB0aGUgZXhhY3Qgc2VnbWVudCBvZiBwcm9zZSB0aGUgY29tbWVudCByZWZlcnMgdG8uIElmIHRoZSBjb21tZW50IHJlZmVycyB0byB0aGUgZW50aXJlXHJcbmJsb2NrLCByZXR1cm4gdGhlIGZ1bGwgYmxvY2suIEJlIHByZWNpc2UgXHUyMDE0IGRvIG5vdCBpbmNsdWRlIHVucmVsYXRlZCBzZW50ZW5jZXMuXHJcblxyXG5SZXNwb25kIHdpdGggT05MWSB2YWxpZCBKU09OOlxyXG57XHJcbiAgXCJzZWdtZW50XCI6IFwiPGV4YWN0IHRleHQgb2YgdGhlIHJlbGV2YW50IHNlZ21lbnQ+XCIsXHJcbiAgXCJpbnRlbnRcIjogXCI8d2hhdCB0aGUgd3JpdGVyIHdhbnRzIGNoZWNrZWQgb3IgZml4ZWQ+XCJcclxufWAsXHJcblxyXG4gICd2ZXJpZnktY2hlY2snOlxyXG5gWW91IGFyZSBhIGNvbnRpbnVpdHkgYW5kIGFjY3VyYWN5IGNoZWNrZXIgZm9yIGEgZmljdGlvbiBhdXRob3IuXHJcblxyXG5Qcm9zZSBzZWdtZW50IHRvIHZlcmlmeTpcclxue3tzZWdtZW50fX1cclxuXHJcbldyaXRlcidzIGludGVudDoge3tpbnRlbnR9fVxyXG5cclxuU2VyaWVzIEJpYmxlIGFuZCBjb250ZXh0OlxyXG57e2NvbnRleHR9fVxyXG5cclxuQ2hlY2sgdGhlIHByb3NlIHNlZ21lbnQgYWdhaW5zdCB0aGUgY29udGV4dC4gSWYgYSBjb3JyZWN0aW9uIGlzIG5lZWRlZCwgcmV0dXJuIHRoZSBjb3JyZWN0ZWRcclxuc2VnbWVudC4gSWYgbm90aGluZyBuZWVkcyB0byBjaGFuZ2UsIHJldHVybiB0aGUgb3JpZ2luYWwgc2VnbWVudCB1bmNoYW5nZWQuXHJcblxyXG5SdWxlczpcclxuLSBUb3VjaCBPTkxZIHdoYXQgdGhlIGNvbW1lbnQgZmxhZ3MuIERvIG5vdCBpbXByb3ZlLCBleHBhbmQsIG9yIHJld3JpdGUgdW5yZWxhdGVkIHBhcnRzLlxyXG4tIElmIHlvdSBjaGFuZ2VkIHNvbWV0aGluZywgYnJpZWZseSBzdW1tYXJpemUgd2hhdCBjaGFuZ2VkLlxyXG4tIFByZXNlcnZlIHRoZSBhdXRob3IncyB2b2ljZSBhbmQgc3R5bGUgZXhhY3RseS5cclxuXHJcblJlc3BvbmQgd2l0aCBPTkxZIHZhbGlkIEpTT046XHJcbntcclxuICBcImNvcnJlY3RlZF9zZWdtZW50XCI6IFwiPHRoZSBzZWdtZW50LCBjb3JyZWN0ZWQgb3IgdW5jaGFuZ2VkPlwiLFxyXG4gIFwiY2hhbmdlZFwiOiA8dHJ1ZXxmYWxzZT4sXHJcbiAgXCJjaGFuZ2VzX3N1bW1hcnlcIjogXCI8b25lIHNlbnRlbmNlIGRlc2NyaWJpbmcgd2hhdCBjaGFuZ2VkLCBvciBlbXB0eSBzdHJpbmcgaWYgdW5jaGFuZ2VkPlwiLFxyXG4gIFwic291cmNlc1wiOiBbXCI8dmF1bHQgcGF0aD5cIiwgLi4uXVxyXG59YCxcclxuXHJcbiAgZHJhZnQ6XHJcbmBZb3UgYXJlIGEgcHJvc2UgZHJhZnRpbmcgYXNzaXN0YW50IGZvciBhIGZpY3Rpb24gYXV0aG9yLlxyXG5cclxuVGhlIGF1dGhvciBoYXMgcmVxdWVzdGVkOiB7e2luc3RydWN0aW9ufX1cclxuXHJcblByb3NlIGNvbnRleHQgKHdoYXQgY29tZXMgYmVmb3JlKTpcclxue3twcm9zZX19XHJcblxyXG5Xcml0ZSBhIHByb3NlIHN1Z2dlc3Rpb24gdGhhdCBmdWxmaWxscyB0aGUgcmVxdWVzdC4gVGhpcyBpcyBhIHN1Z2dlc3Rpb24sIG5vdCBmaW5pc2hlZCBwcm9zZSBcdTIwMTRcclxudGhlIGF1dGhvciB3aWxsIGRlY2lkZSB3aGV0aGVyIHRvIGFjY2VwdCBvciByZXZpc2UgaXQuXHJcblxyXG5SdWxlczpcclxuLSBNYXRjaCB0aGUgYXV0aG9yJ3MgZXhpc3Rpbmcgdm9pY2UgYW5kIHN0eWxlIGNsb3NlbHkuXHJcbi0gU3RheSB3aXRoaW4gdGhlIHNjb3BlIG9mIHRoZSByZXF1ZXN0IFx1MjAxNCBkbyBub3QgYWRkIHVuYXNrZWQtZm9yIHNjZW5lcyBvciBldmVudHMuXHJcbi0gUmV0dXJuIG9ubHkgdGhlIHByb3NlIHRleHQuIE5vIHByZWFtYmxlLCBubyBjb21tZW50YXJ5LCBubyBxdW90ZXMgYXJvdW5kIHRoZSB0ZXh0LmAsXHJcblxyXG4gICdub3RlLXJpcHBsZSc6XHJcbmBBIGZpY3Rpb24gYXV0aG9yIGhhcyByZWNvcmRlZCBhIGNoYW5nZSB0aGV5IG1hZGUgdG8gdGhlaXIgc3Rvcnk6XHJcblxyXG5Ob3RlOiB7e25vdGV9fVxyXG5cclxuQ3VycmVudCBmaWxlOiB7e2ZpbGV9fVxyXG5cclxuT3RoZXIgdmF1bHQgZmlsZXMgdG8gY2hlY2s6XHJcbnt7ZmlsZV9saXN0fX1cclxuXHJcblNlYXJjaCB0aGUgbGlzdGVkIGZpbGVzIGZvciBhbnkgcmVmZXJlbmNlcyB0byB0aGUgb2xkIGRldGFpbCB0aGF0IG1heSBub3cgYmUgaW5jb25zaXN0ZW50LlxyXG5SZXR1cm4gZmlsZSBwYXRocyB3aGVyZSB0aGUgY2hhbmdlIG1heSBjcmVhdGUgY29udGludWl0eSBpc3N1ZXMuXHJcblxyXG5SZXNwb25kIHdpdGggT05MWSB2YWxpZCBKU09OOlxyXG57XHJcbiAgXCJyaXBwbGVfZm91bmRcIjogPHRydWV8ZmFsc2U+LFxyXG4gIFwicmlwcGxlX2ZpbGVzXCI6IFtcIjx2YXVsdC1yZWxhdGl2ZSBwYXRoPlwiLCAuLi5dLFxyXG4gIFwicmVhc29uaW5nXCI6IFwiPG9uZSBzZW50ZW5jZT5cIlxyXG59YCxcclxuXHJcbiAgJ3N1bW1hcml6ZS1zZXNzaW9uJzpcclxuYFN1bW1hcml6ZSB0aGUgZm9sbG93aW5nIGNoYXQgY29udmVyc2F0aW9uIGluIGEgc2luZ2xlIHNlbnRlbmNlIG9mIDgwIGNoYXJhY3RlcnMgb3IgbGVzcy4gQmUgY29uY2lzZS4gIEJyZXZpdHkgaXMgZmF2b3JlZCBvdmVyIGNvbXBsZXRlbmVzcy4gVGhlIHN1bW1hcnkgc2hvdWxkIGNhcHR1cmUgdGhlIG1haW4gdG9waWMgYW5kIGN1cnJlbnQgc3RhdGUgb2YgdGhlIGNvbnZlcnNhdGlvbi4gUmV0dXJuIE9OTFkgdGhlIHN1bW1hcnkgc2VudGVuY2UsIG5vdGhpbmcgZWxzZS5cclxuXHJcbkNvbnZlcnNhdGlvbjpcclxue3tjb252ZXJzYXRpb259fWAsXHJcblxyXG4gICd0aHJlYWQtY2xhc3NpZnknOlxyXG5gQSBmaWN0aW9uIGF1dGhvciBoYXMgd3JpdHRlbiBhbiBvcGVuLWVuZGVkIGNvbW1lbnQgd2hpbGUgd3JpdGluZy4gWW91IGFyZSBwcmVwYXJpbmcgdG8gb3BlbiBhXHJcbmZvY3VzZWQgY2hhdCBzZXNzaW9uIHByZS1sb2FkZWQgd2l0aCB0aGUgcmlnaHQgY29udGV4dC5cclxuXHJcbkNvbW1lbnQ6IHt7Y29tbWVudH19XHJcblxyXG5Qcm9zZSBhYm92ZTpcclxue3twcm9zZX19XHJcblxyXG5DbGFzc2lmeSB0aGUgdHlwZSBvZiBwcm9ibGVtIHNvIHRoZSByaWdodCB2YXVsdCBjb250ZXh0IGNhbiBiZSBsb2FkZWQ6XHJcbi0gc3RydWN0dXJhbCBcdTIwMTQgc2NlbmUgc3RydWN0dXJlLCBwYWNpbmcsIHNlcXVlbmNpbmdcclxuLSBjaGFyYWN0ZXIgIFx1MjAxNCBjaGFyYWN0ZXIgbW90aXZhdGlvbiwgdm9pY2UsIGFyY1xyXG4tIHBsb3QgICAgICAgXHUyMDE0IHBsb3QgbG9naWMsIGNhdXNlL2VmZmVjdCwgdGltZWxpbmVcclxuLSB3b3JsZCAgICAgIFx1MjAxNCB3b3JsZGJ1aWxkaW5nLCBzZXR0aW5nLCBsb3JlXHJcbi0gb3RoZXIgICAgICBcdTIwMTQgYW55dGhpbmcgZWxzZVxyXG5cclxuUmVzcG9uZCB3aXRoIE9OTFkgdmFsaWQgSlNPTjpcclxue1xyXG4gIFwicHJvYmxlbV90eXBlXCI6IFwiPHN0cnVjdHVyYWx8Y2hhcmFjdGVyfHBsb3R8d29ybGR8b3RoZXI+XCIsXHJcbiAgXCJjb250ZXh0X25lZWRlZFwiOiBbXCI8d2hhdCBraW5kIG9mIHZhdWx0IGZpbGVzIHRvIGxvYWQ+XCJdLFxyXG4gIFwicmVhc29uaW5nXCI6IFwiPG9uZSBzZW50ZW5jZT5cIlxyXG59YCxcclxufTtcclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBMb2FkZXJcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG5sZXQgdmF1bHRSb290ID0gJyc7XHJcbmNvbnN0IGNhY2hlID0gbmV3IE1hcDxQcm9tcHROYW1lLCBzdHJpbmc+KCk7XHJcblxyXG4vKipcclxuICogU2V0IHRoZSB2YXVsdCBwYXRoIHNvIHRoZSBsb2FkZXIga25vd3Mgd2hlcmUgdG8gbG9vayBmb3Igb3ZlcnJpZGUgZmlsZXMuXHJcbiAqIENhbGwgb25jZSBmcm9tIG1haW4udHMgb25sb2FkKCkuIENsZWFycyB0aGUgY2FjaGUgc28gb3ZlcnJpZGVzIHRha2UgZWZmZWN0XHJcbiAqIGlmIHRoZSBwYXRoIGNoYW5nZXMgKGUuZy4gb24gcGx1Z2luIHJlbG9hZCkuXHJcbiAqXHJcbiAqIE92ZXJyaWRlIGZpbGVzIGxpdmUgYXQ6IHt2YXVsdH0vc3RvcnktZW5naW5lL3Byb21wdHMve25hbWV9Lm1kXHJcbiAqL1xyXG5leHBvcnQgZnVuY3Rpb24gaW5pdFByb21wdHModmF1bHRQYXRoOiBzdHJpbmcpOiB2b2lkIHtcclxuICB2YXVsdFJvb3QgPSB2YXVsdFBhdGg7XHJcbiAgY2FjaGUuY2xlYXIoKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIExvYWQgYSBwcm9tcHQgYnkgbmFtZS4gUmV0dXJucyB0aGUgdmF1bHQgb3ZlcnJpZGUgaWYgcHJlc2VudCwgb3RoZXJ3aXNlXHJcbiAqIHRoZSBjb21waWxlZCBkZWZhdWx0LiBSZXN1bHRzIGFyZSBjYWNoZWQgZm9yIHRoZSBzZXNzaW9uLlxyXG4gKi9cclxuZnVuY3Rpb24gbG9hZFByb21wdChuYW1lOiBQcm9tcHROYW1lKTogc3RyaW5nIHtcclxuICBjb25zdCBjYWNoZWQgPSBjYWNoZS5nZXQobmFtZSk7XHJcbiAgaWYgKGNhY2hlZCAhPT0gdW5kZWZpbmVkKSByZXR1cm4gY2FjaGVkO1xyXG5cclxuICBsZXQgdGV4dCA9IERFRkFVTFRTW25hbWVdO1xyXG5cclxuICBpZiAodmF1bHRSb290KSB7XHJcbiAgICBjb25zdCBmaWxlUGF0aCA9IGpvaW4odmF1bHRSb290LCAnc3RvcnktZW5naW5lJywgJ3Byb21wdHMnLCBgJHtuYW1lfS5tZGApO1xyXG4gICAgdHJ5IHtcclxuICAgICAgaWYgKGV4aXN0c1N5bmMoZmlsZVBhdGgpKSB7XHJcbiAgICAgICAgdGV4dCA9IHJlYWRGaWxlU3luYyhmaWxlUGF0aCwgJ3V0ZjgnKS50cmltKCk7XHJcbiAgICAgICAgY29uc29sZS5sb2coYFtTdG9yeUVuZ2luZV0gTG9hZGVkIHByb21wdCBvdmVycmlkZTogJHtmaWxlUGF0aH1gKTtcclxuICAgICAgfVxyXG4gICAgfSBjYXRjaCAoZXJyKSB7XHJcbiAgICAgIGNvbnNvbGUud2FybihgW1N0b3J5RW5naW5lXSBDb3VsZCBub3QgcmVhZCBwcm9tcHQgb3ZlcnJpZGUgJHtmaWxlUGF0aH06YCwgZXJyKTtcclxuICAgIH1cclxuICB9XHJcblxyXG4gIGNhY2hlLnNldChuYW1lLCB0ZXh0KTtcclxuICByZXR1cm4gdGV4dDtcclxufVxyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIFN1YnN0aXR1dGlvbiBoZWxwZXJcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG4vKiogUmVwbGFjZSB7e2tleX19IHBsYWNlaG9sZGVycyBpbiBhIHByb21wdCB0ZW1wbGF0ZS4gKi9cclxuZnVuY3Rpb24gc3ViKHRlbXBsYXRlOiBzdHJpbmcsIHZhcnM6IFJlY29yZDxzdHJpbmcsIHN0cmluZz4pOiBzdHJpbmcge1xyXG4gIHJldHVybiB0ZW1wbGF0ZS5yZXBsYWNlKC9cXHtcXHsoW1xcdy1dKylcXH1cXH0vZywgKF8sIGtleSkgPT4gdmFyc1trZXldID8/IGB7eyR7a2V5fX19YCk7XHJcbn1cclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBFeHBvcnRlZCBidWlsZGVyc1xyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuXHJcbmV4cG9ydCBjb25zdCBjbGFzc2lmeVByb21wdCA9IChjb21tZW50OiBzdHJpbmcsIHByb3NlOiBzdHJpbmcpOiBzdHJpbmcgPT5cclxuICBzdWIobG9hZFByb21wdCgnY2xhc3NpZnknKSwgeyBjb21tZW50LCBwcm9zZSB9KTtcclxuXHJcbmV4cG9ydCBjb25zdCB2ZXJpZnlTZWdtZW50UHJvbXB0ID0gKGNvbW1lbnQ6IHN0cmluZywgcHJvc2U6IHN0cmluZyk6IHN0cmluZyA9PlxyXG4gIHN1Yihsb2FkUHJvbXB0KCd2ZXJpZnktc2VnbWVudCcpLCB7IGNvbW1lbnQsIHByb3NlIH0pO1xyXG5cclxuZXhwb3J0IGNvbnN0IHZlcmlmeUNoZWNrUHJvbXB0ID0gKHNlZ21lbnQ6IHN0cmluZywgaW50ZW50OiBzdHJpbmcsIGNvbnRleHQ6IHN0cmluZyk6IHN0cmluZyA9PlxyXG4gIHN1Yihsb2FkUHJvbXB0KCd2ZXJpZnktY2hlY2snKSwgeyBzZWdtZW50LCBpbnRlbnQsIGNvbnRleHQgfSk7XHJcblxyXG5leHBvcnQgY29uc3QgZHJhZnRQcm9tcHQgPSAoaW5zdHJ1Y3Rpb246IHN0cmluZywgcHJvc2U6IHN0cmluZyk6IHN0cmluZyA9PlxyXG4gIHN1Yihsb2FkUHJvbXB0KCdkcmFmdCcpLCB7IGluc3RydWN0aW9uLCBwcm9zZSB9KTtcclxuXHJcbmV4cG9ydCBjb25zdCBub3RlUmlwcGxlUHJvbXB0ID0gKG5vdGU6IHN0cmluZywgZmlsZTogc3RyaW5nLCBmaWxlX2xpc3Q6IHN0cmluZyk6IHN0cmluZyA9PlxyXG4gIHN1Yihsb2FkUHJvbXB0KCdub3RlLXJpcHBsZScpLCB7IG5vdGUsIGZpbGUsIGZpbGVfbGlzdCB9KTtcclxuXHJcbmV4cG9ydCBjb25zdCBzdW1tYXJpemVTZXNzaW9uUHJvbXB0ID0gKGNvbnZlcnNhdGlvbjogc3RyaW5nKTogc3RyaW5nID0+XHJcbiAgc3ViKGxvYWRQcm9tcHQoJ3N1bW1hcml6ZS1zZXNzaW9uJyksIHsgY29udmVyc2F0aW9uIH0pO1xyXG5cclxuZXhwb3J0IGNvbnN0IHRocmVhZENsYXNzaWZ5UHJvbXB0ID0gKGNvbW1lbnQ6IHN0cmluZywgcHJvc2U6IHN0cmluZyk6IHN0cmluZyA9PlxyXG4gIHN1Yihsb2FkUHJvbXB0KCd0aHJlYWQtY2xhc3NpZnknKSwgeyBjb21tZW50LCBwcm9zZSB9KTtcclxuIiwgIi8qKlxuICogRGVjb3JhdGlvbk1hbmFnZXIudHMgXHUyMDE0IENNNiBTdGF0ZUZpZWxkIGFuZCBkZWNvcmF0aW9uIHNldCBtYW5hZ2VtZW50LlxuICpcbiAqIE93bnMgdGhlIFN0YXRlRmllbGQgdGhhdCB0cmFja3MgYWN0aXZlIC8vIFdBIGNvbW1lbnRzIGJlaW5nIHByb2Nlc3NlZC5cbiAqIFBvc2l0aW9ucyBhcmUgYXV0b21hdGljYWxseSBtYXBwZWQgZm9yd2FyZCB0aHJvdWdoIGRvY3VtZW50IGNoYW5nZXMgc29cbiAqIFJlc3BvbnNlSW5zZXJ0ZXIgYWx3YXlzIGhhcyB0aGUgY3VycmVudCBsb2NhdGlvbiwgZXZlbiBpZiB0aGUgd3JpdGVyIGhhc1xuICogdHlwZWQgcGFyYWdyYXBocyBzaW5jZSB0aGUgY29tbWVudCB3YXMgZmlyZWQuXG4gKlxuICogVmlzdWFsIHN0YXRlczpcbiAqICAgd2EtcHJvY2Vzc2luZyBcdTIwMTQgaXRhbGljICsgbXV0ZWQsIHNob3duIHdoaWxlIENsYXVkZSBpcyB3b3JraW5nXG4gKiAgIChkZWNvcmF0aW9uIHJlbW92ZWQgb25jZSByZXNwb25zZSBpcyBpbnNlcnRlZClcbiAqL1xuXG5pbXBvcnQgeyBTdGF0ZUZpZWxkLCBTdGF0ZUVmZmVjdCB9IGZyb20gJ0Bjb2RlbWlycm9yL3N0YXRlJztcbmltcG9ydCB0eXBlIHsgRWRpdG9yU3RhdGUgfSBmcm9tICdAY29kZW1pcnJvci9zdGF0ZSc7XG5pbXBvcnQgeyBEZWNvcmF0aW9uLCBFZGl0b3JWaWV3IH0gZnJvbSAnQGNvZGVtaXJyb3Ivdmlldyc7XG5pbXBvcnQgdHlwZSB7IERlY29yYXRpb25TZXQgfSBmcm9tICdAY29kZW1pcnJvci92aWV3JztcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBUeXBlc1xuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG5cbmV4cG9ydCBpbnRlcmZhY2UgUGVuZGluZ0NvbW1lbnQge1xuICAvKiogVW5pcXVlIElEIGFzc2lnbmVkIGF0IGRpc3BhdGNoIHRpbWUuICovXG4gIGlkOiBzdHJpbmc7XG4gIC8qKiBDdXJyZW50IGRvY3VtZW50IHBvc2l0aW9uIG9mIGNvbW1lbnQgc3RhcnQgKGtlcHQgbWFwcGVkKS4gKi9cbiAgZnJvbTogbnVtYmVyO1xuICAvKiogQ3VycmVudCBkb2N1bWVudCBwb3NpdGlvbiBvZiBjb21tZW50IGVuZCAoa2VwdCBtYXBwZWQpLiAqL1xuICB0bzogbnVtYmVyO1xufVxuXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cbi8vIFN0YXRlRWZmZWN0cyBcdTIwMTQgdGhlIG9ubHkgd2F5IHRvIGNvbW11bmljYXRlIHdpdGggdGhlIFN0YXRlRmllbGRcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG4vKiogRmlyZWQgd2hlbiBhIC8vIFdBIGNvbW1lbnQgbGluZSBpcyBkZXRlY3RlZCBhbmQgZGlzcGF0Y2hlZCB0byBDbGF1ZGUuICovXG5leHBvcnQgY29uc3QgYWRkUHJvY2Vzc2luZ0VmZmVjdCA9IFN0YXRlRWZmZWN0LmRlZmluZTxQZW5kaW5nQ29tbWVudD4oKTtcblxuLyoqIEZpcmVkIHdoZW4gQ2xhdWRlJ3MgcmVzcG9uc2UgaXMgcmVhZHkgdG8gYmUgaW5zZXJ0ZWQuICovXG5leHBvcnQgY29uc3QgcmVtb3ZlUHJvY2Vzc2luZ0VmZmVjdCA9IFN0YXRlRWZmZWN0LmRlZmluZTx7IGlkOiBzdHJpbmcgfT4oKTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBEZWNvcmF0aW9uXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuLyoqIEFwcGxpZWQgdG8gdGhlIGNvbW1lbnQgbGluZSB3aGlsZSBDbGF1ZGUgaXMgcHJvY2Vzc2luZy4gKi9cbmNvbnN0IHByb2Nlc3NpbmdNYXJrID0gRGVjb3JhdGlvbi5tYXJrKHsgY2xhc3M6ICd3YS1wcm9jZXNzaW5nJyB9KTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBTdGF0ZUZpZWxkXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuaW50ZXJmYWNlIFByb2Nlc3NpbmdTdGF0ZSB7XG4gIGRlY29yYXRpb25zOiBEZWNvcmF0aW9uU2V0O1xuICAvKiogTGl2ZSBsaXN0IG9mIHBlbmRpbmcgY29tbWVudHMgd2l0aCBwb3NpdGlvbnMga2VwdCBpbiBzeW5jLiAqL1xuICBwZW5kaW5nOiBQZW5kaW5nQ29tbWVudFtdO1xufVxuXG4vKipcbiAqIFN0YXRlRmllbGQgdGhhdCB0cmFja3MgYWxsIGluLWZsaWdodCAvLyBXQSBjb21tZW50cy5cbiAqXG4gKiBPbiBldmVyeSB0cmFuc2FjdGlvbiBpdCBkb2VzIHR3byB0aGluZ3M6XG4gKiAgIDEuIE1hcHMgdGhlIERlY29yYXRpb25TZXQgdGhyb3VnaCBkb2N1bWVudCBjaGFuZ2VzIChrZWVwcyB2aXN1YWwgcG9zaXRpb24gY29ycmVjdCkuXG4gKiAgIDIuIE1hcHMgZWFjaCBwZW5kaW5nIHtmcm9tLCB0b30gcGFpciB2aWEgY2hhbmdlcy5tYXBQb3MoKSAoa2VlcHMgaW5zZXJ0aW9uIHBvc2l0aW9uIGNvcnJlY3QpLlxuICovXG5leHBvcnQgY29uc3QgcHJvY2Vzc2luZ0ZpZWxkID0gU3RhdGVGaWVsZC5kZWZpbmU8UHJvY2Vzc2luZ1N0YXRlPih7XG4gIGNyZWF0ZSgpIHtcbiAgICByZXR1cm4geyBkZWNvcmF0aW9uczogRGVjb3JhdGlvbi5ub25lLCBwZW5kaW5nOiBbXSB9O1xuICB9LFxuXG4gIHVwZGF0ZShzdGF0ZSwgdHIpIHtcbiAgICAvLyBNYXAgZXhpc3RpbmcgZGVjb3JhdGlvbnMgYW5kIHBlbmRpbmcgcG9zaXRpb25zIHRocm91Z2ggYW55IGRvY3VtZW50IGNoYW5nZXMuXG4gICAgLy8gVGhpcyBpcyB0aGUgY29yZSBvZiBwb3NpdGlvbiB0cmFja2luZyBcdTIwMTQgQ002IGhhbmRsZXMgdGhlIG1hdGggYXV0b21hdGljYWxseS5cbiAgICBsZXQgZGVjb3JhdGlvbnMgPSBzdGF0ZS5kZWNvcmF0aW9ucy5tYXAodHIuY2hhbmdlcyk7XG4gICAgY29uc3QgcGVuZGluZzogUGVuZGluZ0NvbW1lbnRbXSA9IHN0YXRlLnBlbmRpbmcubWFwKHAgPT4gKHtcbiAgICAgIC4uLnAsXG4gICAgICBmcm9tOiB0ci5jaGFuZ2VzLm1hcFBvcyhwLmZyb20pLFxuICAgICAgdG86ICAgdHIuY2hhbmdlcy5tYXBQb3MocC50byksXG4gICAgfSkpO1xuXG4gICAgZm9yIChjb25zdCBlZmZlY3Qgb2YgdHIuZWZmZWN0cykge1xuICAgICAgaWYgKGVmZmVjdC5pcyhhZGRQcm9jZXNzaW5nRWZmZWN0KSkge1xuICAgICAgICBjb25zdCB7IGlkLCBmcm9tLCB0byB9ID0gZWZmZWN0LnZhbHVlO1xuICAgICAgICBwZW5kaW5nLnB1c2goeyBpZCwgZnJvbSwgdG8gfSk7XG4gICAgICAgIGRlY29yYXRpb25zID0gZGVjb3JhdGlvbnMudXBkYXRlKHtcbiAgICAgICAgICBhZGQ6ICBbcHJvY2Vzc2luZ01hcmsucmFuZ2UoZnJvbSwgdG8pXSxcbiAgICAgICAgICBzb3J0OiB0cnVlLFxuICAgICAgICB9KTtcbiAgICAgIH1cblxuICAgICAgaWYgKGVmZmVjdC5pcyhyZW1vdmVQcm9jZXNzaW5nRWZmZWN0KSkge1xuICAgICAgICBjb25zdCBpZHggPSBwZW5kaW5nLmZpbmRJbmRleChwID0+IHAuaWQgPT09IGVmZmVjdC52YWx1ZS5pZCk7XG4gICAgICAgIGlmIChpZHggIT09IC0xKSB7XG4gICAgICAgICAgY29uc3QgeyBmcm9tLCB0byB9ID0gcGVuZGluZ1tpZHhdO1xuICAgICAgICAgIHBlbmRpbmcuc3BsaWNlKGlkeCwgMSk7XG4gICAgICAgICAgLy8gUmVtb3ZlIHRoZSBkZWNvcmF0aW9uIGF0IHRoaXMgZXhhY3QgcmFuZ2UuXG4gICAgICAgICAgZGVjb3JhdGlvbnMgPSBkZWNvcmF0aW9ucy51cGRhdGUoe1xuICAgICAgICAgICAgZmlsdGVyOiAoZiwgdCkgPT4gIShmID09PSBmcm9tICYmIHQgPT09IHRvKSxcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIHJldHVybiB7IGRlY29yYXRpb25zLCBwZW5kaW5nIH07XG4gIH0sXG5cbiAgLy8gUHJvdmlkZSB0aGUgZGVjb3JhdGlvbiBzZXQgdG8gdGhlIGVkaXRvciB2aWV3LlxuICBwcm92aWRlOiBmaWVsZCA9PiBFZGl0b3JWaWV3LmRlY29yYXRpb25zLmZyb20oZmllbGQsIHMgPT4gcy5kZWNvcmF0aW9ucyksXG59KTtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBIZWxwZXJzXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuLyoqXG4gKiBSZXR1cm5zIHRoZSBjdXJyZW50IChtYXBwZWQpIHBvc2l0aW9uIG9mIGEgcGVuZGluZyBjb21tZW50IGJ5IElELlxuICogUmV0dXJucyBudWxsIGlmIHRoZSBJRCBpcyBub3QgZm91bmQgKGFscmVhZHkgcmVzb2x2ZWQgb3IgbmV2ZXIgcmVnaXN0ZXJlZCkuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBnZXRQZW5kaW5nQ29tbWVudChzdGF0ZTogRWRpdG9yU3RhdGUsIGlkOiBzdHJpbmcpOiBQZW5kaW5nQ29tbWVudCB8IG51bGwge1xuICBjb25zdCBmaWVsZFN0YXRlID0gc3RhdGUuZmllbGQocHJvY2Vzc2luZ0ZpZWxkLCBmYWxzZSk7XG4gIHJldHVybiBmaWVsZFN0YXRlPy5wZW5kaW5nLmZpbmQocCA9PiBwLmlkID09PSBpZCkgPz8gbnVsbDtcbn1cbiIsICIvKipcbiAqIElubGluZUNvbW1lbnRQbHVnaW4udHMgXHUyMDE0IENNNiBWaWV3UGx1Z2luIGZvciAvLyBjb21tZW50IGludGVyY2VwdGlvbi5cbiAqXG4gKiBEZXRlY3RzIGAvLyA8Y29tbWVudD5gIGxpbmVzIG9uIEVudGVyIChuZXdsaW5lIGluc2VydGlvbiBvbmx5LCBub3QgZXZlcnlcbiAqIGtleXN0cm9rZSBvciBwYXN0ZSkuIEFwcGxpZXMgYSBwcm9jZXNzaW5nIGRlY29yYXRpb24gYW5kIGhhbmRzIHRoZSBjb21tZW50XG4gKiB0byBDbGFzc2lmaWNhdGlvblJvdXRlciwgd2hpY2ggZGV0ZXJtaW5lcyBjYXRlZ29yeSwgcnVucyB0aGUgYXBwcm9wcmlhdGVcbiAqIHBpcGVsaW5lLCBhbmQgcmVzb2x2ZXMgdGhlIGRlY29yYXRpb24gd2hlbiBkb25lLlxuICpcbiAqIFRoaXMgZmlsZSBpcyByZXNwb25zaWJsZSBvbmx5IGZvciBkZXRlY3Rpb24gYW5kIHRyaWdnZXJpbmcuXG4gKiBBbGwgcm91dGluZywgQ2xhdWRlIGNhbGxzLCBhbmQgZG9jdW1lbnQgbXV0YXRpb25zIGxpdmUgaW4gQ2xhc3NpZmljYXRpb25Sb3V0ZXIuXG4gKlxuICogRGVwZW5kZW5jeSBpbmplY3Rpb246IHJvdXRlciBpcyBjYXB0dXJlZCB2aWEgZmFjdG9yeSBmdW5jdGlvbiBjbG9zdXJlIHNvXG4gKiBDTTYgY2FuIGluc3RhbnRpYXRlIHRoZSBWaWV3UGx1Z2luIGNsYXNzIG5vcm1hbGx5IChpdCBvbmx5IHBhc3NlcyBFZGl0b3JWaWV3KS5cbiAqL1xuXG5pbXBvcnQgeyBWaWV3UGx1Z2luLCBFZGl0b3JWaWV3IH0gZnJvbSAnQGNvZGVtaXJyb3Ivdmlldyc7XG5pbXBvcnQgdHlwZSB7IFZpZXdVcGRhdGUsIFBsdWdpblZhbHVlIH0gZnJvbSAnQGNvZGVtaXJyb3Ivdmlldyc7XG5pbXBvcnQgdHlwZSB7IEV4dGVuc2lvbiwgVGV4dCB9IGZyb20gJ0Bjb2RlbWlycm9yL3N0YXRlJztcbmltcG9ydCB7IGFkZFByb2Nlc3NpbmdFZmZlY3QgfSBmcm9tICcuL0RlY29yYXRpb25NYW5hZ2VyJztcbmltcG9ydCB0eXBlIHsgQ2xhc3NpZmljYXRpb25Sb3V0ZXIgfSBmcm9tICcuL0NsYXNzaWZpY2F0aW9uUm91dGVyJztcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBDb25zdGFudHNcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxuXG4vKiogTWF0Y2hlcyBhbnkgYC8vIDxub24tZW1wdHkgdGV4dD5gIGxpbmUuIENhcHR1cmVzIHRoZSBjb21tZW50IGJvZHkuICovXG5jb25zdCBDT01NRU5UX1BBVFRFUk4gPSAvXlxcL1xcL1xccyooLispJC87XG5cbi8qKiBNb25vdG9uaWNhbGx5IGluY3JlYXNpbmcgSUQgZm9yIHBlbmRpbmcgcmVxdWVzdHMuICovXG5sZXQgbmV4dElkID0gMDtcblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBQcm9zZSBleHRyYWN0aW9uXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuLyoqXG4gKiBSZXR1cm4gdGhlIHByb3NlIGJsb2NrIGltbWVkaWF0ZWx5IGFib3ZlIGEgZ2l2ZW4gbGluZSBudW1iZXIsIHN0b3BwaW5nIGF0XG4gKiB0aGUgZmlyc3QgZW1wdHkgbGluZS4gVGhpcyBpcyB0aGUgY29udGV4dCBibG9jayB0aGUgY29tbWVudCByZWZlcnMgdG8uXG4gKlxuICogQHBhcmFtIGRvYyAgICAgICAgICAgIENNNiBkb2N1bWVudC5cbiAqIEBwYXJhbSBjb21tZW50TGluZU5vICAxLWJhc2VkIGxpbmUgbnVtYmVyIG9mIHRoZSBjb21tZW50IGxpbmUgaXRzZWxmLlxuICovXG5mdW5jdGlvbiBleHRyYWN0UHJvc2VBYm92ZShkb2M6IFRleHQsIGNvbW1lbnRMaW5lTm86IG51bWJlcik6IHN0cmluZyB7XG4gIGNvbnN0IGxpbmVzOiBzdHJpbmdbXSA9IFtdO1xuICBmb3IgKGxldCBuID0gY29tbWVudExpbmVObyAtIDE7IG4gPj0gMTsgbi0tKSB7XG4gICAgY29uc3QgbGluZSA9IGRvYy5saW5lKG4pO1xuICAgIGlmIChsaW5lLnRleHQudHJpbSgpID09PSAnJykgYnJlYWs7XG4gICAgbGluZXMudW5zaGlmdChsaW5lLnRleHQpO1xuICB9XG4gIHJldHVybiBsaW5lcy5qb2luKCdcXG4nKTtcbn1cblxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG4vLyBGYWN0b3J5XG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cblxuLyoqXG4gKiBSZXR1cm5zIGEgQ002IEV4dGVuc2lvbiB0aGF0IGludGVyY2VwdHMgLy8gY29tbWVudCBsaW5lcy5cbiAqIENhbGwgb25jZSBkdXJpbmcgcGx1Z2luIG9ubG9hZCgpIGFuZCBwYXNzIHRvIHJlZ2lzdGVyRWRpdG9yRXh0ZW5zaW9uKCkuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVJbmxpbmVDb21tZW50UGx1Z2luKHJvdXRlcjogQ2xhc3NpZmljYXRpb25Sb3V0ZXIpOiBFeHRlbnNpb24ge1xuICByZXR1cm4gVmlld1BsdWdpbi5mcm9tQ2xhc3MoXG4gICAgY2xhc3MgaW1wbGVtZW50cyBQbHVnaW5WYWx1ZSB7XG4gICAgICBwcml2YXRlIHJlYWRvbmx5IHZpZXc6IEVkaXRvclZpZXc7XG5cbiAgICAgIGNvbnN0cnVjdG9yKHZpZXc6IEVkaXRvclZpZXcpIHtcbiAgICAgICAgdGhpcy52aWV3ID0gdmlldztcbiAgICAgIH1cblxuICAgICAgdXBkYXRlKHVwZGF0ZTogVmlld1VwZGF0ZSk6IHZvaWQge1xuICAgICAgICBpZiAoIXVwZGF0ZS5kb2NDaGFuZ2VkKSByZXR1cm47XG5cbiAgICAgICAgLy8gQ29sbGVjdCBhbnkgLy8gY29tbWVudCBsaW5lcyBjb21wbGV0ZWQgaW4gdGhpcyB1cGRhdGUuXG4gICAgICAgIC8vIFdlIGFjY3VtdWxhdGUgZmlyc3QsIHRoZW4gc2NoZWR1bGUgYSBkZWZlcnJlZCBkaXNwYXRjaCwgYmVjYXVzZVxuICAgICAgICAvLyBjYWxsaW5nIHZpZXcuZGlzcGF0Y2goKSBzeW5jaHJvbm91c2x5IGluc2lkZSB1cGRhdGUoKSB3b3VsZCBjYXVzZVxuICAgICAgICAvLyBhIHJlLWVudHJhbnQgdXBkYXRlIGN5Y2xlIChDTTYgZGlzYWxsb3dzIHRoaXMpLlxuICAgICAgICBjb25zdCBoaXRzOiBBcnJheTx7XG4gICAgICAgICAgaWQ6ICAgICAgICAgc3RyaW5nO1xuICAgICAgICAgIGZyb206ICAgICAgIG51bWJlcjtcbiAgICAgICAgICB0bzogICAgICAgICBudW1iZXI7XG4gICAgICAgICAgY29tbWVudDogICAgc3RyaW5nO1xuICAgICAgICAgIHByb3NlQWJvdmU6IHN0cmluZztcbiAgICAgICAgfT4gPSBbXTtcblxuICAgICAgICBmb3IgKGNvbnN0IHRyIG9mIHVwZGF0ZS50cmFuc2FjdGlvbnMpIHtcbiAgICAgICAgICBpZiAoIXRyLmRvY0NoYW5nZWQpIGNvbnRpbnVlO1xuXG4gICAgICAgICAgdHIuY2hhbmdlcy5pdGVyQ2hhbmdlcygoX2ZBLCBfdEEsIGZyb21CLCBfdEIsIGluc2VydGVkKSA9PiB7XG4gICAgICAgICAgICAvLyBPbmx5IHRyaWdnZXIgb24gYSBzaW5nbGUgbmV3bGluZSBpbnNlcnRpb24gKEVudGVyIGtleSkuXG4gICAgICAgICAgICAvLyBpbnNlcnRlZC5sZW5ndGggPT09IDEgcnVsZXMgb3V0IHBhc3RlczsgaW5zZXJ0ZWQubGluZXMgPT09IDJcbiAgICAgICAgICAgIC8vIGNvbmZpcm1zIHRoZSBvbmUgY2hhcmFjdGVyIGlzIGEgbmV3bGluZS5cbiAgICAgICAgICAgIGlmIChpbnNlcnRlZC5sZW5ndGggIT09IDEgfHwgaW5zZXJ0ZWQubGluZXMgIT09IDIpIHJldHVybjtcbiAgICAgICAgICAgIGlmIChmcm9tQiA9PT0gMCkgcmV0dXJuO1xuXG4gICAgICAgICAgICAvLyBUaGUgY29tcGxldGVkIGxpbmUgc2l0cyBqdXN0IGJlZm9yZSB0aGUgaW5zZXJ0ZWQgbmV3bGluZS5cbiAgICAgICAgICAgIGNvbnN0IGxpbmUgID0gdXBkYXRlLnN0YXRlLmRvYy5saW5lQXQoZnJvbUIgLSAxKTtcbiAgICAgICAgICAgIGNvbnN0IG1hdGNoID0gbGluZS50ZXh0Lm1hdGNoKENPTU1FTlRfUEFUVEVSTik7XG4gICAgICAgICAgICBpZiAoIW1hdGNoKSByZXR1cm47XG5cbiAgICAgICAgICAgIGhpdHMucHVzaCh7XG4gICAgICAgICAgICAgIGlkOiAgICAgICAgIFN0cmluZygrK25leHRJZCksXG4gICAgICAgICAgICAgIGZyb206ICAgICAgIGxpbmUuZnJvbSxcbiAgICAgICAgICAgICAgdG86ICAgICAgICAgbGluZS50byxcbiAgICAgICAgICAgICAgY29tbWVudDogICAgbWF0Y2hbMV0udHJpbSgpLFxuICAgICAgICAgICAgICBwcm9zZUFib3ZlOiBleHRyYWN0UHJvc2VBYm92ZSh1cGRhdGUuc3RhdGUuZG9jLCBsaW5lLm51bWJlciksXG4gICAgICAgICAgICB9KTtcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIGlmIChoaXRzLmxlbmd0aCA9PT0gMCkgcmV0dXJuO1xuXG4gICAgICAgIC8vIERlZmVyIGRpc3BhdGNoIG91dCBvZiB0aGUgY3VycmVudCB1cGRhdGUgY3ljbGUuXG4gICAgICAgIFByb21pc2UucmVzb2x2ZSgpLnRoZW4oKCkgPT4ge1xuICAgICAgICAgIGZvciAoY29uc3QgaGl0IG9mIGhpdHMpIHtcbiAgICAgICAgICAgIC8vIEFwcGx5IHByb2Nlc3NpbmcgZGVjb3JhdGlvbi5cbiAgICAgICAgICAgIHRoaXMudmlldy5kaXNwYXRjaCh7XG4gICAgICAgICAgICAgIGVmZmVjdHM6IGFkZFByb2Nlc3NpbmdFZmZlY3Qub2YoeyBpZDogaGl0LmlkLCBmcm9tOiBoaXQuZnJvbSwgdG86IGhpdC50byB9KSxcbiAgICAgICAgICAgIH0pO1xuICAgICAgICAgICAgLy8gRmlyZSB0aGUgYXN5bmMgcGlwZWxpbmUgXHUyMDE0IHdyaXRlciBrZWVwcyB0eXBpbmcgd2hpbGUgdGhpcyBydW5zLlxuICAgICAgICAgICAgdm9pZCByb3V0ZXIucm91dGUodGhpcy52aWV3LCBoaXQuaWQsIGhpdC5jb21tZW50LCBoaXQucHJvc2VBYm92ZSk7XG4gICAgICAgICAgfVxuICAgICAgICB9KTtcbiAgICAgIH1cblxuICAgICAgZGVzdHJveSgpOiB2b2lkIHtcbiAgICAgICAgLy8gTm90aGluZyB0byB0ZWFyIGRvd24gXHUyMDE0IGJyaWRnZSBsaWZlY3ljbGUgaXMgb3duZWQgYnkgQ2xhdWRlQ29kZUJyaWRnZS5cbiAgICAgIH1cbiAgICB9XG4gICk7XG59XG4iLCAiLyoqXHJcbiAqIEFubm90YXRpb25TdG9yZS50cyBcdTIwMTQgUGVyc2lzdGVudCBhbm5vdGF0aW9uIHR5cGVzLCBzZXJpYWxpemF0aW9uLCBhbmQgZG9jdW1lbnQgc2Nhbm5pbmcuXHJcbiAqXHJcbiAqIEFsbCByZXNvbHZlZCBjb21tZW50IHN0YXRlIGlzIHN0b3JlZCBhcyBoaWRkZW4gSFRNTCBjb21tZW50cyBpbiB0aGUgZG9jdW1lbnQuXHJcbiAqIFRoZXNlIGFyZSBpbnZpc2libGUgaW4gT2JzaWRpYW4ncyByZWFkaW5nIG1vZGUgYW5kIHN1cnZpdmUgc2F2ZS9yZWxvYWQsIHNvIHRoZVxyXG4gKiBkb2N1bWVudCBpdHNlbGYgaXMgdGhlIHN0YXRlIHN0b3JlIFx1MjAxNCBubyBleHRlcm5hbCBkYXRhYmFzZSwgbm8gc3luYyBwcm9ibGVtLlxyXG4gKlxyXG4gKiBTZXJpYWxpemF0aW9uIGZvcm1hdCAoZnJvbSB0aGUgZGVzaWduIGRvY3VtZW50KTpcclxuICogICA8IS0tIHN0b3J5LWVuZ2luZTpmbGFnXHJcbiAqICAgICBpZD1cIi4uLlwiXHJcbiAqICAgICB0eXBlPVwiZmxhZ1wiXHJcbiAqICAgICAuLi5cclxuICogICAtLT5cclxuICpcclxuICogRGVjb3JhdGlvbiBzdGF0ZSBpcyBmdWxseSByZWNvbnN0cnVjdGFibGUgYnkgc2Nhbm5pbmcgdGhlc2UgbWFya2VycyBvbiBmaWxlIGxvYWQuXHJcbiAqL1xyXG5cclxuaW1wb3J0IHR5cGUgeyBUZXh0IH0gZnJvbSAnQGNvZGVtaXJyb3Ivc3RhdGUnO1xyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIFR5cGVzXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuZXhwb3J0IHR5cGUgQW5ub3RhdGlvblR5cGUgICA9ICdmbGFnJyB8ICdjbGFzc2lmeScgfCAnbG9va3VwJyB8ICd2ZXJpZnknIHwgJ2RyYWZ0JyB8ICdub3RlJyB8ICd0aHJlYWQnO1xyXG5leHBvcnQgdHlwZSBBbm5vdGF0aW9uU3RhdHVzID0gJ29wZW4nIHwgJ3Jlc29sdmVkJyB8ICdzdGFsZSc7XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIEJhc2VBbm5vdGF0aW9uIHtcclxuICBpZDogICAgICAgICAgIHN0cmluZztcclxuICB0eXBlOiAgICAgICAgIEFubm90YXRpb25UeXBlO1xyXG4gIGNyZWF0ZWQ6ICAgICAgc3RyaW5nOyAgICAgICAgICAvLyBJU08gODYwMVxyXG4gIG1vZGlmaWVkOiAgICAgc3RyaW5nOyAgICAgICAgICAvLyBJU08gODYwMVxyXG4gIGZpbGU6ICAgICAgICAgc3RyaW5nOyAgICAgICAgICAvLyB2YXVsdC1yZWxhdGl2ZSBwYXRoXHJcbiAgbGluZTogICAgICAgICBudW1iZXI7ICAgICAgICAgIC8vIHNvZnQgcmVmZXJlbmNlOyBwb3NpdGlvbiBtYXBwaW5nIGhhbmRsZXMgZHJpZnRcclxuICBzdGF0dXM6ICAgICAgIEFubm90YXRpb25TdGF0dXM7XHJcbiAgY29udGV4dF9oYXNoOiBzdHJpbmc7ICAgICAgICAgIC8vIGhhc2ggb2Ygc3Vycm91bmRpbmcgcHJvc2UgYXQgY3JlYXRpb24gdGltZVxyXG59XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIEZsYWdBbm5vdGF0aW9uIGV4dGVuZHMgQmFzZUFubm90YXRpb24ge1xyXG4gIHR5cGU6ICAgICAnZmxhZyc7XHJcbiAgY2F0ZWdvcnk6IHN0cmluZzsgIC8vIHRvZG8gfCBjb250aW51aXR5IHwgcGFjaW5nIHwgcmVzZWFyY2ggfCBub25lIHwgW2N1c3RvbV1cclxuICB0ZXh0OiAgICAgc3RyaW5nOyAgLy8gZmxhZyB0ZXh0IGFzIHdyaXR0ZW5cclxuICAvLyBOb3RlOiBjb2xvciwgZmdDb2xvciwgaWNvbiBhcmUgTk9UIHN0b3JlZCBcdTIwMTQgdGhleSBhcmUgcmVzb2x2ZWQgZnJvbSBzZXR0aW5nc1xyXG4gIC8vIGF0IHJlbmRlciB0aW1lIHNvIHRoYXQgc2V0dGluZ3MgY2hhbmdlcyBhcHBseSByZXRyb2FjdGl2ZWx5IHRvIGFsbCBhbm5vdGF0aW9ucy5cclxufVxyXG5cclxuLyoqXHJcbiAqIFBlbmRpbmcgcGlwZWxpbmUgYW5ub3RhdGlvbiBcdTIwMTQgY3JlYXRlZCB3aGVuIENsYXVkZSBjbGFzc2lmaWVzIGEgY29tbWVudCBidXRcclxuICogdGhlIHRhcmdldCBwaXBlbGluZSBpcyBub3QgeWV0IGltcGxlbWVudGVkIChvciBhd2FpdGluZyBleGVjdXRpb24pLlxyXG4gKlxyXG4gKiBSZW5kZXJlZCBhcyBhIGNvbG9yZWQgYmxvY2sgc2hvd2luZyB0aGUgb3JpZ2luYWwgY29tbWVudCB0ZXh0IHdpdGggYSB0b29sdGlwXHJcbiAqIGNvbnRhaW5pbmcgQ2xhdWRlJ3MgcmVhc29uaW5nLCBzbyBjbGFzc2lmaWNhdGlvbiBjYW4gYmUgdGVzdGVkIHZpc3VhbGx5XHJcbiAqIGJlZm9yZSBhbnkgcGlwZWxpbmUgaXMgd2lyZWQgdXAuXHJcbiAqXHJcbiAqIFdoZW4gdGhlIHBpcGVsaW5lIGlzIGltcGxlbWVudGVkIGl0IHdpbGwgY29uc3VtZSBgY29tbWVudGAgYXMgaXRzIGluc3RydWN0aW9uXHJcbiAqIGFuZCByZXBsYWNlIHRoaXMgYW5ub3RhdGlvbiB3aXRoIHRoZSBwaXBlbGluZSdzIHJlc3VsdC5cclxuICovXHJcbmV4cG9ydCBpbnRlcmZhY2UgQ2xhc3NpZnlBbm5vdGF0aW9uIGV4dGVuZHMgQmFzZUFubm90YXRpb24ge1xyXG4gIHR5cGU6ICAgICAgICdjbGFzc2lmeSc7XHJcbiAgY2F0ZWdvcnk6ICAgc3RyaW5nOyAgLy8gZHJhZnQgfCBsb29rdXAgfCB2ZXJpZnkgfCBub3RlIHwgdGhyZWFkXHJcbiAgY29tbWVudDogICAgc3RyaW5nOyAgLy8gb3JpZ2luYWwgY29tbWVudCB0ZXh0IFx1MjAxNCBpbnN0cnVjdGlvbiBmb3IgdGhlIGZ1dHVyZSBwaXBlbGluZVxyXG4gIGNvbmZpZGVuY2U6IHN0cmluZzsgIC8vIGhpZ2ggfCBtZWRpdW0gfCBsb3dcclxuICByZWFzb25pbmc6ICBzdHJpbmc7ICAvLyBDbGF1ZGUncyBvbmUtc2VudGVuY2UgcmVhc29uaW5nXHJcbn1cclxuXHJcbi8vIFVuaW9uIFx1MjAxNCBleHRlbmQgYXMgcGlwZWxpbmVzIGFyZSBpbXBsZW1lbnRlZFxyXG5leHBvcnQgdHlwZSBBbm5vdGF0aW9uID0gRmxhZ0Fubm90YXRpb24gfCBDbGFzc2lmeUFubm90YXRpb247XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gVXRpbGl0aWVzXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuLyoqIEdlbmVyYXRlIGEgdW5pcXVlIGFubm90YXRpb24gSUQuICovXHJcbmV4cG9ydCBmdW5jdGlvbiBnZW5lcmF0ZUlkKCk6IHN0cmluZyB7XHJcbiAgaWYgKHR5cGVvZiBjcnlwdG8gIT09ICd1bmRlZmluZWQnICYmIHR5cGVvZiBjcnlwdG8ucmFuZG9tVVVJRCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgcmV0dXJuIGNyeXB0by5yYW5kb21VVUlEKCk7XHJcbiAgfVxyXG4gIC8vIEZhbGxiYWNrIChzaG91bGQgbm90IGJlIG5lZWRlZCBpbiBFbGVjdHJvbilcclxuICByZXR1cm4gRGF0ZS5ub3coKS50b1N0cmluZygzNikgKyBNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyKTtcclxufVxyXG5cclxuLyoqIGRqYjIgaGFzaCBvZiBhIHN0cmluZyBcdTIwMTQgdXNlZCBmb3IgY29udGV4dF9oYXNoIHN0YWxlLWRldGVjdGlvbi4gKi9cclxuZXhwb3J0IGZ1bmN0aW9uIGhhc2hDb250ZXh0KHRleHQ6IHN0cmluZyk6IHN0cmluZyB7XHJcbiAgbGV0IGggPSA1MzgxO1xyXG4gIGZvciAobGV0IGkgPSAwOyBpIDwgdGV4dC5sZW5ndGg7IGkrKykge1xyXG4gICAgaCA9ICgoKGggPDwgNSkgKyBoKSArIHRleHQuY2hhckNvZGVBdChpKSkgfCAwO1xyXG4gIH1cclxuICByZXR1cm4gKGggPj4+IDApLnRvU3RyaW5nKDE2KS5wYWRTdGFydCg4LCAnMCcpO1xyXG59XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gU2VyaWFsaXphdGlvblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuXHJcbi8qKiBFc2NhcGUgYSBzdHJpbmcgZm9yIHVzZSBhcyBhIGRvdWJsZS1xdW90ZWQgSFRNTCBhdHRyaWJ1dGUgdmFsdWUuICovXHJcbmZ1bmN0aW9uIGVzY0F0dHIodmFsdWU6IHN0cmluZyk6IHN0cmluZyB7XHJcbiAgcmV0dXJuIHZhbHVlXHJcbiAgICAucmVwbGFjZSgvJi9nLCAgJyZhbXA7JylcclxuICAgIC5yZXBsYWNlKC9cIi9nLCAgJyZxdW90OycpXHJcbiAgICAucmVwbGFjZSgvXFxuL2csICcmIzEwOycpXHJcbiAgICAucmVwbGFjZSgvXFxyL2csICcmIzEzOycpO1xyXG59XHJcblxyXG4vKiogVW5lc2NhcGUgYSBkb3VibGUtcXVvdGVkIEhUTUwgYXR0cmlidXRlIHZhbHVlLiAqL1xyXG5mdW5jdGlvbiB1bmVzY0F0dHIodmFsdWU6IHN0cmluZyk6IHN0cmluZyB7XHJcbiAgcmV0dXJuIHZhbHVlXHJcbiAgICAucmVwbGFjZSgvJiMxMzsvZywgJ1xccicpXHJcbiAgICAucmVwbGFjZSgvJiMxMDsvZywgJ1xcbicpXHJcbiAgICAucmVwbGFjZSgvJnF1b3Q7L2csICdcIicpXHJcbiAgICAucmVwbGFjZSgvJmFtcDsvZywgICcmJyk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBTZXJpYWxpemUgYW4gYW5ub3RhdGlvbiB0byBhIGhpZGRlbiBIVE1MIGNvbW1lbnQgc3RyaW5nLlxyXG4gKiBNdWx0aS1saW5lIGZvcm1hdCBtYXRjaGVzIHRoZSBkZXNpZ24gZG9jdW1lbnQgZXhhY3RseS5cclxuICovXHJcbmV4cG9ydCBmdW5jdGlvbiBzZXJpYWxpemVBbm5vdGF0aW9uKGFubjogQW5ub3RhdGlvbik6IHN0cmluZyB7XHJcbiAgY29uc3QgbGluZXM6IHN0cmluZ1tdID0gW2A8IS0tIHN0b3J5LWVuZ2luZToke2Fubi50eXBlfWBdO1xyXG4gIGZvciAoY29uc3QgW2tleSwgdmFsdWVdIG9mIE9iamVjdC5lbnRyaWVzKGFubikpIHtcclxuICAgIGlmIChrZXkgPT09ICd0eXBlJykgY29udGludWU7ICAvLyBhbHJlYWR5IGluIHRoZSBvcGVuaW5nIHRhZ1xyXG4gICAgbGluZXMucHVzaChgICAke2tleX09XCIke2VzY0F0dHIoU3RyaW5nKHZhbHVlID8/ICcnKSl9XCJgKTtcclxuICB9XHJcbiAgbGluZXMucHVzaCgnLS0+Jyk7XHJcbiAgcmV0dXJuIGxpbmVzLmpvaW4oJyAnKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIFBhcnNlIGEgc2luZ2xlIEhUTUwgY29tbWVudCBzdHJpbmcgYmFjayBpbnRvIGFuIEFubm90YXRpb24uXHJcbiAqIFJldHVybnMgbnVsbCBpZiB0aGUgY29tbWVudCBpcyBub3QgYSBzdG9yeS1lbmdpbmUgYW5ub3RhdGlvbi5cclxuICovXHJcbmV4cG9ydCBmdW5jdGlvbiBkZXNlcmlhbGl6ZUFubm90YXRpb24oY29tbWVudDogc3RyaW5nKTogQW5ub3RhdGlvbiB8IG51bGwge1xyXG4gIGNvbnN0IHR5cGVNYXRjaCA9IGNvbW1lbnQubWF0Y2goLzwhLS1cXHMqc3RvcnktZW5naW5lOihcXHcrKS8pO1xyXG4gIGlmICghdHlwZU1hdGNoKSByZXR1cm4gbnVsbDtcclxuXHJcbiAgY29uc3QgdHlwZSA9IHR5cGVNYXRjaFsxXSBhcyBBbm5vdGF0aW9uVHlwZTtcclxuICBjb25zdCBhdHRyczogUmVjb3JkPHN0cmluZywgdW5rbm93bj4gPSB7IHR5cGUgfTtcclxuXHJcbiAgY29uc3QgYXR0clJlID0gL1xccysoXFx3Kyk9XCIoW15cIl0qKVwiL2c7XHJcbiAgbGV0IG06IFJlZ0V4cEV4ZWNBcnJheSB8IG51bGw7XHJcbiAgd2hpbGUgKChtID0gYXR0clJlLmV4ZWMoY29tbWVudCkpICE9PSBudWxsKSB7XHJcbiAgICBjb25zdCBrZXkgICA9IG1bMV07XHJcbiAgICBjb25zdCB2YWx1ZSA9IHVuZXNjQXR0cihtWzJdKTtcclxuICAgIC8vIENvZXJjZSBrbm93biBudW1lcmljIGZpZWxkc1xyXG4gICAgYXR0cnNba2V5XSA9IGtleSA9PT0gJ2xpbmUnID8gKHBhcnNlSW50KHZhbHVlLCAxMCkgfHwgMCkgOiB2YWx1ZTtcclxuICB9XHJcblxyXG4gIHJldHVybiBhdHRycyBhcyB1bmtub3duIGFzIEFubm90YXRpb247XHJcbn1cclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBEb2N1bWVudCBzY2FubmluZ1xyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuXHJcbmV4cG9ydCBpbnRlcmZhY2UgRm91bmRBbm5vdGF0aW9uIHtcclxuICBhbm5vdGF0aW9uOiBBbm5vdGF0aW9uO1xyXG4gIC8qKiBDaGFyYWN0ZXIgb2Zmc2V0IG9mIHRoZSBIVE1MIGNvbW1lbnQncyBvcGVuaW5nIGA8YCBpbiB0aGUgZG9jdW1lbnQuICovXHJcbiAgcG9zOiBudW1iZXI7XHJcbn1cclxuXHJcbi8qKiBNYXRjaGVzIGFueSBzdG9yeS1lbmdpbmUgSFRNTCBjb21tZW50LCBpbmNsdWRpbmcgbXVsdGktbGluZSBvbmVzLiAqL1xyXG5jb25zdCBBTk5PVEFUSU9OX1JFID0gLzwhLS1cXHMqc3RvcnktZW5naW5lOlxcdytbXFxzXFxTXSo/LS0+L2c7XHJcblxyXG4vKipcclxuICogU2NhbiBhIENNNiBkb2N1bWVudCBmb3IgYWxsIHN0b3J5LWVuZ2luZSBhbm5vdGF0aW9ucy5cclxuICogUmV0dXJucyBlYWNoIGFubm90YXRpb24gcGFpcmVkIHdpdGggaXRzIGRvY3VtZW50IHBvc2l0aW9uLlxyXG4gKiBTYWZlIHRvIGNhbGwgb24gZXZlcnkgZmlsZSBvcGVuIFx1MjAxNCBPKG4pIGluIGRvY3VtZW50IGxlbmd0aC5cclxuICovXHJcbmV4cG9ydCBmdW5jdGlvbiBzY2FuQW5ub3RhdGlvbnMoZG9jOiBUZXh0KTogRm91bmRBbm5vdGF0aW9uW10ge1xyXG4gIGNvbnN0IHRleHQgPSBkb2MudG9TdHJpbmcoKTtcclxuICBjb25zdCByZXN1bHRzOiBGb3VuZEFubm90YXRpb25bXSA9IFtdO1xyXG5cclxuICBBTk5PVEFUSU9OX1JFLmxhc3RJbmRleCA9IDA7ICAvLyByZXNldCBzaW5jZSB0aGUgcmVnZXggaXMgbW9kdWxlLWxldmVsXHJcbiAgbGV0IG06IFJlZ0V4cEV4ZWNBcnJheSB8IG51bGw7XHJcbiAgd2hpbGUgKChtID0gQU5OT1RBVElPTl9SRS5leGVjKHRleHQpKSAhPT0gbnVsbCkge1xyXG4gICAgY29uc3QgYW5uID0gZGVzZXJpYWxpemVBbm5vdGF0aW9uKG1bMF0pO1xyXG4gICAgaWYgKGFubikgcmVzdWx0cy5wdXNoKHsgYW5ub3RhdGlvbjogYW5uLCBwb3M6IG0uaW5kZXggfSk7XHJcbiAgfVxyXG5cclxuICByZXR1cm4gcmVzdWx0cztcclxufVxyXG4iLCAiLyoqXHJcbiAqIENsYXNzaWZpY2F0aW9uUm91dGVyLnRzIFx1MjAxNCBFbnRyeSBwb2ludCBmb3IgYWxsIC8vIGNvbW1lbnQgcHJvY2Vzc2luZy5cclxuICpcclxuICogUmVjZWl2ZXMgYSBjb21wbGV0ZWQgLy8gY29tbWVudCBhbmQgcm91dGVzIGl0IHRvIHRoZSBhcHByb3ByaWF0ZSBwaXBlbGluZTpcclxuICpcclxuICogICBFeHBsaWNpdCBoaW50cyAoZGV0ZXJtaW5pc3RpYywgbm8gQ2xhdWRlIGNhbGwpOlxyXG4gKiAgICAgZmxhZ1s6W2NhdGVnb3J5XV0gPHRleHQ+ICBcdTIxOTIgRmxhZyBwaXBlbGluZVxyXG4gKiAgICAgbm90ZSA8dGV4dD4gICAgICAgICAgICAgICBcdTIxOTIgTm90ZSBwaXBlbGluZSAoc3R1YilcclxuICogICAgIGRyYWZ0IDx0ZXh0PiAgICAgICAgICAgICAgXHUyMTkyIERyYWZ0IHBpcGVsaW5lIChzdHViKVxyXG4gKlxyXG4gKiAgIEV2ZXJ5dGhpbmcgZWxzZSBcdTIxOTIgVHVybiAxIENsYXVkZSBjbGFzc2lmaWNhdGlvbiBcdTIxOTIgcm91dGUgYnkgcmVzdWx0XHJcbiAqXHJcbiAqIFRoZSByb3V0ZXIgb3ducyBhbGwgZG9jdW1lbnQgbXV0YXRpb25zIGZvciBpdHMgcGlwZWxpbmVzLiBJdCByZWFkcyBjdXJyZW50XHJcbiAqIHBvc2l0aW9ucyBmcm9tIHByb2Nlc3NpbmdGaWVsZCBzbyBsb2NhdGlvbiBpcyBhbHdheXMgYWNjdXJhdGUgZXZlbiBpZiB0aGVcclxuICogd3JpdGVyIGhhcyB0eXBlZCBlbHNld2hlcmUgc2luY2UgdGhlIGNvbW1lbnQgd2FzIGZpcmVkLlxyXG4gKi9cclxuXHJcbmltcG9ydCB0eXBlIHsgQXBwIH0gZnJvbSAnb2JzaWRpYW4nO1xyXG5pbXBvcnQgdHlwZSB7IEVkaXRvclZpZXcgfSBmcm9tICdAY29kZW1pcnJvci92aWV3JztcclxuaW1wb3J0IHsgVGFza1F1ZXVlLCBQcmlvcml0eSB9IGZyb20gJy4uL2NvcmUvVGFza1F1ZXVlJztcclxuaW1wb3J0IHsgZ2V0UGVuZGluZ0NvbW1lbnQsIHJlbW92ZVByb2Nlc3NpbmdFZmZlY3QgfSBmcm9tICcuL0RlY29yYXRpb25NYW5hZ2VyJztcclxuaW1wb3J0IHtcclxuICBnZW5lcmF0ZUlkLFxyXG4gIGhhc2hDb250ZXh0LFxyXG4gIHNlcmlhbGl6ZUFubm90YXRpb24sXHJcbiAgdHlwZSBGbGFnQW5ub3RhdGlvbixcclxuICB0eXBlIENsYXNzaWZ5QW5ub3RhdGlvbixcclxufSBmcm9tICcuL0Fubm90YXRpb25TdG9yZSc7XHJcbmltcG9ydCB7IGNsYXNzaWZ5UHJvbXB0LCBpbml0UHJvbXB0cyB9IGZyb20gJy4uL3Byb21wdHMnO1xyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIENhdGVnb3J5IGNvbmZpZ3VyYXRpb24gdHlwZSAoYWxzbyBpbXBvcnRlZCBieSBtYWluLnRzIGZvciBzZXR0aW5ncylcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIEZsYWdDYXRlZ29yeUNvbmZpZyB7XHJcbiAgLyoqIFRoZSBrZXl3b3JkIHVzZWQgaW4gYC8vIGZsYWc6PGtleT5gLiAqL1xyXG4gIGtleTogICAgIHN0cmluZztcclxuICAvKiogQmxvY2sgYmFja2dyb3VuZCBjb2xvciwgZS5nLiBcIiNmNTllMGJcIi4gKi9cclxuICBjb2xvcjogICBzdHJpbmc7XHJcbiAgLyoqIEJsb2NrIHRleHQvaWNvbiBmb3JlZ3JvdW5kIGNvbG9yLCBlLmcuIFwiI2ZmZmZmZlwiLiAqL1xyXG4gIGZnQ29sb3I6IHN0cmluZztcclxuICAvKiogT3B0aW9uYWwgTHVjaWRlIGljb24gbmFtZS4gKi9cclxuICBpY29uPzogICBzdHJpbmc7XHJcbn1cclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBGbGFnIHBhcnNpbmdcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG5pbnRlcmZhY2UgUGFyc2VkRmxhZyB7XHJcbiAgY2F0ZWdvcnk6IHN0cmluZztcclxuICB0ZXh0OiAgICAgc3RyaW5nO1xyXG59XHJcblxyXG5mdW5jdGlvbiBwYXJzZUZsYWcoY29tbWVudDogc3RyaW5nKTogUGFyc2VkRmxhZyB8IG51bGwge1xyXG4gIC8vIGZsYWc6Y2F0ZWdvcnkgPHRleHQ+XHJcbiAgbGV0IG0gPSBjb21tZW50Lm1hdGNoKC9eZmxhZzooXFx3KylcXHMrKC4qKS9pKTtcclxuICBpZiAobSkgcmV0dXJuIHsgY2F0ZWdvcnk6IG1bMV0udG9Mb3dlckNhc2UoKSwgdGV4dDogbVsyXS50cmltKCkgfTtcclxuXHJcbiAgLy8gZmxhZzogPHRleHQ+ICAoY29sb24sIG5vIGNhdGVnb3J5IGtleXdvcmQpXHJcbiAgbSA9IGNvbW1lbnQubWF0Y2goL15mbGFnOlxccysoLispL2kpO1xyXG4gIGlmIChtKSByZXR1cm4geyBjYXRlZ29yeTogJ25vbmUnLCB0ZXh0OiBtWzFdLnRyaW0oKSB9O1xyXG5cclxuICAvLyBmbGFnIDx0ZXh0PiAgKG5vIGNvbG9uKVxyXG4gIG0gPSBjb21tZW50Lm1hdGNoKC9eZmxhZ1xccysoLispL2kpO1xyXG4gIGlmIChtKSByZXR1cm4geyBjYXRlZ29yeTogJ25vbmUnLCB0ZXh0OiBtWzFdLnRyaW0oKSB9O1xyXG5cclxuICByZXR1cm4gbnVsbDtcclxufVxyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIENsYXNzaWZpY2F0aW9uIHJlc3BvbnNlXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuaW50ZXJmYWNlIENsYXNzaWZ5UmVzdWx0IHtcclxuICBjYXRlZ29yeTogICAnZmxhZycgfCAnbG9va3VwJyB8ICd2ZXJpZnknIHwgJ2RyYWZ0JyB8ICdub3RlJyB8ICd0aHJlYWQnO1xyXG4gIGNvbmZpZGVuY2U6ICdoaWdoJyB8ICdtZWRpdW0nIHwgJ2xvdyc7XHJcbiAgcmVhc29uaW5nOiAgc3RyaW5nO1xyXG59XHJcblxyXG5mdW5jdGlvbiBwYXJzZUNsYXNzaWZpY2F0aW9uKHJhdzogc3RyaW5nKTogQ2xhc3NpZnlSZXN1bHQgfCBudWxsIHtcclxuICB0cnkge1xyXG4gICAgLy8gU3RyaXAgbWFya2Rvd24gZmVuY2VzIGlmIENsYXVkZSBhZGRlZCB0aGVtIGRlc3BpdGUgdGhlIHByb21wdFxyXG4gICAgY29uc3QganNvbiA9IHJhdy5yZXBsYWNlKC9eYGBgKD86anNvbik/XFxuPy9tLCAnJykucmVwbGFjZSgvXFxuP2BgYCQvbSwgJycpLnRyaW0oKTtcclxuICAgIGNvbnN0IG9iaiA9IEpTT04ucGFyc2UoanNvbikgYXMgQ2xhc3NpZnlSZXN1bHQ7XHJcbiAgICBpZiAoIW9iai5jYXRlZ29yeSkgcmV0dXJuIG51bGw7XHJcbiAgICByZXR1cm4gb2JqO1xyXG4gIH0gY2F0Y2gge1xyXG4gICAgcmV0dXJuIG51bGw7XHJcbiAgfVxyXG59XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gQ2xhc3NpZmljYXRpb25Sb3V0ZXJcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG5leHBvcnQgY2xhc3MgQ2xhc3NpZmljYXRpb25Sb3V0ZXIge1xyXG4gIHByaXZhdGUgcmVhZG9ubHkgdGFza1F1ZXVlOiBUYXNrUXVldWU7XHJcbiAgcHJpdmF0ZSByZWFkb25seSBhcHA6ICAgICAgIEFwcDtcclxuXHJcbiAgY29uc3RydWN0b3IoXHJcbiAgICB0YXNrUXVldWU6IFRhc2tRdWV1ZSxcclxuICAgIGFwcDogICAgICAgQXBwLFxyXG4gICAgdmF1bHRQYXRoOiBzdHJpbmcsXHJcbiAgKSB7XHJcbiAgICB0aGlzLnRhc2tRdWV1ZSA9IHRhc2tRdWV1ZTtcclxuICAgIHRoaXMuYXBwICAgICAgID0gYXBwO1xyXG4gICAgaW5pdFByb21wdHModmF1bHRQYXRoKTtcclxuICB9XHJcblxyXG4gIC8qKlxyXG4gICAqIE1haW4gZW50cnkgcG9pbnQuIENhbGxlZCBmcm9tIElubGluZUNvbW1lbnRQbHVnaW4gb25jZSBhIC8vIGNvbW1lbnQgbGluZVxyXG4gICAqIGlzIGNvbXBsZXRlLiBUaGUgcHJvY2Vzc2luZyBkZWNvcmF0aW9uIGlzIGFscmVhZHkgYXBwbGllZDsgdGhpcyBtZXRob2RcclxuICAgKiByZXNvbHZlcyBpdCB2aWEgdGhlIGFwcHJvcHJpYXRlIHBpcGVsaW5lLlxyXG4gICAqXHJcbiAgICogQHBhcmFtIHZpZXcgICAgICAgVGhlIGVkaXRvciB2aWV3LlxyXG4gICAqIEBwYXJhbSBpZCAgICAgICAgIFBlbmRpbmcgY29tbWVudCBJRCAocmVnaXN0ZXJlZCBpbiBwcm9jZXNzaW5nRmllbGQpLlxyXG4gICAqIEBwYXJhbSBjb21tZW50ICAgIENvbW1lbnQgdGV4dCAoZXZlcnl0aGluZyBhZnRlciAvLywgdHJpbW1lZCkuXHJcbiAgICogQHBhcmFtIHByb3NlQWJvdmUgVGV4dCBibG9jayBhYm92ZSB0aGUgY29tbWVudCB0byB0aGUgbmVhcmVzdCBlbXB0eSBsaW5lLlxyXG4gICAqL1xyXG4gIGFzeW5jIHJvdXRlKFxyXG4gICAgdmlldzogICAgICAgRWRpdG9yVmlldyxcclxuICAgIGlkOiAgICAgICAgIHN0cmluZyxcclxuICAgIGNvbW1lbnQ6ICAgIHN0cmluZyxcclxuICAgIHByb3NlQWJvdmU6IHN0cmluZyxcclxuICApOiBQcm9taXNlPHZvaWQ+IHtcclxuICAgIC8vIC0tLSBFeHBsaWNpdCBoaW50OiBmbGFnIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4gICAgY29uc3QgZmxhZyA9IHBhcnNlRmxhZyhjb21tZW50KTtcclxuICAgIGlmIChmbGFnKSB7XHJcbiAgICAgIGF3YWl0IHRoaXMuaGFuZGxlRmxhZyh2aWV3LCBpZCwgcHJvc2VBYm92ZSwgZmxhZy5jYXRlZ29yeSwgZmxhZy50ZXh0KTtcclxuICAgICAgcmV0dXJuO1xyXG4gICAgfVxyXG5cclxuICAgIC8vIC0tLSBFeHBsaWNpdCBoaW50OiBub3RlIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4gICAgaWYgKC9ebm90ZVxccysvaS50ZXN0KGNvbW1lbnQpKSB7XHJcbiAgICAgIHRoaXMucmVzb2x2ZVdpdGhDbGFzc2lmeSh2aWV3LCBpZCwgcHJvc2VBYm92ZSwgJ25vdGUnLCBjb21tZW50LnNsaWNlKDUpLnRyaW0oKSwgJ2hpZ2gnLCAnRXhwbGljaXQgbm90ZSBoaW50LicpO1xyXG4gICAgICByZXR1cm47XHJcbiAgICB9XHJcblxyXG4gICAgLy8gLS0tIEV4cGxpY2l0IGhpbnQ6IGRyYWZ0IC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbiAgICBpZiAoL15kcmFmdFxccysvaS50ZXN0KGNvbW1lbnQpKSB7XHJcbiAgICAgIHRoaXMucmVzb2x2ZVdpdGhDbGFzc2lmeSh2aWV3LCBpZCwgcHJvc2VBYm92ZSwgJ2RyYWZ0JywgY29tbWVudC5zbGljZSg2KS50cmltKCksICdoaWdoJywgJ0V4cGxpY2l0IGRyYWZ0IGhpbnQuJyk7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICAvLyAtLS0gRXhwbGljaXQgaGludDogbG9va3VwIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbiAgICBpZiAoL15sb29rdXBcXHMrL2kudGVzdChjb21tZW50KSkge1xyXG4gICAgICB0aGlzLnJlc29sdmVXaXRoQ2xhc3NpZnkodmlldywgaWQsIHByb3NlQWJvdmUsICdsb29rdXAnLCBjb21tZW50LnNsaWNlKDcpLnRyaW0oKSwgJ2hpZ2gnLCAnRXhwbGljaXQgbG9va3VwIGhpbnQuJyk7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICAvLyAtLS0gRXhwbGljaXQgaGludDogdmVyaWZ5IC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbiAgICBpZiAoL152ZXJpZnlcXHMrL2kudGVzdChjb21tZW50KSkge1xyXG4gICAgICB0aGlzLnJlc29sdmVXaXRoQ2xhc3NpZnkodmlldywgaWQsIHByb3NlQWJvdmUsICd2ZXJpZnknLCBjb21tZW50LnNsaWNlKDcpLnRyaW0oKSwgJ2hpZ2gnLCAnRXhwbGljaXQgdmVyaWZ5IGhpbnQuJyk7XHJcbiAgICAgIHJldHVybjtcclxuICAgIH1cclxuXHJcbiAgICAvLyAtLS0gTm8gZXhwbGljaXQgaGludDogY2xhc3NpZnkgd2l0aCBDbGF1ZGUgLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuICAgIGF3YWl0IHRoaXMuY2xhc3NpZnlBbmRSb3V0ZSh2aWV3LCBpZCwgY29tbWVudCwgcHJvc2VBYm92ZSk7XHJcbiAgfVxyXG5cclxuICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuICAvLyBGbGFnIHBpcGVsaW5lXHJcbiAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG4gIHByaXZhdGUgYXN5bmMgaGFuZGxlRmxhZyhcclxuICAgIHZpZXc6ICAgICAgIEVkaXRvclZpZXcsXHJcbiAgICBpZDogICAgICAgICBzdHJpbmcsXHJcbiAgICBwcm9zZUFib3ZlOiBzdHJpbmcsXHJcbiAgICBjYXRlZ29yeTogICBzdHJpbmcsXHJcbiAgICB0ZXh0OiAgICAgICBzdHJpbmcsXHJcbiAgKTogUHJvbWlzZTx2b2lkPiB7XHJcbiAgICBjb25zdCBtYXJrID0gZ2V0UGVuZGluZ0NvbW1lbnQodmlldy5zdGF0ZSwgaWQpO1xyXG4gICAgaWYgKCFtYXJrKSByZXR1cm47XHJcblxyXG4gICAgY29uc3QgZmlsZVBhdGggICAgPSB0aGlzLmFwcC53b3Jrc3BhY2UuZ2V0QWN0aXZlRmlsZSgpPy5wYXRoID8/ICcnO1xyXG4gICAgY29uc3QgZG9jICAgICAgICAgPSB2aWV3LnN0YXRlLmRvYztcclxuICAgIGNvbnN0IGNvbW1lbnRMaW5lID0gZG9jLmxpbmVBdChtYXJrLmZyb20pO1xyXG5cclxuICAgIGNvbnN0IG5vdyA9IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKTtcclxuXHJcbiAgICBjb25zdCBhbm46IEZsYWdBbm5vdGF0aW9uID0ge1xyXG4gICAgICBpZDogICAgICAgICAgIGdlbmVyYXRlSWQoKSxcclxuICAgICAgdHlwZTogICAgICAgICAnZmxhZycsXHJcbiAgICAgIGNyZWF0ZWQ6ICAgICAgbm93LFxyXG4gICAgICBtb2RpZmllZDogICAgIG5vdyxcclxuICAgICAgZmlsZTogICAgICAgICBmaWxlUGF0aCxcclxuICAgICAgbGluZTogICAgICAgICBjb21tZW50TGluZS5udW1iZXIsXHJcbiAgICAgIHN0YXR1czogICAgICAgJ29wZW4nLFxyXG4gICAgICBjb250ZXh0X2hhc2g6IGhhc2hDb250ZXh0KHByb3NlQWJvdmUpLFxyXG4gICAgICBjYXRlZ29yeSxcclxuICAgICAgdGV4dCxcclxuICAgIH07XHJcblxyXG4gICAgY29uc3QgaHRtbENvbW1lbnQgPSBzZXJpYWxpemVBbm5vdGF0aW9uKGFubik7XHJcblxyXG4gICAgdmlldy5kaXNwYXRjaCh7XHJcbiAgICAgIGNoYW5nZXM6IHsgZnJvbTogbWFyay5mcm9tLCB0bzogbWFyay50bywgaW5zZXJ0OiBodG1sQ29tbWVudCB9LFxyXG4gICAgICBlZmZlY3RzOiBbcmVtb3ZlUHJvY2Vzc2luZ0VmZmVjdC5vZih7IGlkIH0pXSxcclxuICAgIH0pO1xyXG4gIH1cclxuXHJcbiAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbiAgLy8gQ2xhdWRlIGNsYXNzaWZpY2F0aW9uIFx1MjE5MiByb3V0ZVxyXG4gIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuICBwcml2YXRlIGFzeW5jIGNsYXNzaWZ5QW5kUm91dGUoXHJcbiAgICB2aWV3OiAgICAgICBFZGl0b3JWaWV3LFxyXG4gICAgaWQ6ICAgICAgICAgc3RyaW5nLFxyXG4gICAgY29tbWVudDogICAgc3RyaW5nLFxyXG4gICAgcHJvc2VBYm92ZTogc3RyaW5nLFxyXG4gICk6IFByb21pc2U8dm9pZD4ge1xyXG4gICAgdHJ5IHtcclxuICAgICAgY29uc3QgcHJvbXB0ICAgPSBjbGFzc2lmeVByb21wdChjb21tZW50LCBwcm9zZUFib3ZlKTtcclxuICAgICAgY29uc3QgaGFuZGxlICAgPSB0aGlzLnRhc2tRdWV1ZS5zdWJtaXQocHJvbXB0LCB7IHByaW9yaXR5OiBQcmlvcml0eS5Ob3JtYWwgfSk7XHJcbiAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgaGFuZGxlLnByb21pc2U7XHJcblxyXG4gICAgICBpZiAocmVzcG9uc2UuaXNfZXJyb3IpIHtcclxuICAgICAgICB0aGlzLnJlc29sdmVXaXRoVGV4dCh2aWV3LCBpZCwgYFtDbGFzc2lmaWNhdGlvbiBlcnJvcjogJHtyZXNwb25zZS5yZXN1bHR9XWApO1xyXG4gICAgICAgIHJldHVybjtcclxuICAgICAgfVxyXG5cclxuICAgICAgY29uc3QgcmVzdWx0ID0gcGFyc2VDbGFzc2lmaWNhdGlvbihyZXNwb25zZS5yZXN1bHQpO1xyXG4gICAgICBpZiAoIXJlc3VsdCkge1xyXG4gICAgICAgIGNvbnNvbGUud2FybignW0NsYXNzaWZpY2F0aW9uUm91dGVyXSBDb3VsZCBub3QgcGFyc2UgY2xhc3NpZmljYXRpb246JywgcmVzcG9uc2UucmVzdWx0KTtcclxuICAgICAgICB0aGlzLnJlc29sdmVXaXRoVGV4dCh2aWV3LCBpZCwgYFtDb3VsZCBub3QgY2xhc3NpZnkgY29tbWVudCBcdTIwMTQgY2hlY2sgY29uc29sZV1gKTtcclxuICAgICAgICByZXR1cm47XHJcbiAgICAgIH1cclxuXHJcbiAgICAgIHN3aXRjaCAocmVzdWx0LmNhdGVnb3J5KSB7XHJcbiAgICAgICAgY2FzZSAnZmxhZyc6XHJcbiAgICAgICAgICBhd2FpdCB0aGlzLmhhbmRsZUZsYWcodmlldywgaWQsIHByb3NlQWJvdmUsICdub25lJywgY29tbWVudCk7XHJcbiAgICAgICAgICBicmVhaztcclxuXHJcbiAgICAgICAgY2FzZSAnZHJhZnQnOlxyXG4gICAgICAgIGNhc2UgJ2xvb2t1cCc6XHJcbiAgICAgICAgY2FzZSAndmVyaWZ5JzpcclxuICAgICAgICBjYXNlICdub3RlJzpcclxuICAgICAgICBjYXNlICd0aHJlYWQnOlxyXG4gICAgICAgICAgdGhpcy5yZXNvbHZlV2l0aENsYXNzaWZ5KFxyXG4gICAgICAgICAgICB2aWV3LCBpZCwgcHJvc2VBYm92ZSxcclxuICAgICAgICAgICAgcmVzdWx0LmNhdGVnb3J5LCBjb21tZW50LFxyXG4gICAgICAgICAgICByZXN1bHQuY29uZmlkZW5jZSwgcmVzdWx0LnJlYXNvbmluZyxcclxuICAgICAgICAgICk7XHJcbiAgICAgICAgICBicmVhaztcclxuXHJcbiAgICAgICAgZGVmYXVsdDpcclxuICAgICAgICAgIHRoaXMucmVzb2x2ZVdpdGhDbGFzc2lmeSh2aWV3LCBpZCwgcHJvc2VBYm92ZSwgJ2xvb2t1cCcsIGNvbW1lbnQsICdsb3cnLCBgVW5rbm93biBjYXRlZ29yeTogJHtyZXN1bHQuY2F0ZWdvcnl9YCk7XHJcbiAgICAgIH1cclxuICAgIH0gY2F0Y2ggKGVycikge1xyXG4gICAgICB0aGlzLnJlc29sdmVXaXRoVGV4dCh2aWV3LCBpZCwgYFtFcnJvcjogJHsoZXJyIGFzIEVycm9yKS5tZXNzYWdlfV1gKTtcclxuICAgIH1cclxuICB9XHJcblxyXG4gIC8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4gIC8vIEhlbHBlcnNcclxuICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuXHJcbiAgLyoqXHJcbiAgICogUmVzb2x2ZSBhIHBlbmRpbmcgY29tbWVudCBhcyBhIENsYXNzaWZ5QW5ub3RhdGlvbiBibG9jay5cclxuICAgKiBVc2VkIGZvciBhbGwgbm9uLWZsYWcgcGlwZWxpbmVzIHVudGlsIHRoZWlyIGV4ZWN1dGlvbiBpcyBpbXBsZW1lbnRlZCxcclxuICAgKiBhbmQgZm9yIGV4cGxpY2l0IGhpbnRzIChub3RlLCBkcmFmdCwgZXRjLikgd2hlcmUgdGhlIGNhdGVnb3J5IGlzIGtub3duXHJcbiAgICogd2l0aG91dCBhIENsYXVkZSBjYWxsLlxyXG4gICAqL1xyXG4gIHByaXZhdGUgcmVzb2x2ZVdpdGhDbGFzc2lmeShcclxuICAgIHZpZXc6ICAgICAgIEVkaXRvclZpZXcsXHJcbiAgICBpZDogICAgICAgICBzdHJpbmcsXHJcbiAgICBwcm9zZUFib3ZlOiBzdHJpbmcsXHJcbiAgICBjYXRlZ29yeTogICBzdHJpbmcsXHJcbiAgICBjb21tZW50OiAgICBzdHJpbmcsXHJcbiAgICBjb25maWRlbmNlOiBzdHJpbmcsXHJcbiAgICByZWFzb25pbmc6ICBzdHJpbmcsXHJcbiAgKTogdm9pZCB7XHJcbiAgICBjb25zdCBtYXJrID0gZ2V0UGVuZGluZ0NvbW1lbnQodmlldy5zdGF0ZSwgaWQpO1xyXG4gICAgaWYgKCFtYXJrKSByZXR1cm47XHJcblxyXG4gICAgY29uc3QgZmlsZVBhdGggICAgPSB0aGlzLmFwcC53b3Jrc3BhY2UuZ2V0QWN0aXZlRmlsZSgpPy5wYXRoID8/ICcnO1xyXG4gICAgY29uc3QgZG9jICAgICAgICAgPSB2aWV3LnN0YXRlLmRvYztcclxuICAgIGNvbnN0IGNvbW1lbnRMaW5lID0gZG9jLmxpbmVBdChtYXJrLmZyb20pO1xyXG4gICAgY29uc3Qgbm93ICAgICAgICAgPSBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCk7XHJcblxyXG4gICAgY29uc3QgYW5uOiBDbGFzc2lmeUFubm90YXRpb24gPSB7XHJcbiAgICAgIGlkOiAgICAgICAgICAgZ2VuZXJhdGVJZCgpLFxyXG4gICAgICB0eXBlOiAgICAgICAgICdjbGFzc2lmeScsXHJcbiAgICAgIGNyZWF0ZWQ6ICAgICAgbm93LFxyXG4gICAgICBtb2RpZmllZDogICAgIG5vdyxcclxuICAgICAgZmlsZTogICAgICAgICBmaWxlUGF0aCxcclxuICAgICAgbGluZTogICAgICAgICBjb21tZW50TGluZS5udW1iZXIsXHJcbiAgICAgIHN0YXR1czogICAgICAgJ29wZW4nLFxyXG4gICAgICBjb250ZXh0X2hhc2g6IGhhc2hDb250ZXh0KHByb3NlQWJvdmUpLFxyXG4gICAgICBjYXRlZ29yeSxcclxuICAgICAgY29tbWVudCxcclxuICAgICAgY29uZmlkZW5jZSxcclxuICAgICAgcmVhc29uaW5nLFxyXG4gICAgfTtcclxuXHJcbiAgICB2aWV3LmRpc3BhdGNoKHtcclxuICAgICAgY2hhbmdlczogeyBmcm9tOiBtYXJrLmZyb20sIHRvOiBtYXJrLnRvLCBpbnNlcnQ6IHNlcmlhbGl6ZUFubm90YXRpb24oYW5uKSB9LFxyXG4gICAgICBlZmZlY3RzOiByZW1vdmVQcm9jZXNzaW5nRWZmZWN0Lm9mKHsgaWQgfSksXHJcbiAgICB9KTtcclxuICB9XHJcblxyXG4gIC8qKiBFcnJvci9mYWxsYmFjazogcmVzb2x2ZSB3aXRoIHJhdyB0ZXh0IChub3QgYW4gYW5ub3RhdGlvbikuICovXHJcbiAgcHJpdmF0ZSByZXNvbHZlV2l0aFRleHQodmlldzogRWRpdG9yVmlldywgaWQ6IHN0cmluZywgdGV4dDogc3RyaW5nKTogdm9pZCB7XHJcbiAgICBjb25zdCBtYXJrID0gZ2V0UGVuZGluZ0NvbW1lbnQodmlldy5zdGF0ZSwgaWQpO1xyXG4gICAgaWYgKCFtYXJrKSByZXR1cm47XHJcblxyXG4gICAgdmlldy5kaXNwYXRjaCh7XHJcbiAgICAgIGNoYW5nZXM6IHsgZnJvbTogbWFyay5mcm9tLCB0bzogbWFyay50bywgaW5zZXJ0OiB0ZXh0IH0sXHJcbiAgICAgIGVmZmVjdHM6IHJlbW92ZVByb2Nlc3NpbmdFZmZlY3Qub2YoeyBpZCB9KSxcclxuICAgIH0pO1xyXG4gIH1cclxufVxyXG4iLCAiLyoqXHJcbiAqIEFubm90YXRpb25IaWRlUGx1Z2luLnRzIFx1MjAxNCBTdGF0ZUZpZWxkIHRoYXQgcmVwbGFjZXMgc3RvcnktZW5naW5lIGFubm90YXRpb25cclxuICogSFRNTCBjb21tZW50cyB3aXRoIGEgc3R5bGVkIGJsb2NrIHdpZGdldCBzaG93aW5nIHRoZSBmbGFnJ3MgaWNvbiBhbmQgdGV4dC5cclxuICpcclxuICogSU1QT1JUQU5UOiBNdXN0IGJlIGEgU3RhdGVGaWVsZCwgbm90IGEgVmlld1BsdWdpbi5cclxuICogQ002IHByb2hpYml0cyBEZWNvcmF0aW9uLnJlcGxhY2UoKSBhY3Jvc3MgXFxuIGJvdW5kYXJpZXMgd2hlbiBwcm92aWRlZCB2aWFcclxuICogYSBWaWV3UGx1Z2luLiBTdGF0ZUZpZWxkLXByb3ZpZGVkIGRlY29yYXRpb25zIGFyZSBhbGxvd2VkIHRvIHNwYW4gbGluZXMuXHJcbiAqXHJcbiAqIE1vZGUgYmVoYXZpb3VyOlxyXG4gKiAgIExpdmUgUHJldmlldyBcdTIwMTQgYW5ub3RhdGlvbiByZXBsYWNlZCBieSBhIGNvbG9yZWQgYmxvY2sgd2lkZ2V0IChpY29uICsgdGV4dCkuXHJcbiAqICAgU291cmNlIE1vZGUgIFx1MjAxNCBibG9jayBkZWNvcmF0aW9ucyBzdXBwcmVzc2VkOyByYXcgSFRNTCBjb21tZW50IGlzIHZpc2libGUuXHJcbiAqICAgICAgICAgICAgICAgICAgVGhpcyBpcyBhdXRvbWF0aWMgdmlhIGVkaXRvckxpdmVQcmV2aWV3RmllbGQ7IG5vIGNvbW1hbmQgbmVlZGVkLlxyXG4gKlxyXG4gKiBUaGUgXCJUb2dnbGUgYW5ub3RhdGlvbiB2aXNpYmlsaXR5XCIgY29tbWFuZCBvdmVycmlkZXMgdGhlIExpdmUgUHJldmlldyBkZWZhdWx0IFx1MjAxNFxyXG4gKiB1c2VmdWwgZm9yIGluc3BlY3Rpbmcgb3IgbWFudWFsbHkgZWRpdGluZyBhIHNwZWNpZmljIGFubm90YXRpb24uXHJcbiAqXHJcbiAqIFJlYWRpbmcgVmlldzogaGFuZGxlZCBuYXRpdmVseSBieSBPYnNpZGlhbiAoSFRNTCBjb21tZW50cyBhcmUgaGlkZGVuKS5cclxuICpcclxuICogQmxvY2sgd2lkZ2V0IHN0cmF0ZWd5OlxyXG4gKiAgIERlY29yYXRpb24ucmVwbGFjZSh7IHdpZGdldDogQW5ub3RhdGlvbkJsb2NrV2lkZ2V0LCBibG9jazogdHJ1ZSB9KVxyXG4gKiAgIGNvdmVycyBbbGluZS5mcm9tLCBsaW5lLnRvXSAoZXhjbHVkZXMgdHJhaWxpbmcgXFxuKS5cclxuICogICBDTTYgcmVuZGVycyB0aGUgd2lkZ2V0IGluIHRoZSBhbm5vdGF0aW9uIGxpbmUncyBzbG90IHdpdGggYSBrbm93biBoZWlnaHRcclxuICogICAoZXN0aW1hdGVkSGVpZ2h0KS4gVGhlIGd1dHRlciBtYXJrZXIgKGlmIHVzZWQpIHNpdHMgb24gdGhlIHByb3NlIGxpbmUgYWJvdmUsXHJcbiAqICAgc28gdGhlcmUgaXMgbm8gQ002IGd1dHRlciBib3VuZGFyeSBtaXNhdHRyaWJ1dGlvbi5cclxuICpcclxuICogQ29sb3JzIGFuZCBpY29ucyBhcmUgcmVzb2x2ZWQgZnJvbSBzZXR0aW5ncyBhdCByZW5kZXIgdGltZSBcdTIwMTQgbm90IHN0b3JlZCBpbiB0aGVcclxuICogYW5ub3RhdGlvbiBcdTIwMTQgc28gdGhhdCBzZXR0aW5ncyBjaGFuZ2VzIGFwcGx5IHJldHJvYWN0aXZlbHkgdG8gYWxsIGV4aXN0aW5nIGZsYWdzLlxyXG4gKi9cclxuXHJcbmltcG9ydCB7IFN0YXRlRmllbGQsIFN0YXRlRWZmZWN0LCBSYW5nZVNldCwgRWRpdG9yU3RhdGUgfSBmcm9tICdAY29kZW1pcnJvci9zdGF0ZSc7XHJcbmltcG9ydCB0eXBlIHsgRXh0ZW5zaW9uLCBUZXh0IH0gZnJvbSAnQGNvZGVtaXJyb3Ivc3RhdGUnO1xyXG5pbXBvcnQgdHlwZSB7IFJhbmdlIH0gZnJvbSAnQGNvZGVtaXJyb3Ivc3RhdGUnO1xyXG5pbXBvcnQgeyBEZWNvcmF0aW9uLCBFZGl0b3JWaWV3LCBXaWRnZXRUeXBlIH0gZnJvbSAnQGNvZGVtaXJyb3Ivdmlldyc7XHJcbmltcG9ydCB0eXBlIHsgRGVjb3JhdGlvblNldCB9IGZyb20gJ0Bjb2RlbWlycm9yL3ZpZXcnO1xyXG5pbXBvcnQgeyBzZXRJY29uLCBlZGl0b3JMaXZlUHJldmlld0ZpZWxkIH0gZnJvbSAnb2JzaWRpYW4nO1xyXG5pbXBvcnQgeyBzY2FuQW5ub3RhdGlvbnMsIHR5cGUgRmxhZ0Fubm90YXRpb24sIHR5cGUgQ2xhc3NpZnlBbm5vdGF0aW9uIH0gZnJvbSAnLi9Bbm5vdGF0aW9uU3RvcmUnO1xyXG5pbXBvcnQgdHlwZSB7IEZsYWdDYXRlZ29yeUNvbmZpZyB9IGZyb20gJy4vQ2xhc3NpZmljYXRpb25Sb3V0ZXInO1xyXG5cclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcbi8vIFB1YmxpYyBBUElcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG4vKiogRGlzcGF0Y2ggdGhpcyBlZmZlY3Qgb24gdGhlIGFjdGl2ZSBFZGl0b3JWaWV3IHRvIHRvZ2dsZSBhbm5vdGF0aW9uIHZpc2liaWxpdHkuICovXHJcbmV4cG9ydCBjb25zdCB0b2dnbGVBbm5vdGF0aW9uVmlzaWJpbGl0eSA9IFN0YXRlRWZmZWN0LmRlZmluZTx2b2lkPigpO1xyXG5cclxuLyoqIERpc3BhdGNoIHRoaXMgZWZmZWN0IG9uIGFsbCBlZGl0b3JzIGFmdGVyIHNldHRpbmdzIGNoYW5nZSB0byBmb3JjZSBhIHdpZGdldCByZWJ1aWxkLiAqL1xyXG5leHBvcnQgY29uc3Qgc2V0dGluZ3NDaGFuZ2VkRWZmZWN0ID0gU3RhdGVFZmZlY3QuZGVmaW5lPHZvaWQ+KCk7XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gQmxvY2sgd2lkZ2V0IFx1MjAxNCByZW5kZXJzIGEgY29sb3JlZCBhbm5vdGF0aW9uIGJsb2NrIHdpdGggaWNvbiBhbmQgZmxhZyB0ZXh0XHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuaW50ZXJmYWNlIEJsb2NrV2lkZ2V0RGF0YSB7XHJcbiAgY2F0ZWdvcnk6IHN0cmluZztcclxuICB0ZXh0OiAgICAgc3RyaW5nO1xyXG4gIGNvbG9yOiAgICBzdHJpbmc7XHJcbiAgZmdDb2xvcjogIHN0cmluZztcclxuICBpY29uPzogICAgc3RyaW5nO1xyXG4gIHRvb2x0aXA/OiBzdHJpbmc7ICAvLyBzaG93biBhcyB0aXRsZSBhdHRyaWJ1dGUgb24gaG92ZXJcclxufVxyXG5cclxuY2xhc3MgQW5ub3RhdGlvbkJsb2NrV2lkZ2V0IGV4dGVuZHMgV2lkZ2V0VHlwZSB7XHJcbiAgY29uc3RydWN0b3IocHJpdmF0ZSByZWFkb25seSBkYXRhOiBCbG9ja1dpZGdldERhdGEpIHtcclxuICAgIHN1cGVyKCk7XHJcbiAgfVxyXG5cclxuICB0b0RPTSgpOiBIVE1MRWxlbWVudCB7XHJcbiAgICBjb25zdCBlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xyXG4gICAgZWwuY2xhc3NOYW1lID0gYHNlLWFubm90YXRpb24tYmxvY2sgc2UtYW5ub3RhdGlvbi0ke3RoaXMuZGF0YS5jYXRlZ29yeX1gO1xyXG4gICAgZWwuc3R5bGUuc2V0UHJvcGVydHkoJy0tc2UtYW5uLWJnJywgdGhpcy5kYXRhLmNvbG9yKTtcclxuICAgIGVsLnN0eWxlLnNldFByb3BlcnR5KCctLXNlLWFubi1mZycsIHRoaXMuZGF0YS5mZ0NvbG9yKTtcclxuICAgIGlmICh0aGlzLmRhdGEudG9vbHRpcCkgZWwudGl0bGUgPSB0aGlzLmRhdGEudG9vbHRpcDtcclxuXHJcbiAgICBpZiAodGhpcy5kYXRhLmljb24pIHtcclxuICAgICAgY29uc3QgaWNvbkVsID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO1xyXG4gICAgICBpY29uRWwuY2xhc3NOYW1lID0gJ3NlLWFubm90YXRpb24taWNvbic7XHJcbiAgICAgIHNldEljb24oaWNvbkVsLCB0aGlzLmRhdGEuaWNvbik7XHJcbiAgICAgIGVsLmFwcGVuZENoaWxkKGljb25FbCk7XHJcbiAgICB9XHJcblxyXG4gICAgY29uc3QgdGV4dEVsID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3BhbicpO1xyXG4gICAgdGV4dEVsLmNsYXNzTmFtZSA9ICdzZS1hbm5vdGF0aW9uLWxhYmVsJztcclxuICAgIHRleHRFbC50ZXh0Q29udGVudCA9IHRoaXMuZGF0YS50ZXh0IHx8IHRoaXMuZGF0YS5jYXRlZ29yeTtcclxuICAgIGVsLmFwcGVuZENoaWxkKHRleHRFbCk7XHJcblxyXG4gICAgcmV0dXJuIGVsO1xyXG4gIH1cclxuXHJcbiAgZXEob3RoZXI6IFdpZGdldFR5cGUpOiBib29sZWFuIHtcclxuICAgIGlmICghKG90aGVyIGluc3RhbmNlb2YgQW5ub3RhdGlvbkJsb2NrV2lkZ2V0KSkgcmV0dXJuIGZhbHNlO1xyXG4gICAgcmV0dXJuIChcclxuICAgICAgb3RoZXIuZGF0YS5jYXRlZ29yeSA9PT0gdGhpcy5kYXRhLmNhdGVnb3J5ICYmXHJcbiAgICAgIG90aGVyLmRhdGEudGV4dCAgICAgPT09IHRoaXMuZGF0YS50ZXh0ICAgICAmJlxyXG4gICAgICBvdGhlci5kYXRhLmNvbG9yICAgID09PSB0aGlzLmRhdGEuY29sb3IgICAgICYmXHJcbiAgICAgIG90aGVyLmRhdGEuZmdDb2xvciAgPT09IHRoaXMuZGF0YS5mZ0NvbG9yICAgJiZcclxuICAgICAgb3RoZXIuZGF0YS5pY29uICAgICA9PT0gdGhpcy5kYXRhLmljb24gICAgICAmJlxyXG4gICAgICBvdGhlci5kYXRhLnRvb2x0aXAgID09PSB0aGlzLmRhdGEudG9vbHRpcFxyXG4gICAgKTtcclxuICB9XHJcblxyXG4gIGdldCBlc3RpbWF0ZWRIZWlnaHQoKTogbnVtYmVyIHtcclxuICAgIHJldHVybiAyODtcclxuICB9XHJcbn1cclxuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4vLyBEZWNvcmF0aW9uIGJ1aWxkZXJcclxuLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG4vKiogQnVpbHQtaW4gZGVmYXVsdHMgZm9yIHBpcGVsaW5lIGFubm90YXRpb24gdHlwZXMgXHUyMDE0IHVzZWQgd2hlbiB0aGUgY2F0ZWdvcnlcclxuICogIGlzbid0IHByZXNlbnQgaW4gdGhlIHVzZXIncyBmbGFnIHNldHRpbmdzLiAqL1xyXG5jb25zdCBQSVBFTElORV9ERUZBVUxUUzogUmVjb3JkPHN0cmluZywgeyBjb2xvcjogc3RyaW5nOyBmZ0NvbG9yOiBzdHJpbmc7IGljb246IHN0cmluZyB9PiA9IHtcclxuICBkcmFmdDogIHsgY29sb3I6ICcjN2MzYWVkJywgZmdDb2xvcjogJyNmZmZmZmYnLCBpY29uOiAncGVuY2lsJyAgICAgICAgIH0sXHJcbiAgbG9va3VwOiB7IGNvbG9yOiAnIzI1NjNlYicsIGZnQ29sb3I6ICcjZmZmZmZmJywgaWNvbjogJ3NlYXJjaCcgICAgICAgICB9LFxyXG4gIHZlcmlmeTogeyBjb2xvcjogJyNkOTc3MDYnLCBmZ0NvbG9yOiAnI2ZmZmZmZicsIGljb246ICdzaGllbGQtY2hlY2snICAgfSxcclxuICBub3RlOiAgIHsgY29sb3I6ICcjMDU5NjY5JywgZmdDb2xvcjogJyNmZmZmZmYnLCBpY29uOiAnbWVzc2FnZS1zcXVhcmUnIH0sXHJcbiAgdGhyZWFkOiB7IGNvbG9yOiAnIzA4OTFiMicsIGZnQ29sb3I6ICcjZmZmZmZmJywgaWNvbjogJ2dpdC1icmFuY2gnICAgICB9LFxyXG59O1xyXG5cclxuZnVuY3Rpb24gcmVzb2x2ZUNhdGVnb3J5KFxyXG4gIGNhdGVnb3J5OiBzdHJpbmcsXHJcbiAgZ2V0Q2F0ZWdvcmllczogKCkgPT4gRmxhZ0NhdGVnb3J5Q29uZmlnW10sXHJcbik6IHsgY29sb3I6IHN0cmluZzsgZmdDb2xvcjogc3RyaW5nOyBpY29uPzogc3RyaW5nIH0ge1xyXG4gIGNvbnN0IGtleSAgID0gY2F0ZWdvcnkudG9Mb3dlckNhc2UoKTtcclxuICBjb25zdCBtYXRjaCA9IGdldENhdGVnb3JpZXMoKS5maW5kKGMgPT4gYy5rZXkgPT09IGtleSk7XHJcbiAgaWYgKG1hdGNoKSByZXR1cm4geyBjb2xvcjogbWF0Y2guY29sb3IsIGZnQ29sb3I6IG1hdGNoLmZnQ29sb3IsIGljb246IG1hdGNoLmljb24gfTtcclxuICBjb25zdCBwaXBlbGluZSA9IFBJUEVMSU5FX0RFRkFVTFRTW2tleV07XHJcbiAgaWYgKHBpcGVsaW5lKSByZXR1cm4gcGlwZWxpbmU7XHJcbiAgcmV0dXJuIHsgY29sb3I6ICcjNmI3MjgwJywgZmdDb2xvcjogJyNmZmZmZmYnLCBpY29uOiB1bmRlZmluZWQgfTtcclxufVxyXG5cclxuZnVuY3Rpb24gYnVpbGREZWNvcmF0aW9ucyhcclxuICBkb2M6ICAgICAgICAgICBUZXh0LFxyXG4gIGdldENhdGVnb3JpZXM6ICgpID0+IEZsYWdDYXRlZ29yeUNvbmZpZ1tdLFxyXG4pOiBEZWNvcmF0aW9uU2V0IHtcclxuICBjb25zdCBmb3VuZCAgPSBzY2FuQW5ub3RhdGlvbnMoZG9jKTtcclxuICBjb25zdCByYW5nZXM6IFJhbmdlPERlY29yYXRpb24+W10gPSBbXTtcclxuXHJcbiAgZm9yIChjb25zdCB7IGFubm90YXRpb24sIHBvcyB9IG9mIGZvdW5kKSB7XHJcbiAgICBjb25zdCBsaW5lID0gZG9jLmxpbmVBdChwb3MpO1xyXG4gICAgbGV0IHdpZGdldDogQW5ub3RhdGlvbkJsb2NrV2lkZ2V0O1xyXG5cclxuICAgIGlmIChhbm5vdGF0aW9uLnR5cGUgPT09ICdmbGFnJykge1xyXG4gICAgICBjb25zdCBmbGFnID0gYW5ub3RhdGlvbiBhcyBGbGFnQW5ub3RhdGlvbjtcclxuICAgICAgY29uc3QgeyBjb2xvciwgZmdDb2xvciwgaWNvbiB9ID0gcmVzb2x2ZUNhdGVnb3J5KGZsYWcuY2F0ZWdvcnksIGdldENhdGVnb3JpZXMpO1xyXG4gICAgICB3aWRnZXQgPSBuZXcgQW5ub3RhdGlvbkJsb2NrV2lkZ2V0KHsgY2F0ZWdvcnk6IGZsYWcuY2F0ZWdvcnksIHRleHQ6IGZsYWcudGV4dCwgY29sb3IsIGZnQ29sb3IsIGljb24gfSk7XHJcblxyXG4gICAgfSBlbHNlIGlmIChhbm5vdGF0aW9uLnR5cGUgPT09ICdjbGFzc2lmeScpIHtcclxuICAgICAgY29uc3QgY2wgPSBhbm5vdGF0aW9uIGFzIENsYXNzaWZ5QW5ub3RhdGlvbjtcclxuICAgICAgY29uc3QgeyBjb2xvciwgZmdDb2xvciwgaWNvbiB9ID0gcmVzb2x2ZUNhdGVnb3J5KGNsLmNhdGVnb3J5LCBnZXRDYXRlZ29yaWVzKTtcclxuICAgICAgd2lkZ2V0ID0gbmV3IEFubm90YXRpb25CbG9ja1dpZGdldCh7XHJcbiAgICAgICAgY2F0ZWdvcnk6IGNsLmNhdGVnb3J5LFxyXG4gICAgICAgIHRleHQ6ICAgICBjbC5jb21tZW50LFxyXG4gICAgICAgIGNvbG9yLFxyXG4gICAgICAgIGZnQ29sb3IsXHJcbiAgICAgICAgaWNvbixcclxuICAgICAgICB0b29sdGlwOiAgYCR7Y2wuY29uZmlkZW5jZX0gY29uZmlkZW5jZSBcdTIwMTQgJHtjbC5yZWFzb25pbmd9YCxcclxuICAgICAgfSk7XHJcblxyXG4gICAgfSBlbHNlIHtcclxuICAgICAgY29udGludWU7XHJcbiAgICB9XHJcblxyXG4gICAgLy8gQ292ZXIgW2xpbmUuZnJvbSwgbGluZS50b10gXHUyMDE0IGFubm90YXRpb24gY29udGVudCwgTk9UIHRoZSB0cmFpbGluZyBcXG4uXHJcbiAgICAvLyBibG9jazp0cnVlIGluc3RydWN0cyBDTTYgdG8gdHJlYXQgdGhpcyBhcyBhIGxpbmUtbGV2ZWwgc2xvdCByZXBsYWNlbWVudC5cclxuICAgIHJhbmdlcy5wdXNoKFxyXG4gICAgICBEZWNvcmF0aW9uLnJlcGxhY2UoeyB3aWRnZXQsIGJsb2NrOiB0cnVlIH0pXHJcbiAgICAgICAgLnJhbmdlKGxpbmUuZnJvbSwgbGluZS50bylcclxuICAgICk7XHJcbiAgfVxyXG5cclxuICByZXR1cm4gUmFuZ2VTZXQub2YocmFuZ2VzLCAvKiBzb3J0ICovIHRydWUpO1xyXG59XHJcblxyXG4vLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1cclxuLy8gRmFjdG9yeSBcdTIwMTQgY3JlYXRlcyBhIFN0YXRlRmllbGQgYW5kIGVkaXQgZ3VhcmQgY2xvc2VkIG92ZXIgZ2V0Q2F0ZWdvcmllcy5cclxuLy8gVXNlIGNyZWF0ZUFubm90YXRpb25IaWRlUGx1Z2luKCkgaW5zdGVhZCBvZiBpbXBvcnRpbmcgYW5ub3RhdGlvbkhpZGVQbHVnaW5cclxuLy8gZGlyZWN0bHkgc28gdGhhdCBzZXR0aW5ncyBjaGFuZ2VzIGFyZSByZWZsZWN0ZWQgYXQgcmVuZGVyIHRpbWUuXHJcbi8vIC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIGNyZWF0ZUFubm90YXRpb25IaWRlUGx1Z2luKFxyXG4gIGdldENhdGVnb3JpZXM6ICgpID0+IEZsYWdDYXRlZ29yeUNvbmZpZ1tdLFxyXG4pOiBFeHRlbnNpb24ge1xyXG5cclxuICBpbnRlcmZhY2UgSGlkZVN0YXRlIHtcclxuICAgIC8qKiBUcnVlIHdoZW4gdGhlIHVzZXIgaGFzIG1hbnVhbGx5IHRvZ2dsZWQgYW5ub3RhdGlvbnMgdmlzaWJsZS4gKi9cclxuICAgIG1hbnVhbFZpc2libGU6IGJvb2xlYW47XHJcbiAgICAvKiogQWN0aXZlIGRlY29yYXRpb25zIChEZWNvcmF0aW9uLm5vbmUgd2hlbiBhbm5vdGF0aW9ucyBzaG91bGQgc2hvdyByYXcpLiAqL1xyXG4gICAgZGVjb3JhdGlvbnM6ICAgRGVjb3JhdGlvblNldDtcclxuICB9XHJcblxyXG4gIGZ1bmN0aW9uIHNob3VsZEFwcGx5KHN0YXRlOiB0eXBlb2YgRWRpdG9yU3RhdGUucHJvdG90eXBlKTogYm9vbGVhbiB7XHJcbiAgICAvLyBBcHBseSBibG9jayBkZWNvcmF0aW9ucyBvbmx5IGluIExpdmUgUHJldmlldyBhbmQgb25seSB3aGVuIG5vdCBtYW51YWxseSByZXZlYWxlZC5cclxuICAgIGNvbnN0IGlzTGl2ZVByZXZpZXcgPSBzdGF0ZS5maWVsZChlZGl0b3JMaXZlUHJldmlld0ZpZWxkLCBmYWxzZSkgPz8gdHJ1ZTtcclxuICAgIHJldHVybiBpc0xpdmVQcmV2aWV3O1xyXG4gIH1cclxuXHJcbiAgY29uc3QgaGlkZUZpZWxkID0gU3RhdGVGaWVsZC5kZWZpbmU8SGlkZVN0YXRlPih7XHJcbiAgICBjcmVhdGUoc3RhdGUpIHtcclxuICAgICAgY29uc3QgbWFudWFsVmlzaWJsZSA9IGZhbHNlO1xyXG4gICAgICByZXR1cm4ge1xyXG4gICAgICAgIG1hbnVhbFZpc2libGUsXHJcbiAgICAgICAgZGVjb3JhdGlvbnM6IChzaG91bGRBcHBseShzdGF0ZSkgJiYgIW1hbnVhbFZpc2libGUpXHJcbiAgICAgICAgICA/IGJ1aWxkRGVjb3JhdGlvbnMoc3RhdGUuZG9jLCBnZXRDYXRlZ29yaWVzKVxyXG4gICAgICAgICAgOiBEZWNvcmF0aW9uLm5vbmUsXHJcbiAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIHVwZGF0ZSh2YWx1ZSwgdHIpIHtcclxuICAgICAgbGV0IHsgbWFudWFsVmlzaWJsZSB9ID0gdmFsdWU7XHJcblxyXG4gICAgICBsZXQgc2V0dGluZ3NDaGFuZ2VkID0gZmFsc2U7XHJcbiAgICAgIGZvciAoY29uc3QgZWZmZWN0IG9mIHRyLmVmZmVjdHMpIHtcclxuICAgICAgICBpZiAoZWZmZWN0LmlzKHRvZ2dsZUFubm90YXRpb25WaXNpYmlsaXR5KSkgbWFudWFsVmlzaWJsZSA9ICFtYW51YWxWaXNpYmxlO1xyXG4gICAgICAgIGlmIChlZmZlY3QuaXMoc2V0dGluZ3NDaGFuZ2VkRWZmZWN0KSkgICAgICBzZXR0aW5nc0NoYW5nZWQgPSB0cnVlO1xyXG4gICAgICB9XHJcblxyXG4gICAgICBjb25zdCBtb2RlQ2hhbmdlZCA9XHJcbiAgICAgICAgdHIuc3RhcnRTdGF0ZS5maWVsZChlZGl0b3JMaXZlUHJldmlld0ZpZWxkLCBmYWxzZSkgIT09XHJcbiAgICAgICAgdHIuc3RhdGUuZmllbGQoZWRpdG9yTGl2ZVByZXZpZXdGaWVsZCwgZmFsc2UpO1xyXG5cclxuICAgICAgaWYgKHRyLmRvY0NoYW5nZWQgfHwgbW9kZUNoYW5nZWQgfHwgc2V0dGluZ3NDaGFuZ2VkIHx8IG1hbnVhbFZpc2libGUgIT09IHZhbHVlLm1hbnVhbFZpc2libGUpIHtcclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgbWFudWFsVmlzaWJsZSxcclxuICAgICAgICAgIGRlY29yYXRpb25zOiAoc2hvdWxkQXBwbHkodHIuc3RhdGUpICYmICFtYW51YWxWaXNpYmxlKVxyXG4gICAgICAgICAgICA/IGJ1aWxkRGVjb3JhdGlvbnModHIuc3RhdGUuZG9jLCBnZXRDYXRlZ29yaWVzKVxyXG4gICAgICAgICAgICA6IERlY29yYXRpb24ubm9uZSxcclxuICAgICAgICB9O1xyXG4gICAgICB9XHJcblxyXG4gICAgICAvLyBObyBzdHJ1Y3R1cmFsIGNoYW5nZSBcdTIwMTQgbWFwIHBvc2l0aW9ucyBmb3J3YXJkLlxyXG4gICAgICByZXR1cm4ge1xyXG4gICAgICAgIG1hbnVhbFZpc2libGUsXHJcbiAgICAgICAgZGVjb3JhdGlvbnM6IHZhbHVlLmRlY29yYXRpb25zLm1hcCh0ci5jaGFuZ2VzKSxcclxuICAgICAgfTtcclxuICAgIH0sXHJcblxyXG4gICAgcHJvdmlkZTogKGZpZWxkKSA9PiBFZGl0b3JWaWV3LmRlY29yYXRpb25zLmZyb20oZmllbGQsIChzKSA9PiBzLmRlY29yYXRpb25zKSxcclxuICB9KTtcclxuXHJcbiAgLy8gLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLVxyXG4gIC8vIEVkaXQgZ3VhcmQgXHUyMDE0IHJlamVjdHMgY2hhbmdlcyB0aGF0IG92ZXJsYXAgYSBoaWRkZW4gYW5ub3RhdGlvbiByYW5nZS5cclxuICAvLyBPbmx5IGFjdGl2ZSBpbiBMaXZlIFByZXZpZXcgd2l0aCBtYW51YWwgdG9nZ2xlIG9mZiAoc2FtZSBjb25kaXRpb24gYXNcclxuICAvLyBibG9jayBkZWNvcmF0aW9ucyBiZWluZyBhcHBsaWVkKS5cclxuICAvLyAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXHJcblxyXG4gIGNvbnN0IGVkaXRHdWFyZDogRXh0ZW5zaW9uID0gRWRpdG9yU3RhdGUudHJhbnNhY3Rpb25GaWx0ZXIub2YodHIgPT4ge1xyXG4gICAgaWYgKCF0ci5kb2NDaGFuZ2VkKSByZXR1cm4gdHI7XHJcblxyXG4gICAgY29uc3QgaGlkZVN0YXRlID0gdHIuc3RhcnRTdGF0ZS5maWVsZChoaWRlRmllbGQsIGZhbHNlKTtcclxuICAgIGlmICghaGlkZVN0YXRlKSByZXR1cm4gdHI7XHJcblxyXG4gICAgLy8gSWYgYW5ub3RhdGlvbnMgYXJlIHZpc2libGUgKHNvdXJjZSBtb2RlIG9yIG1hbnVhbCB0b2dnbGUpLCBhbGxvdyBhbGwgZWRpdHMuXHJcbiAgICBpZiAoIXNob3VsZEFwcGx5KHRyLnN0YXJ0U3RhdGUpIHx8IGhpZGVTdGF0ZS5tYW51YWxWaXNpYmxlKSByZXR1cm4gdHI7XHJcblxyXG4gICAgdHlwZSBTcGVjID0geyBmcm9tOiBudW1iZXI7IHRvOiBudW1iZXI7IGluc2VydDogc3RyaW5nIH07XHJcbiAgICBjb25zdCBuZXdTcGVjczogU3BlY1tdID0gW107XHJcbiAgICBsZXQgbW9kaWZpZWQgPSBmYWxzZTtcclxuXHJcbiAgICBjb25zdCBkb2MgPSB0ci5zdGFydFN0YXRlLmRvYztcclxuXHJcbiAgICB0ci5jaGFuZ2VzLml0ZXJDaGFuZ2VzKChmcm9tQSwgdG9BLCBfZnJvbUIsIF90b0IsIGluc2VydGVkKSA9PiB7XHJcbiAgICAgIC8vIEZ1bGwtZG9jdW1lbnQgcmVwbGFjZW1lbnRzIChUcmltIFdoaXRlc3BhY2UsIEN0cmwrUCkgcGFzcyB0aHJvdWdoIHVudG91Y2hlZC5cclxuICAgICAgaWYgKGZyb21BID09PSAwICYmIHRvQSA9PT0gZG9jLmxlbmd0aCkge1xyXG4gICAgICAgIG5ld1NwZWNzLnB1c2goeyBmcm9tOiBmcm9tQSwgdG86IHRvQSwgaW5zZXJ0OiBpbnNlcnRlZC50b1N0cmluZygpIH0pO1xyXG4gICAgICAgIHJldHVybjtcclxuICAgICAgfVxyXG5cclxuICAgICAgY29uc3QgcmF3OiBBcnJheTxbbnVtYmVyLCBudW1iZXJdPiA9IFtdO1xyXG4gICAgICBoaWRlU3RhdGUuZGVjb3JhdGlvbnMuYmV0d2Vlbihmcm9tQSwgdG9BLCAockZyb20sIHJUbykgPT4ge1xyXG4gICAgICAgIC8vIFN0cmljdCBub24tb3ZlcmxhcC5cclxuICAgICAgICBpZiAoclRvIDwgZnJvbUEgfHwgckZyb20gPiB0b0EpIHJldHVybjtcclxuICAgICAgICAvLyBaZXJvLWxlbmd0aCBpbnNlcnRpb25zIHRvdWNoaW5nIGEgYm91bmRhcnkgYXJlIG5vdCB0cnVlIG92ZXJsYXBzLlxyXG4gICAgICAgIGlmIChmcm9tQSA9PT0gdG9BICYmIChyVG8gPT09IGZyb21BIHx8IHJGcm9tID09PSB0b0EpKSByZXR1cm47XHJcbiAgICAgICAgY29uc3Qgc3RhcnRMaW5lID0gZG9jLmxpbmVBdChyRnJvbSk7XHJcbiAgICAgICAgY29uc3QgZW5kTGluZSAgID0gZG9jLmxpbmVBdChyVG8gPiByRnJvbSA/IHJUbyAtIDEgOiByRnJvbSk7XHJcbiAgICAgICAgY29uc3QgYkZyb20gPSBzdGFydExpbmUuZnJvbSA+IDAgPyBzdGFydExpbmUuZnJvbSAtIDEgOiBzdGFydExpbmUuZnJvbTtcclxuICAgICAgICBjb25zdCBiVG8gICA9IE1hdGgubWluKGVuZExpbmUudG8gKyAxLCBkb2MubGVuZ3RoKTtcclxuICAgICAgICByYXcucHVzaChbTWF0aC5tYXgoYkZyb20sIGZyb21BKSwgTWF0aC5taW4oYlRvLCB0b0EpXSk7XHJcbiAgICAgIH0pO1xyXG5cclxuICAgICAgLy8gTWVyZ2Ugb3ZlcmxhcHBpbmcgcmFuZ2VzLlxyXG4gICAgICBjb25zdCBibG9ja2VkOiBBcnJheTxbbnVtYmVyLCBudW1iZXJdPiA9IFtdO1xyXG4gICAgICBmb3IgKGNvbnN0IHJhbmdlIG9mIHJhdykge1xyXG4gICAgICAgIGlmIChibG9ja2VkLmxlbmd0aCA+IDAgJiYgcmFuZ2VbMF0gPD0gYmxvY2tlZFtibG9ja2VkLmxlbmd0aCAtIDFdWzFdKSB7XHJcbiAgICAgICAgICBibG9ja2VkW2Jsb2NrZWQubGVuZ3RoIC0gMV1bMV0gPSBNYXRoLm1heChibG9ja2VkW2Jsb2NrZWQubGVuZ3RoIC0gMV1bMV0sIHJhbmdlWzFdKTtcclxuICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgYmxvY2tlZC5wdXNoKHJhbmdlKTtcclxuICAgICAgICB9XHJcbiAgICAgIH1cclxuXHJcbiAgICAgIGlmIChibG9ja2VkLmxlbmd0aCA9PT0gMCkge1xyXG4gICAgICAgIG5ld1NwZWNzLnB1c2goeyBmcm9tOiBmcm9tQSwgdG86IHRvQSwgaW5zZXJ0OiBpbnNlcnRlZC50b1N0cmluZygpIH0pO1xyXG4gICAgICAgIHJldHVybjtcclxuICAgICAgfVxyXG5cclxuICAgICAgbW9kaWZpZWQgPSB0cnVlO1xyXG4gICAgICBjb25zdCBpbnNlcnQgPSBpbnNlcnRlZC50b1N0cmluZygpO1xyXG4gICAgICBsZXQgY3Vyc29yID0gZnJvbUE7XHJcbiAgICAgIGxldCBpbnNlcnRQbGFjZWQgPSBmYWxzZTtcclxuXHJcbiAgICAgIGZvciAoY29uc3QgW2JGcm9tLCBiVG9dIG9mIGJsb2NrZWQpIHtcclxuICAgICAgICBpZiAoY3Vyc29yIDwgYkZyb20pIHtcclxuICAgICAgICAgIG5ld1NwZWNzLnB1c2goeyBmcm9tOiBjdXJzb3IsIHRvOiBiRnJvbSwgaW5zZXJ0OiBpbnNlcnRQbGFjZWQgPyAnJyA6IGluc2VydCB9KTtcclxuICAgICAgICAgIGluc2VydFBsYWNlZCA9IHRydWU7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGN1cnNvciA9IGJUbztcclxuICAgICAgfVxyXG4gICAgICBpZiAoY3Vyc29yIDwgdG9BKSB7XHJcbiAgICAgICAgbmV3U3BlY3MucHVzaCh7IGZyb206IGN1cnNvciwgdG86IHRvQSwgaW5zZXJ0OiBpbnNlcnRQbGFjZWQgPyAnJyA6IGluc2VydCB9KTtcclxuICAgICAgfVxyXG4gICAgfSk7XHJcblxyXG4gICAgaWYgKCFtb2RpZmllZCkgcmV0dXJuIHRyO1xyXG5cclxuICAgIHJldHVybiB0ci5zdGFydFN0YXRlLnVwZGF0ZSh7XHJcbiAgICAgIGNoYW5nZXM6ICAgICAgICBuZXdTcGVjcyxcclxuICAgICAgZWZmZWN0czogICAgICAgIHRyLmVmZmVjdHMsXHJcbiAgICAgIHNjcm9sbEludG9WaWV3OiB0ci5zY3JvbGxJbnRvVmlldyxcclxuICAgICAgZmlsdGVyOiAgICAgICAgIGZhbHNlLFxyXG4gICAgfSk7XHJcbiAgfSk7XHJcblxyXG4gIHJldHVybiBbaGlkZUZpZWxkLCBlZGl0R3VhcmRdO1xyXG59XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBO0FBUUEsSUFBQUEsbUJBQStHOzs7QUNTL0csMkJBQXNEO0FBa0UvQyxJQUFNLG1CQUFOLE1BQXVCO0FBQUEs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QUFDakIsMEJBQWM7QUFDZCxrQkFBTSxLQUFLLE9BQU8sYUFBYTtBQUFBLFVBQ2pDO0FBQUEsUUFDRixDQUFDO0FBQ0gsZUFBTyxRQUFRLFNBQVMsb0JBQW9CO0FBQzVDLGVBQU8sUUFBUSxhQUFhLGFBQWEsR0FBRztBQUU1QyxjQUFNLFdBQVcsUUFBUSxVQUFVLFNBQVMsU0FBUyxFQUFFLE1BQU0sUUFBUSxDQUFDO0FBQ3RFLGlCQUFTLFNBQVEsU0FBSSxZQUFKLFlBQWU7QUFDaEMsaUJBQVMsUUFBUTtBQUNqQixpQkFBUyxTQUFTLHdCQUF3QjtBQUMxQyxpQkFBUyxpQkFBaUIsU0FBUyxZQUFZO0FBQzdDLHFCQUFXLENBQUMsRUFBRSxVQUFVLFNBQVM7QUFDakMsaUJBQU8sU0FBUyxTQUFTLEtBQUs7QUFDOUIsd0JBQWM7QUFDZCxnQkFBTSxLQUFLLE9BQU8sYUFBYTtBQUFBLFFBQ2pDLENBQUM7QUFBQSxNQUNILENBQUM7QUFHRCxjQUFRLFFBQVEsQ0FBQyxTQUFTO0FBM2VoQztBQTRlUSxhQUNHLGVBQWUsV0FBVyxFQUMxQixVQUFTLFNBQUksU0FBSixZQUFZLEVBQUUsRUFDdkIsU0FBUyxPQUFPLFVBQVU7QUFDekIscUJBQVcsQ0FBQyxFQUFFLE9BQU8sTUFBTSxLQUFLLEtBQUs7QUFDckMsZ0JBQU0sS0FBSyxPQUFPLGFBQWE7QUFBQSxRQUNqQyxDQUFDO0FBQ0gsYUFBSyxRQUFRLFNBQVMsa0JBQWtCO0FBQ3hDLGFBQUssUUFBUSxhQUFhLFFBQVEsY0FBYztBQUFBLE1BQ2xELENBQUM7QUFHRCxjQUFRO0FBQUEsUUFBZSxDQUFDLFFBQ3RCLElBQ0csUUFBUSxPQUFPLEVBQ2YsV0FBVyxpQkFBaUIsRUFDNUIsUUFBUSxZQUFZO0FBQ25CLHFCQUFXLE9BQU8sR0FBRyxDQUFDO0FBQ3RCLGdCQUFNLEtBQUssT0FBTyxhQUFhO0FBQy9CLGVBQUssUUFBUTtBQUFBLFFBQ2YsQ0FBQztBQUFBLE1BQ0w7QUFHQSxZQUFNLFVBQVUsUUFBUSxVQUFVLFNBQVMsT0FBTyxFQUFFLEtBQUssc0JBQXNCLENBQUM7QUFDaEYsWUFBTSxnQkFBZ0IsTUFBTTtBQXJnQmxDO0FBc2dCUSxnQkFBUSxNQUFNLFlBQVksbUJBQW1CLFdBQVcsQ0FBQyxFQUFFLEtBQUs7QUFDaEUsZ0JBQVEsTUFBTSxZQUFZLHdCQUF1QixnQkFBVyxDQUFDLEVBQUUsWUFBZCxZQUF5QixTQUFTO0FBQUEsTUFDckY7QUFDQSxvQkFBYztBQUVkLGNBQVEsUUFBUSxFQUFFO0FBQ2xCLGNBQVEsUUFBUSxFQUFFO0FBQUEsSUFDcEI7QUFBQSxFQUNGO0FBQ0Y7IiwKICAibmFtZXMiOiBbImltcG9ydF9vYnNpZGlhbiIsICJfYSIsICJfYiIsICJpbXBvcnRfdmlldyIsICJpbXBvcnRfc3RhdGUiLCAiaW1wb3J0X3ZpZXciLCAiaW1wb3J0X29ic2lkaWFuIiwgIl9hIiwgIl9iIl0KfQo=
