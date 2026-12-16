/**
 * TaskPersistence — saves/restores task state.
 *
 * Hybrid strategy:
 * - Primary: VS Code workspaceState (automatically persisted per workspace)
 * - Fallback: JSON file at .free-llm-picker/tasks.json (debug + interop)
 *
 * workspaceState is faster and automatically scoped to the workspace folder,
 * but a JSON file lets users inspect it and other tools read it.
 */
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Task, TaskTracker } from './taskTracker.js';

export interface PersistenceConfig {
  /** Auto-save task state when a task changes */
  enabled: boolean;
  /** Whether to also save a JSON file for debugging */
  saveToFile: boolean;
}

export class TaskPersistence {
  private saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private config: PersistenceConfig;

  constructor(
    private workspaceState: vscode.Memento,
    private storagePath: string | undefined,
    config?: Partial<PersistenceConfig>,
  ) {
    this.config = {
      enabled: config?.enabled ?? true,
      saveToFile: config?.saveToFile ?? true,
    };
  }

  /** Save task state (debounced) */
  save(tracker: TaskTracker): void {
    if (!this.config.enabled) return;

    // Debounce 2s to avoid writing continuously during the agent loop
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => {
      this._doSave(tracker);
    }, 2000);
  }

  /** Save immediately (when the extension deactivates) */
  saveSync(tracker: TaskTracker): void {
    if (!this.config.enabled) return;
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    this._doSave(tracker);
  }

  /** Restore task state */
  restore(): Task[] {
    if (!this.config.enabled) return [];

    // Primary: workspaceState
    const fromState = this.workspaceState.get<Task[]>('free-llm-picker.tasks');
    if (fromState && fromState.length > 0) return fromState;

    // Fallback: JSON file
    if (this.config.saveToFile) {
      try {
        const jsonPath = this._getJsonPath();
        if (jsonPath && fs.existsSync(jsonPath)) {
          const data = fs.readFileSync(jsonPath, 'utf-8');
          const tasks = JSON.parse(data) as Task[];
          if (tasks.length > 0) return tasks;
        }
      } catch { /* ignore read errors */ }
    }

    return [];
  }

  /** Delete task state (when the user chooses "New Session") */
  clear(): void {
    try {
      this.workspaceState.update('free-llm-picker.tasks', undefined);
    } catch { /* ignore */ }

    if (this.config.saveToFile) {
      try {
        const jsonPath = this._getJsonPath();
        if (jsonPath && fs.existsSync(jsonPath)) {
          fs.unlinkSync(jsonPath);
        }
      } catch { /* ignore */ }
    }
  }

  private _doSave(tracker: TaskTracker): void {
    const tasks = tracker.toJSON();

    // Primary: workspaceState
    try {
      void this.workspaceState.update('free-llm-picker.tasks', tasks);
    } catch { /* ignore */ }

    // Fallback: JSON file
    if (this.config.saveToFile) {
      try {
        const jsonPath = this._getJsonPath();
        if (jsonPath) {
          const dir = path.dirname(jsonPath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.writeFileSync(jsonPath, JSON.stringify(tasks, null, 2), 'utf-8');
        }
      } catch { /* ignore file write errors */ }
    }
  }

  private _getJsonPath(): string | null {
    if (!this.storagePath) return null;
    return path.join(this.storagePath, '.free-llm-picker', 'tasks.json');
  }
}