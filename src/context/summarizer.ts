/**
 * ISummarizer — interface for context compression strategies.
 *
 * Each strategy receives the middle messages (the messages being dropped)
 * and returns a summary message to inject into the compressed context.
 */
import { ChatMessage } from '../client.js';

export interface SummaryInput {
  /** Messages in the middle (dropped from context) */
  middle: ChatMessage[];
  /** All messages (for scanning further if needed) */
  allMessages: ChatMessage[];
  /** List of available tool names */
  toolNames?: string[];
  /** Logger */
  log?: { info: (s: string) => void; warn: (s: string) => void };
}

export interface ISummarizer {
  readonly name: string;
  summarize(input: SummaryInput): ChatMessage | null;
}