/**
 * Background task tracking for the sidebar "Activity" list.
 * Any long operation (Steam scan, instance copy, mod install, modpack
 * install) creates a task, reports progress, and finishes or fails.
 * Progress events are throttled so the UI is not flooded.
 */
import type { TaskProgress } from '@shared/types';
import type { EventBus } from './events';
import { newId } from './fsx';

export interface TaskHandle {
  readonly id: string;
  update(progress: number | null, detail?: string): void;
  done(detail?: string): void;
  fail(error: string): void;
}

export class TaskReporter {
  private tasks = new Map<string, TaskProgress>();
  private lastEmit = new Map<string, number>();

  constructor(private readonly events: EventBus) {}

  start(label: string, detail = ''): TaskHandle {
    const id = newId();
    const task: TaskProgress = { taskId: id, label, progress: 0, detail, done: false, error: null };
    this.tasks.set(id, task);
    this.emit(task, true);
    return {
      id,
      update: (progress, d) => {
        task.progress = progress === null ? null : Math.max(0, Math.min(1, progress));
        if (d !== undefined) task.detail = d;
        this.emit(task, false);
      },
      done: (d) => {
        task.progress = 1;
        task.done = true;
        if (d !== undefined) task.detail = d;
        this.emit(task, true);
        this.retire(id);
      },
      fail: (error) => {
        task.done = true;
        task.error = error;
        this.emit(task, true);
        this.retire(id);
      }
    };
  }

  list(): TaskProgress[] {
    return [...this.tasks.values()].map((t) => ({ ...t }));
  }

  private emit(task: TaskProgress, force: boolean): void {
    const now = Date.now();
    if (!force && now - (this.lastEmit.get(task.taskId) ?? 0) < 150) return;
    this.lastEmit.set(task.taskId, now);
    this.events.emit('task.progress', { ...task });
  }

  /** Finished tasks stay visible for a short moment, then disappear. */
  private retire(id: string): void {
    setTimeout(() => {
      this.tasks.delete(id);
      this.lastEmit.delete(id);
    }, 8000).unref?.();
  }
}
/* Made by Crumbs + 21kid */
