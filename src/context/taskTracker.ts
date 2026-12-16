/**
 * TaskTracker — manages the task list with a structured schema.
 *
 * Used for Solution 2 (todo-based context management):
 * - Tasks are detected from the user query (intent detection)
 * - Task status is updated deterministically from tool calls
 * - Rendered into a structured markdown block to inject into context
 */
import { ChatMessage } from '../client.js';

export interface Task {
  id: string;
  description: string;
  status: 'pending' | 'in-progress' | 'completed' | 'failed';
  result?: string;
  filesAffected?: string[];
  createdAt: number;
  updatedAt: number;
}

export class TaskTracker {
  private tasks: Task[] = [];
  private currentTaskId: string | null = null;

  get allTasks(): ReadonlyArray<Task> {
    return this.tasks;
  }

  get activeTasks(): Task[] {
    return this.tasks.filter(t => t.status === 'pending' || t.status === 'in-progress');
  }

  get completedTasks(): Task[] {
    return this.tasks.filter(t => t.status === 'completed');
  }

  get currentTask(): Task | null {
    if (!this.currentTaskId) return null;
    return this.tasks.find(t => t.id === this.currentTaskId) ?? null;
  }

  /** Add a new task, auto-detect if it's the first pending one */
  addTask(description: string, filesAffected?: string[]): Task {
    const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const task: Task = {
      id,
      description,
      status: this.tasks.length === 0 ? 'in-progress' : 'pending',
      filesAffected,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.tasks.push(task);
    if (task.status === 'in-progress') {
      this.currentTaskId = task.id;
    }
    return task;
  }

  /** Mark task as in-progress */
  startTask(taskId: string): void {
    const task = this.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.status = 'in-progress';
    task.updatedAt = Date.now();
    this.currentTaskId = taskId;
  }

  /** Mark task as completed with optional result */
  completeTask(taskId: string, result?: string): void {
    const task = this.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.status = 'completed';
    task.result = result;
    task.updatedAt = Date.now();
    if (this.currentTaskId === taskId) {
      this.currentTaskId = null;
    }
    // Auto-start next pending task
    const nextPending = this.tasks.find(t => t.status === 'pending');
    if (nextPending) {
      this.startTask(nextPending.id);
    }
  }

  /** Mark task as failed */
  failTask(taskId: string, error?: string): void {
    const task = this.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.status = 'failed';
    task.result = error;
    task.updatedAt = Date.now();
  }

  /** Add affected file to current task */
  addFileToCurrentTask(filePath: string): void {
    const task = this.currentTask;
    if (!task) return;
    if (!task.filesAffected) task.filesAffected = [];
    if (!task.filesAffected.includes(filePath)) {
      task.filesAffected.push(filePath);
    }
  }

  /** Parse tool calls from conversation to auto-update task state */
  updateFromConversation(messages: ChatMessage[]): void {
    for (const msg of messages) {
      // Detect completed tasks from tool calls that produce results
      if (msg.role === 'assistant' && msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          try {
            const args = JSON.parse(tc.function.arguments);
            if (args.filePath) {
              this.addFileToCurrentTask(args.filePath);
            }
          } catch { /* skip unparseable JSON */ }
        }
      }
    }
  }

  /** Detect task intent from a user message */
  detectTaskFromQuery(query: string): string | null {
    const taskPatterns = [
      /(?:implement|create|build|develop|write|add)\s+(.+)/i,
      /(?:fix|repair|resolve|correct)\s+(.+)/i,
      /(?:refactor|restructure|redesign|optimize)\s+(.+)/i,
      /(?:test|write test|unit test)\s+(.+)/i,
      /(?:document|add doc|write doc)\s+(.+)/i,
    ];

    for (const pattern of taskPatterns) {
      const match = query.match(pattern);
      if (match) return match[0].trim();
    }
    return null;
  }

  /** Render task list as structured markdown */
  render(): string {
    if (this.tasks.length === 0) return '';

    const lines: string[] = ['=== TASK LIST ==='];

    for (const task of this.tasks) {
      const icon = task.status === 'completed' ? '✅' :
                   task.status === 'in-progress' ? '🔄' :
                   task.status === 'failed' ? '❌' : '⏳';
      const desc = task.description.length > 120
        ? task.description.slice(0, 120) + '...'
        : task.description;
      const files = task.filesAffected?.length
        ? ` (files: ${task.filesAffected.join(', ')})`
        : '';
      const result = task.result
        ? `\n    → ${task.result.slice(0, 100)}`
        : '';
      lines.push(`${icon} ${task.status === 'in-progress' ? '[IN PROGRESS] ' : ''}${desc}${files}${result}`);
    }

    // Add next action hint
    const current = this.currentTask;
    if (current) {
      lines.push('');
      lines.push('=== NEXT ACTION ===');
      lines.push(`Continue with: ${current.description}`);
    }

    return lines.join('\n');
  }

  /** Reset all tasks */
  clear(): void {
    this.tasks = [];
    this.currentTaskId = null;
  }

  /** Export for persistence */
  toJSON(): Task[] {
    return this.tasks.map(t => ({ ...t }));
  }

  /** Import from persisted data */
  fromJSON(data: Task[]): void {
    this.tasks = data.map(t => ({ ...t }));
    // Find current in-progress task
    const inProgress = this.tasks.find(t => t.status === 'in-progress');
    if (inProgress) {
      this.currentTaskId = inProgress.id;
    }
  }
}