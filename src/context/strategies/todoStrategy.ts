/**
 * Todo-based summarizer — structured task list deterministic from TaskTracker.
 *
 * Unlike Claude-style (the LLM writes the summary itself), this strategy uses
 * TaskTracker to track task state deterministically:
 * - Tasks are detected from the user query
 * - Task status is updated from tool calls + results
 * - When compressing, inject the task list + progress so the model knows exactly
 *   which task is in progress and what to do next
 */
import { ChatMessage } from '../../client.js';
import { ISummarizer, SummaryInput } from '../summarizer.js';
import { TaskTracker } from '../taskTracker.js';

export class TodoSummarizer implements ISummarizer {
  readonly name = 'structured';

  constructor(private tracker: TaskTracker) {}

  summarize(input: SummaryInput): ChatMessage | null {
    const { middle, allMessages, toolNames, log } = input;

    if (middle.length === 0) return null;

    // Update task tracker from middle messages
    this.tracker.updateFromConversation(middle);

    // Detect new tasks from user queries in middle
    for (const msg of middle) {
      if (msg.role === 'user' && msg.content) {
        const detected = this.tracker.detectTaskFromQuery(msg.content);
        if (detected) {
          // Check if this task already exists (avoid duplicates)
          const exists = this.tracker.allTasks.some(
            t => t.description.includes(detected.slice(0, 40))
          );
          if (!exists) {
            this.tracker.addTask(detected);
            log?.info(`[TodoSummarizer] auto-detected task: ${detected.slice(0, 80)}`);
          }
        }
      }
    }

    // Detect completion from tool results in middle
    this._detectCompletionFromToolResults(middle);

    // Build structured summary
    const taskList = this.tracker.render();
    if (!taskList) return null;

    const toolReminder = toolNames && toolNames.length > 0
      ? `[TOOL REMINDER]\nYou have ${toolNames.length} tools available. Use them when needed.\n`
      : '';

    // Collect file operation history for richer summary
    const fileOps = this._collectFileOps(middle);
    const fileOpsBlock = fileOps.length > 0
      ? `\n=== RECENT FILE OPERATIONS ===\n${fileOps.slice(-8).map(f => `  ${f}`).join('\n')}`
      : '';

    // Collect recent progress summary
    const progressLines = this._buildProgressSummary(middle);
    const progressBlock = progressLines.length > 0
      ? `\n=== PROGRESS ===\n${progressLines.join('\n')}`
      : '';

    const content = [
      toolReminder,
      '[CONTEXT SUMMARY]',
      taskList,
      fileOpsBlock,
      progressBlock,
      '',
      '[/CONTEXT SUMMARY]',
      'Continue the task immediately. Read current file state if needed, then call the next tool.',
      'Do NOT describe what you will do — just call the tool.',
    ].filter(Boolean).join('\n');

    return {
      role: 'user',
      content,
    };
  }

  /** Detect task completion from tool result patterns */
  private _detectCompletionFromToolResults(messages: ChatMessage[]): void {
    const current = this.tracker.currentTask;
    if (!current) return;

    let errorCount = 0;
    let successCount = 0;
    for (const msg of messages) {
      if (msg.role === 'tool' && msg.content) {
        if (msg.content.includes('error') || msg.content.includes('Error') || msg.content.includes('failed')) {
          errorCount++;
        } else if (msg.content.length > 20) {
          successCount++;
        }
      }
    }

    if (successCount >= 5 && errorCount === 0) {
      // heuristic: many successful tool calls
    }
  }

  private _collectFileOps(messages: ChatMessage[]): string[] {
    const ops: string[] = [];
    for (const msg of messages) {
      if (msg.role === 'assistant' && msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          try {
            const args = JSON.parse(tc.function.arguments);
            if (args.filePath) {
              ops.push(`${tc.function.name}: ${args.filePath}`);
            }
          } catch { /* skip */ }
        }
      }
    }
    return ops;
  }

  private _buildProgressSummary(messages: ChatMessage[]): string[] {
    const lines: string[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role === 'assistant' && msg.content && msg.content.length > 10) {
        lines.push(msg.content.slice(0, 150));
        if (lines.length >= 2) break;
      }
    }
    return lines.reverse();
  }
}