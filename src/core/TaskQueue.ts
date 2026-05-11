/**
 * TaskQueue.ts — Priority-based async job queue and response routing.
 *
 * All modules submit work through TaskQueue rather than calling
 * ClaudeCodeBridge directly. The queue manages concurrency up to a
 * configurable limit and schedules tasks by priority.
 *
 * Public API:
 *   submit(prompt, options?)  → TaskHandle (with promise, abort, id)
 *   abortAll()                → kills all pending and active tasks
 *   activeCount               → number of running tasks
 *   pendingCount              → number of queued tasks
 */

import type { ClaudeCodeBridge, ClaudeResponse, DispatchOptions } from './ClaudeCodeBridge';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Task priority — lower numeric value = higher priority. */
export enum Priority {
  Critical   = 0,
  High       = 1,
  Normal     = 2,
  Low        = 3,
  Background = 4,
}

/** Options for submitting a task, extending DispatchOptions with priority. */
export interface TaskOptions extends DispatchOptions {
  priority?: Priority;
}

/** Handle returned by submit() — lets callers await or abort their task. */
export interface TaskHandle {
  readonly id: string;
  readonly promise: Promise<ClaudeResponse>;
  abort(): void;
}

/** Error thrown when a task is aborted (preempted or explicitly cancelled). */
export class TaskAbortError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} was aborted`);
    this.name = 'TaskAbortError';
  }
}

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface QueuedTask {
  id:       string;
  prompt:   string;
  options:  DispatchOptions;
  priority: Priority;
  resolve:  (value: ClaudeResponse) => void;
  reject:   (reason: Error) => void;
  aborted:  boolean;
}

// ---------------------------------------------------------------------------
// TaskQueue
// ---------------------------------------------------------------------------

export class TaskQueue {
  private bridge: ClaudeCodeBridge;
  private getMaxConcurrent: () => number;
  private nextId = 0;

  /** Tasks waiting to be dispatched, kept sorted by priority (lowest value first). */
  private pending: QueuedTask[] = [];

  /** Tasks currently running in the bridge, keyed by task ID. */
  private active: Map<string, { task: QueuedTask; priority: Priority }> = new Map();

  constructor(bridge: ClaudeCodeBridge, getMaxConcurrent: () => number) {
    this.bridge = bridge;
    this.getMaxConcurrent = getMaxConcurrent;
  }

  /** Number of currently running tasks. */
  get activeCount(): number {
    return this.active.size;
  }

  /** Number of queued but not yet started tasks. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Submit a task to the queue. Returns a TaskHandle so the caller can
   * await the result or abort the task.
   */
  submit(prompt: string, options: TaskOptions = {}): TaskHandle {
    const id = `task-${++this.nextId}`;
    const priority = options.priority ?? Priority.Normal;

    // Strip priority from the options passed to bridge.dispatch
    const { priority: _, ...dispatchOptions } = options;

    let resolve!: (value: ClaudeResponse) => void;
    let reject!: (reason: Error) => void;

    const promise = new Promise<ClaudeResponse>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    const task: QueuedTask = {
      id,
      prompt,
      options: dispatchOptions,
      priority,
      resolve,
      reject,
      aborted: false,
    };

    // Insert into pending queue sorted by priority (stable: append among equals).
    const insertIdx = this.pending.findIndex(t => t.priority > priority);
    if (insertIdx === -1) {
      this.pending.push(task);
    } else {
      this.pending.splice(insertIdx, 0, task);
    }

    this.drain();

    return {
      id,
      promise,
      abort: () => this.abort(id),
    };
  }

  /** Abort a specific task by ID (pending or active). */
  abort(taskId: string): void {
    // Check pending queue first
    const pendingIdx = this.pending.findIndex(t => t.id === taskId);
    if (pendingIdx !== -1) {
      const task = this.pending.splice(pendingIdx, 1)[0];
      task.aborted = true;
      task.reject(new TaskAbortError(taskId));
      return;
    }

    // Check active tasks
    const entry = this.active.get(taskId);
    if (entry) {
      entry.task.aborted = true;
      this.bridge.abort(taskId);
      this.active.delete(taskId);
      entry.task.reject(new TaskAbortError(taskId));
      // Drain to fill the freed slot
      this.drain();
    }
  }

  /** Abort all pending and active tasks. Used during plugin unload. */
  abortAll(): void {
    // Abort all pending
    for (const task of this.pending) {
      task.aborted = true;
      task.reject(new TaskAbortError(task.id));
    }
    this.pending = [];

    // Abort all active
    for (const [taskId, entry] of this.active) {
      entry.task.aborted = true;
      entry.task.reject(new TaskAbortError(taskId));
    }
    this.active.clear();
    this.bridge.abort(); // Kill all bridge processes
  }

  // -------------------------------------------------------------------------
  // Scheduler
  // -------------------------------------------------------------------------

  /**
   * Attempt to start pending tasks up to the concurrency limit.
   * Also handles preemption: if a higher-priority task is waiting and all
   * slots are full, abort the lowest-priority active task.
   */
  private drain(): void {
    // Remove any aborted tasks that might still be in the pending queue
    this.pending = this.pending.filter(t => !t.aborted);

    const max = this.getMaxConcurrent();

    // Start tasks while slots are available
    while (this.active.size < max && this.pending.length > 0) {
      const task = this.pending.shift()!;
      this.startTask(task);
    }

    // Preemption: if the highest-priority pending task is more important
    // than the lowest-priority active task, preempt.
    if (this.pending.length > 0 && this.active.size >= max) {
      const highestPending = this.pending[0]; // sorted, so index 0 is highest priority
      const lowestActive = this.findLowestPriorityActive();

      if (lowestActive && highestPending.priority < lowestActive.priority) {
        // Preempt the lowest-priority active task
        console.log(
          `[TaskQueue] Preempting ${lowestActive.task.id} (priority ${lowestActive.priority}) ` +
          `for ${highestPending.id} (priority ${highestPending.priority})`
        );
        this.abort(lowestActive.task.id);
        // abort() calls drain() recursively, which will start the pending task
      }
    }
  }

  /** Start a single task by dispatching it to the bridge. */
  private startTask(task: QueuedTask): void {
    if (task.aborted) return;

    this.active.set(task.id, { task, priority: task.priority });

    this.bridge
      .dispatch(task.prompt, { ...task.options, taskId: task.id })
      .then((response) => {
        if (!task.aborted) {
          task.resolve(response);
        }
      })
      .catch((err: Error) => {
        if (!task.aborted) {
          task.reject(err);
        }
      })
      .finally(() => {
        this.active.delete(task.id);
        this.drain();
      });
  }

  /** Find the active task with the highest priority value (= lowest importance). */
  private findLowestPriorityActive(): { task: QueuedTask; priority: Priority } | null {
    let lowest: { task: QueuedTask; priority: Priority } | null = null;
    for (const entry of this.active.values()) {
      if (!lowest || entry.priority > lowest.priority) {
        lowest = entry;
      }
    }
    return lowest;
  }
}
