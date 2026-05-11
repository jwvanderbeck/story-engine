/**
 * ClaudeCodeBridge.ts — Sole owner of Claude Code subprocesses.
 *
 * All Claude I/O passes through this class. No other module spawns processes.
 * Supports multiple concurrent subprocesses, each tracked by a unique taskId.
 *
 * Uses --output-format stream-json --verbose so callers can observe thinking
 * and text content as it streams in.
 *
 * Public API:
 *   dispatch(prompt, options?)  → Promise<ClaudeResponse>
 *   abort(taskId?)              → kills a specific or all in-flight processes
 *   isRunning                   → boolean (true if any process is active)
 *   activeCount                 → number of active processes
 *   setClaudePath(path)         → update binary path after settings change
 */

import { spawn, ChildProcessWithoutNullStreams } from 'child_process';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Per-model token usage breakdown from the result message. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  costUSD: number;
  contextWindow: number;
  maxOutputTokens: number;
}

/** Aggregate token usage from the result message. */
export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}

/** Final result object — the last message in the stream. */
export interface ClaudeResponse {
  type: string;      // "result"
  subtype: string;   // "success" | "error_during_execution" | etc.
  result: string;    // The assistant's text response
  session_id: string;
  is_error: boolean;
  cost_usd?: number;
  total_cost_usd?: number;
  duration_ms?: number;
  num_turns?: number;
  usage?: TokenUsage;
  modelUsage?: Record<string, ModelUsage>;
}

/** Events emitted during streaming. */
export type StreamEvent =
  | { type: 'thinking'; content: string }
  | { type: 'text'; content: string }
  | { type: 'tool_use'; tool: string; input: string };

/** Tool name → enabled toggle. Tools are scoped to cwd via relative glob.
 *  Uses relative paths because absolute Windows paths don't match due to a
 *  backslash glob bug (github.com/anthropics/claude-code/issues/30736). */
export type EnabledTools = { Read: boolean; Write: boolean; Edit: boolean; Grep: boolean; Glob: boolean };

export interface DispatchOptions {
  /** Resume an existing session by ID. */
  sessionId?: string;
  /** Called for each streaming event (thinking, text, tool use). */
  onStream?: (event: StreamEvent) => void;
  /** Override the working directory for this dispatch (defaults to vault root). */
  cwd?: string;
  /** Unique identifier for this dispatch, used for targeted abort. Auto-generated if omitted. */
  taskId?: string;
}

// ---------------------------------------------------------------------------
// ClaudeCodeBridge
// ---------------------------------------------------------------------------

export class ClaudeCodeBridge {
  private claudePath: string;
  private vaultPath: string;
  private activeProcs: Map<string, ChildProcessWithoutNullStreams> = new Map();
  private enabledTools: EnabledTools;
  private nextAnonId = 0;

  constructor(claudePath: string, vaultPath: string, enabledTools?: EnabledTools) {
    this.claudePath = claudePath;
    this.vaultPath = vaultPath;
    this.enabledTools = enabledTools ?? { Read: true, Write: true, Edit: true, Grep: true, Glob: true };
  }

  /** Update the claude binary path (called when settings change). */
  setClaudePath(path: string): void {
    this.claudePath = path;
  }

  /** Update the enabled tools set (called when settings change). */
  setEnabledTools(tools: EnabledTools): void {
    this.enabledTools = { ...tools };
  }

  /** Whether any request is currently in flight. */
  get isRunning(): boolean {
    return this.activeProcs.size > 0;
  }

  /** Number of currently active subprocesses. */
  get activeCount(): number {
    return this.activeProcs.size;
  }

