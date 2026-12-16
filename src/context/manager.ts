/**
 * ContextManager — orchestrator for context compression strategies.
 *
 * Manages strategy selection based on config, coordinates
 * compressContext with the strategy, and automatically persists task state.
 */
import * as vscode from 'vscode';
import { ChatMessage } from '../client.js';
import { CONFIG_SECTION } from '../consts.js';
import { ISummarizer } from './summarizer.js';
import { ClaudeSummarizer } from './strategies/claudeStrategy.js';
import { TodoSummarizer } from './strategies/todoStrategy.js';
import { TaskTracker } from './taskTracker.js';
import { TaskPersistence } from './persistence.js';

export type ContextStrategy = 'claude' | 'structured';

export interface ContextManagerConfig {
  strategy: ContextStrategy;
  compressThreshold: number;
  keepExchanges: number;
  persistTasks: boolean;
  saveTasksToFile: boolean;
}

const DEFAULT_CONFIG: ContextManagerConfig = {
  strategy: 'claude',
  compressThreshold: 45_000,
  keepExchanges: 3,
  persistTasks: true,
  saveTasksToFile: true,
};

export class ContextManager {
  readonly tracker: TaskTracker;
  private persistence: TaskPersistence;
  private summarizer: ISummarizer;
  private config: ContextManagerConfig;

  constructor(
    context: vscode.ExtensionContext,
    private log?: { info: (s: string) => void; warn: (s: string) => void },
  ) {
    this.config = this._loadConfig();
    this.tracker = new TaskTracker();
    this.persistence = new TaskPersistence(
      context.workspaceState,
      context.storageUri?.fsPath,
      {
        enabled: this.config.persistTasks,
        saveToFile: this.config.saveTasksToFile,
      },
    );

    // Restore tasks from persistent storage
    if (this.config.persistTasks) {
      const savedTasks = this.persistence.restore();
      if (savedTasks.length > 0) {
        this.tracker.fromJSON(savedTasks);
        this.log?.info(`[ContextManager] restored ${savedTasks.length} task(s) from persistent storage`);
      }
    }

    // Init summarizer based on config
    this.summarizer = this._createSummarizer(this.config.strategy);
  }

  /** Reconfigure — called when a setting changes */
  reconfigure(): void {
    const newConfig = this._loadConfig();
    const strategyChanged = newConfig.strategy !== this.config.strategy;
    this.config = newConfig;

    if (strategyChanged) {
      this.summarizer = this._createSummarizer(this.config.strategy);
      this.log?.info(`[ContextManager] switched to strategy: ${this.config.strategy}`);
    }

    // Persistence config is read from this.config at save time, no need to recreate
  }

  /** Detect and add a task from the user query */
  detectTask(query: string): void {
    const desc = this.tracker.detectTaskFromQuery(query);
    if (desc) {
      const exists = this.tracker.allTasks.some(
        t => t.status !== 'completed' &&
             t.description.toLowerCase().includes(desc.toLowerCase().slice(0, 40))
      );
      if (!exists) {
        this.tracker.addTask(desc);
        this.log?.info(`[ContextManager] new task detected: ${desc.slice(0, 80)}`);
        this._autoSave();
      }
    }
  }

  /** Mark current task as completed */
  completeCurrentTask(result?: string): void {
    const current = this.tracker.currentTask;
    if (current) {
      this.tracker.completeTask(current.id, result);
      this.log?.info(`[ContextManager] task completed: ${current.description.slice(0, 60)}`);
      this._autoSave();
    }
  }

  /** Get summary message using current strategy */
  getSummary(
    middle: ChatMessage[],
    allMessages: ChatMessage[],
    toolNames?: string[],
  ): ChatMessage | null {
    return this.summarizer.summarize({
      middle,
      allMessages,
      toolNames,
      log: this.log,
    });
  }

  /** Save task state (debounced) */
  saveTasks(): void {
    this.persistence.save(this.tracker);
  }

  /** Save task state immediately */
  saveTasksSync(): void {
    this.persistence.saveSync(this.tracker);
  }

  /** Clear all tasks */
  clearTasks(): void {
    this.tracker.clear();
    this.persistence.clear();
    this.log?.info('[ContextManager] all tasks cleared');
  }

  /** Build task context string to inject into the system prompt when there are saved tasks */
  buildTaskContextString(): string {
    if (this.config.persistTasks && this.tracker.activeTasks.length > 0) {
      return [
        '[PENDING TASKS FROM PREVIOUS SESSION]',
        this.tracker.render(),
        '[/PENDING TASKS FROM PREVIOUS SESSION]',
        'The tasks above were saved from your previous session. Continue working on them.',
      ].join('\n');
    }
    return '';
  }

  // ─── Private ───

  private _loadConfig(): ContextManagerConfig {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const strategy = cfg.get<string>('contextStrategy', 'structured') as ContextStrategy;
    return {
      ...DEFAULT_CONFIG,
      strategy: strategy === 'claude' ? 'claude' : 'structured',
      compressThreshold: cfg.get<number>('contextCompressThreshold', DEFAULT_CONFIG.compressThreshold),
      persistTasks: cfg.get<boolean>('contextPersistTasks', DEFAULT_CONFIG.persistTasks),
      saveTasksToFile: cfg.get<boolean>('contextSaveTasksToFile', DEFAULT_CONFIG.saveTasksToFile),
    };
  }

  private _createSummarizer(strategy: ContextStrategy): ISummarizer {
    switch (strategy) {
      case 'claude':
        return new ClaudeSummarizer();
      case 'structured':
        return new TodoSummarizer(this.tracker);
      default:
        return new TodoSummarizer(this.tracker);
    }
  }

  private _autoSave(): void {
    if (this.config.persistTasks) {
      this.persistence.save(this.tracker);
    }
  }
}