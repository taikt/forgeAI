/**
 * Claude-style summarizer — free-form summary block written by the LLM itself.
 *
 * Strategy: inject a [SESSION STATE] block with instructions for the LLM to
 * update the summary after each response. Simple, little code, easy to experiment with.
 *
 * When the context is compressed, just remind the LLM to update the session state again.
 */
import { ChatMessage } from '../../client.js';
import { ISummarizer, SummaryInput } from '../summarizer.js';

export class ClaudeSummarizer implements ISummarizer {
  readonly name = 'claude';

  summarize(input: SummaryInput): ChatMessage | null {
    const { middle, toolNames, log } = input;

    if (middle.length === 0) return null;

    // Collect basic info from middle messages
    const toolCallNames = new Set<string>();
    let lastUserQuery = '';
    let lastAssistantText = '';

    for (let i = middle.length - 1; i >= 0; i--) {
      const msg = middle[i];
      if (!lastUserQuery && msg.role === 'user' && msg.content) {
        lastUserQuery = msg.content.slice(0, 200);
      }
      if (!lastAssistantText && msg.role === 'assistant' && msg.content && msg.content.length > 10) {
        lastAssistantText = msg.content.slice(0, 200);
      }
      if (msg.role === 'assistant' && msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          toolCallNames.add(tc.function.name);
        }
      }
    }

    const toolReminder = toolNames && toolNames.length > 0
      ? `\n[TOOL REMINDER]\nYou have ${toolNames.length} tools available. Use them when needed.\n`
      : '';

    const summaryParts: string[] = [
      `[SESSION STATE]`,
      `Earlier conversation: ${middle.length} messages omitted.`,
    ];

    if (toolCallNames.size > 0) {
      summaryParts.push(`Tools used so far: ${Array.from(toolCallNames).join(', ')}`);
    }
    if (lastUserQuery) {
      summaryParts.push(`Last task: ${lastUserQuery}`);
    }
    if (lastAssistantText) {
      summaryParts.push(`Last progress: ${lastAssistantText}`);
    }

    // Core Claude-style instruction: the LLM updates the session state itself
    summaryParts.push(
      '',
      '---',
      'IMPORTANT: At the end of your next response, update the [SESSION STATE] block above.',
      'Summarize what was accomplished and what needs to be done next.',
      'This block replaces the omitted conversation — keep it accurate.',
      '[/SESSION STATE]',
    );

    return {
      role: 'user',
      content: `${toolReminder}${summaryParts.join('\n')}\nContinue the task immediately. Call the next tool — do NOT describe what you will do.`,
    };
  }
}