  /**
   * Dispatch a prompt to Claude Code and return the parsed response.
   *
   * Uses stream-json + verbose to get real-time thinking/text events.
   * Spawns claude with shell:false so Node handles argument quoting — prompt
   * text can safely contain any characters without escaping.
   */
  dispatch(prompt: string, options: DispatchOptions = {}): Promise<ClaudeResponse> {
    const taskId = options.taskId ?? `anon-${++this.nextAnonId}`;

    return new Promise((resolve, reject) => {
      const args: string[] = [
        '-p', prompt,
        '--output-format', 'stream-json',
        '--verbose',
        '--permission-mode', 'dontAsk',
        ...Object.entries(this.enabledTools)
          .filter(([, enabled]) => enabled)
          .map(([name]) => `${name}(./**)`)
          .flatMap(t => ['--allowedTools', t]),
      ];

      if (options.sessionId) {
        args.push('--resume', options.sessionId);
      }

      const proc = spawn(this.claudePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd: options.cwd ?? this.vaultPath,
      }) as unknown as ChildProcessWithoutNullStreams;

      this.activeProcs.set(taskId, proc);
      console.log(`[ClaudeCodeBridge] Spawned PID ${proc.pid} (task: ${taskId})`);
      console.log(`[ClaudeCodeBridge] args:`, args);
      console.log(`[ClaudeCodeBridge] cwd:`, options.cwd ?? this.vaultPath);

      let stderr = '';
      let result: ClaudeResponse | null = null;
      let lineBuffer = '';

      proc.stdout.on('data', (chunk: Buffer) => {
        lineBuffer += chunk.toString('utf8');

        // Process complete lines (NDJSON — one JSON object per line)
        const lines = lineBuffer.split('\n');
        // Keep the last (possibly incomplete) fragment in the buffer
        lineBuffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          try {
            const msg = JSON.parse(trimmed);
            this.handleStreamMessage(msg, options.onStream ?? null);

            if (msg.type === 'result') {
              result = msg as ClaudeResponse;
            }
          } catch {
            console.warn('[ClaudeCodeBridge] Unparseable stream line:', trimmed.slice(0, 200));
          }
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderr += text;
        console.warn(`[ClaudeCodeBridge] stderr (${taskId}):`, text);
      });

      proc.on('close', (code: number | null) => {
        this.activeProcs.delete(taskId);
        console.log(`[ClaudeCodeBridge] Process ${taskId} closed with code ${code}`);

        // Flush any remaining data in the line buffer
        if (lineBuffer.trim()) {
          try {
            const msg = JSON.parse(lineBuffer.trim());
            this.handleStreamMessage(msg, options.onStream ?? null);
            if (msg.type === 'result') {
              result = msg as ClaudeResponse;
            }
          } catch {
            // ignore
          }
        }

        if (result) {
          resolve(result);
          return;
        }

        if (code !== 0) {
          reject(new Error(
            stderr.trim() ||
            `claude exited with code ${code}. Is the claude binary installed?\n` +
            'Check Settings → Story Engine → Claude binary path.'
          ));
          return;
        }

        reject(new Error(
          'Claude stream ended without a result message.\n' +
          `stderr: ${stderr.slice(0, 300)}`
        ));
      });

      proc.on('error', (err: Error) => {
        this.activeProcs.delete(taskId);
        reject(new Error(
          `Could not start claude: ${err.message}\n` +
          'Check Settings → Story Engine → Claude binary path.'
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
  private handleStreamMessage(
    msg: Record<string, unknown>,
    onStream: ((event: StreamEvent) => void) | null,
  ): void {
    if (!onStream) return;

    if (msg.type === 'assistant') {
      const message = msg.message as Record<string, unknown> | undefined;
      const content = (message?.content ?? msg.content) as
        Array<Record<string, unknown>> | undefined;

      if (!Array.isArray(content)) return;

      for (const block of content) {
        if (block.type === 'thinking' && typeof block.thinking === 'string') {
          onStream({ type: 'thinking', content: block.thinking });
        } else if (block.type === 'text' && typeof block.text === 'string') {
          onStream({ type: 'text', content: block.text });
        } else if (block.type === 'tool_use') {
          onStream({
            type: 'tool_use',
            tool: String(block.name ?? 'unknown'),
            input: typeof block.input === 'string'
              ? block.input
              : JSON.stringify(block.input ?? {}),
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
  abort(taskId?: string): void {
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
}
