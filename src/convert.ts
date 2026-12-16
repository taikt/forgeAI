import * as vscode from 'vscode';
import { ChatMessage } from './client.js';
import { ContextManager } from './context/manager.js';

// VS Code internal role for System messages (not exported in public types)
const SYSTEM_ROLE = 3 as unknown as vscode.LanguageModelChatMessageRole;

/**
 * Tool results accumulate across turns and are re-sent on every call —
 * cap them to avoid context bloat that slows things down or triggers conversation compacting.
 */
const MAX_TOOL_RESULT_CHARS = 4_000;

/**
 * Context compression thresholds.
 * When convertedMessages exceeds CHAR_THRESHOLD, HARD RESET the context:
 * drop the middle messages, keeping only the head (system instructions) + the last N exchanges.
 *
 * Resetting the context helps the model focus on the instructions.
 */
const CONTEXT_COMPRESS_CHAR_THRESHOLD = 45_000;

/**
 * Context compression — HARD RESET strategy.
 *
 * When the context exceeds CHAR_THRESHOLD, instead of summarizing the middle (the old way),
 * completely DROP the middle and keep only:
 *   - head[0]: system instructions (contains the TOOL USE POLICY)
 *   - tail: the last 3 exchanges (keeping assistant + tool + user intact)
 *   - a summary note at the head: briefly describing what has been done
 *
 * Reason: with Qwen 3.5 35B, a long context (>50K chars) causes attention dilution
 * and the model fails to call tools. Resetting the context helps the model focus on the instructions.
 */
export function compressContext(
  messages: ChatMessage[],
  log?: { info: (s: string) => void },
  toolNames?: string[],
  contextManager?: ContextManager,
): ChatMessage[] {
  if (messages.length <= 3) return messages;

  const totalChars = messages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0);
  if (totalChars < CONTEXT_COMPRESS_CHAR_THRESHOLD) return messages;

  log?.info(`[COMPRESS] totalChars=${totalChars} > threshold=${CONTEXT_COMPRESS_CHAR_THRESHOLD}, msgs=${messages.length} — using HARD RESET`);

  // head: messages[0] (system context merged into the first user message)
  // Modify head to replace stale "User request:" with continuation directive
  const headContent = messages[0]?.content ?? '';
  const modifiedHead = headContent.replace(/User request:[\s\S]*$/, '[TASK IN PROGRESS] Continue the implementation task. Use tools. Do NOT analyze — call the next tool immediately.');
  const modifiedHeadMsg: ChatMessage = { ...messages[0], content: modifiedHead };
  const head = [modifiedHeadMsg];

  // Count 3 exchanges from the end backwards
  let exchangeCount = 0;
  let tailStartIdx = messages.length;
  const KEEP_EXCHANGES = 3;
  for (let i = messages.length - 1; i >= 1; i--) {
    if (messages[i].role === 'user') {
      exchangeCount++;
      if (exchangeCount >= KEEP_EXCHANGES) {
        tailStartIdx = i;
        break;
      }
    }
  }

  const tail = messages.slice(tailStartIdx);
  const middle = messages.slice(1, tailStartIdx);

  // If tail=0 (not enough exchanges for a HARD RESET), but the context still exceeds the threshold
  // → apply a SINGLE TURN RESET:
  //   - head[0] (system instructions) BUT rewrite "User request:" → "CONTINUING task"
  //     so the model does NOT think this is a new task to analyze.
  //   - currentTurn: all messages from the first user message to the end (capped)
  if (tail.length === 0) {
    log?.info(`[COMPRESS] tail=0 (only ${exchangeCount} exchange(s) found) — checking single-turn reset`);

    // Find the first user message
    let firstUserIdx = messages.length - 1;
    for (let i = 1; i < messages.length; i++) {
      if (messages[i].role === 'user') { firstUserIdx = i; break; }
    }

    // Cap tool results in the current turn
    const SINGLE_TURN_TOOL_CAP = 2_000;
    const SINGLE_TURN_MAX_EXCHANGES = 6;
    const rawCurrentTurn = messages.slice(firstUserIdx);
    let slicedCurrentTurn = rawCurrentTurn;
    let workDoneSummary = '';
    if (rawCurrentTurn.length > 1 + SINGLE_TURN_MAX_EXCHANGES * 2) {
      const userMsg = rawCurrentTurn[0];
      const recentMsgs = rawCurrentTurn.slice(-(SINGLE_TURN_MAX_EXCHANGES * 2));
      slicedCurrentTurn = [userMsg, ...recentMsgs];
      log?.info(`[COMPRESS] SINGLE TURN: sliced currentTurn from ${rawCurrentTurn.length} → ${slicedCurrentTurn.length} msgs (kept last ${SINGLE_TURN_MAX_EXCHANGES} exchanges)`);

      // Build "work already done" summary from the DROPPED middle of this turn.
      // This prevents the model from repeating searches/reads it already completed.
      const droppedMsgs = rawCurrentTurn.slice(1, rawCurrentTurn.length - SINGLE_TURN_MAX_EXCHANGES * 2);
      const executedTools = new Set<string>();
      const searchSummaries: string[] = [];
      for (const m of droppedMsgs) {
        if (m.role === 'assistant' && m.tool_calls) {
          for (const tc of m.tool_calls) {
            executedTools.add(tc.function.name);
            try {
              const args = JSON.parse(tc.function.arguments) as Record<string, unknown>;
              const key = (args['query'] || args['filePath'] || args['path'] || '') as string;
              if (['grep_search', 'file_search', 'read_file', 'list_dir', 'semantic_search'].includes(tc.function.name) && key) {
                searchSummaries.push(`${tc.function.name}(${key.slice(0, 80)})`);
              }
            } catch { /* skip unparseable JSON */ }
          }
        }
      }
      if (executedTools.size > 0) {
        const parts = [`[WORK ALREADY DONE IN THIS TURN — DO NOT REPEAT]`];
        parts.push(`Tools called: ${Array.from(executedTools).join(', ')}`);
        if (searchSummaries.length > 0) {
          parts.push(`Completed searches/reads:\n${searchSummaries.slice(-20).map(s => `  - ${s}`).join('\n')}`);
        }
        parts.push(`Continue from where you left off. Do NOT redo the above searches.`);
        parts.push(`[/WORK ALREADY DONE]`);
        workDoneSummary = parts.join('\n');
        log?.info(`[COMPRESS] SINGLE TURN: injecting work-done summary (tools=${executedTools.size} searches=${searchSummaries.length})`);
      }
    }
    const currentTurnMsgs: ChatMessage[] = slicedCurrentTurn.map((m, idx) => {
      if (m.role === 'tool' && m.content && m.content.length > SINGLE_TURN_TOOL_CAP) {
        return { ...m, content: m.content.slice(0, SINGLE_TURN_TOOL_CAP) + `\n...(truncated)` };
      }
      // Do NOT cap the first user message (idx=0) — it's the original user query and may contain
      // merged file attachment content that must remain intact.
      if (m.role === 'user' && idx > 0 && m.content && m.content.length > 2000) {
        return { ...m, content: m.content.slice(0, 2000) };
      }
      // Keep assistant text content (capped 2000)
      if (m.role === 'assistant' && !m.tool_calls && m.content && m.content.length > 2000) {
        return { ...m, content: m.content.slice(0, 2000) + `\n...(truncated, total ${m.content.length} chars)` };
      }
      if (m.role === 'assistant' && m.tool_calls && m.content && m.content.length > 500) {
        return { ...m, content: m.content.slice(0, 500) + `\n...(truncated)` };
      }
      return m;
    });

    const resetResult = [modifiedHeadMsg, ...currentTurnMsgs];
    // Prepend work-done summary into the first user message of the sliced turn
    // so the model sees what was already completed without repeating it.
    if (workDoneSummary && resetResult.length > 1) {
      const firstUserIdx2 = resetResult.findIndex((m, i) => i > 0 && m.role === 'user');
      if (firstUserIdx2 >= 0) {
        const m = resetResult[firstUserIdx2];
        resetResult[firstUserIdx2] = { ...m, content: workDoneSummary + '\n\n' + (m.content ?? '') };
      }
    }
    const resetChars = resetResult.reduce((s, m) => s + (m.content?.length ?? 0), 0);
    log?.info(`[COMPRESS] SINGLE TURN RESET: ${messages.length} msgs (${totalChars} → ${resetChars} chars, currentTurn=${currentTurnMsgs.length})`);
    return resetResult;
  }

  log?.info(`[COMPRESS] head=1 tail=${tail.length} (exchanges=${exchangeCount}) dropped_middle=${middle.length}`);

  // Create a summary from the middle — use the ContextManager strategy if available
  let summaryMsg: ChatMessage | null = null;
  if (middle.length > 0) {
    if (contextManager) {
      // Use configured strategy (Claude-style or Structured task list)
      summaryMsg = contextManager.getSummary(middle, messages, toolNames);
    }

    if (!summaryMsg) {
      // Fallback: generic summary (original behavior)
      const toolCallNames = new Set<string>();
      let lastUserQuery = '';
      let lastAssistantText = '';
      for (let i = middle.length - 1; i >= 0; i--) {
        const msg = middle[i];
        if (!lastUserQuery && msg.role === 'user' && msg.content) {
          lastUserQuery = msg.content.slice(0, 150);
        }
        if (!lastAssistantText && msg.role === 'assistant' && msg.content && msg.content.length > 10) {
          lastAssistantText = msg.content.slice(0, 150);
        }
        if (msg.role === 'assistant' && msg.tool_calls) {
          for (const tc of msg.tool_calls) toolCallNames.add(tc.function.name);
        }
      }
      const summaryParts: string[] = [`Earlier conversation (${middle.length} messages omitted)`];
      if (toolCallNames.size > 0) {
        summaryParts.push(`Tools used: ${Array.from(toolCallNames).join(', ')}`);
      }
      if (lastUserQuery) {
        summaryParts.push(`Last task: ${lastUserQuery}`);
      }
      if (lastAssistantText) {
        summaryParts.push(`Progress: ${lastAssistantText}`);
      }
      const toolReminderForceful = toolNames && toolNames.length > 0
        ? `[TOOL REMINDER]\nYou have ${toolNames.length} tools available. Use them when needed.`
        : '';
      summaryMsg = {
        role: 'user',
        content: `${toolReminderForceful}\n\n[CONTEXT SUMMARY]\n${summaryParts.join('\n')}\n[/CONTEXT SUMMARY]\nContinue the task immediately. Call the next tool — do NOT describe what you will do.`,
      };
    }
  }

  // Keep assistant text in tail — model needs to see what was discussed
  // to understand context. Don't strip text-only assistants.
  let filteredTail = tail;

  // Cap tail size: each exchange has ~43 tool messages → tail=129 for 3 exchanges.
  // Hard cap: keep at most the latest 60 messages (enough for ~5 tool rounds × 3 exchanges).
  // Always keep the last user message (current query + file attachment) + tool rounds near it.
  const MAX_TAIL_MSGS = 60;
  if (filteredTail.length > MAX_TAIL_MSGS) {
    // Find the last user message in the tail (current turn)
    let lastUserIdx = -1;
    for (let i = filteredTail.length - 1; i >= 0; i--) {
      if (filteredTail[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    // current turn = last user message + everything after it (tool results awaiting handling)
    const currentTurn = filteredTail.slice(lastUserIdx);
    // Keep at most 60 messages, prioritizing the current turn
    const keepFromEarlier = Math.max(0, MAX_TAIL_MSGS - currentTurn.length);
    const earlierStart = Math.max(0, lastUserIdx - keepFromEarlier);
    filteredTail = [
      ...filteredTail.slice(earlierStart, lastUserIdx),
      ...currentTurn,
    ];
    log?.info(`[COMPRESS] tail capped: ${tail.length} → ${filteredTail.length} msgs (max ${MAX_TAIL_MSGS})`);
  }

  // Modify head[0] to replace stale "User request:" with continuation directive
  let result = [modifiedHeadMsg, ...filteredTail];
  if (summaryMsg) {
    result = [modifiedHeadMsg, summaryMsg, ...filteredTail];
  }

  // Preserve assistant text (capped 2000) instead of stripping — the model needs to see
  // what it already output to know the pattern and avoid repetition.
  // Cap tool results in the tail so the HARD RESET does not overflow into a FULL RESET.
  const HARD_RESET_ASSISTANT_TEXT_CAP = 2_000;
  const HARD_RESET_TOOL_RESULT_CAP = 2_000;
  result = result.map((m) => {
    if (m.role === 'assistant' && !m.tool_calls && m.content && m.content.length > HARD_RESET_ASSISTANT_TEXT_CAP) {
      return { ...m, content: m.content.slice(0, HARD_RESET_ASSISTANT_TEXT_CAP) + `\n...(truncated, total ${m.content.length} chars)` };
    }
    if (m.role === 'tool' && m.content && m.content.length > HARD_RESET_TOOL_RESULT_CAP) {
      return { ...m, content: m.content.slice(0, HARD_RESET_TOOL_RESULT_CAP) + `\n...(truncated)` };
    }
    return m;
  });

  let resultChars = result.reduce((s, m) => s + (m.content?.length ?? 0), 0);

  // FULL RESET: if the tail is too large (many accumulated tool calls) and the result still exceeds the threshold,
  // keep head + summary + current turn (from the current user message to the end).
  // Do not keep only lastUserMsg, because in an agentic loop the messages after the user message are
  // the tool calls/results of the current turn — the model needs them so it does not re-ask.
  if (resultChars >= CONTEXT_COMPRESS_CHAR_THRESHOLD) {
    log?.info(`[COMPRESS] result still ${resultChars} >= threshold after HARD RESET — switching to FULL RESET`);

    // Find the index of the current user message (last role='user') to get the current turn
    let currentUserIdx = messages.length - 1;
    for (let i = messages.length - 1; i >= 1; i--) {
      if (messages[i].role === 'user') { currentUserIdx = i; break; }
    }

    // Scan the whole conversation before the current turn to build the summary
    const allToolNames = new Set<string>();
    const recentUserQueries: string[] = [];
    let bestAssistantText = '';
    const fileOps: string[] = [];
    for (let i = currentUserIdx - 1; i >= 1; i--) {
      const msg = messages[i];
      if (msg.role === 'user' && msg.content && recentUserQueries.length < 4) {
        const q = msg.content.replace(/\[CONTEXT SUMMARY\][\s\S]*?\[\/CONTEXT SUMMARY\]\s*/g, '').trim();
        if (q.length > 5) recentUserQueries.unshift(q.slice(0, 200));
      }
      if (!bestAssistantText && msg.role === 'assistant' && msg.content && msg.content.length > 10) {
        bestAssistantText = msg.content.slice(0, 300);
      }
      if (msg.role === 'assistant' && msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          allToolNames.add(tc.function.name);
          // Extract file paths from tool call arguments
          try {
            const args = JSON.parse(tc.function.arguments);
            if (args.filePath) fileOps.push(`${tc.function.name}: ${args.filePath}`);
          } catch { /* skip unparseable JSON */ }
        }
      }
    }

    const fullResetParts: string[] = [`Earlier conversation (${currentUserIdx} messages omitted — full reset)`];
    if (allToolNames.size > 0) {
      fullResetParts.push(`Tools used: ${Array.from(allToolNames).join(', ')}`);
    }
    if (fileOps.length > 0) {
      fullResetParts.push(`Files modified:\n${fileOps.slice(-10).map(f => `  - ${f}`).join('\n')}`);
    }
    if (recentUserQueries.length > 0) {
      fullResetParts.push(`Recent tasks:\n${recentUserQueries.map(q => `  - ${q}`).join('\n')}`);
    }
    if (bestAssistantText) {
      fullResetParts.push(`Last response: ${bestAssistantText}`);
    }
    // Inject tool reminder — just mention tools are available, no strict rules
    // that confuse the model into generating XML tool calls as text.
    const toolReminderForceful = toolNames && toolNames.length > 0
      ? `[TOOL REMINDER]\nYou have ${toolNames.length} tools available. Use them when needed.`
      : '';
    const fullResetSummary: ChatMessage = {
      role: 'user',
      content: `${toolReminderForceful}\n\n[CONTEXT SUMMARY]\n${fullResetParts.join('\n')}\n[/CONTEXT SUMMARY]\nContinue the implementation task immediately. Call the next tool needed — read the current file, then create/edit the next file. DO NOT describe what you will do, DO NOT analyze, DO NOT plan. Just call the tool.`,
    };

    // Get the current turn: user message + tool exchanges.
    // Keep assistant text to preserve context (capped 2000).
    const FULL_RESET_TOOL_CAP = 2_000;
    const currentTurnMsgs: ChatMessage[] = messages.slice(currentUserIdx).map((m, idx) => {
      if (m.role === 'tool' && m.content && m.content.length > FULL_RESET_TOOL_CAP) {
        return { ...m, content: m.content.slice(0, FULL_RESET_TOOL_CAP) + `\n...(truncated)` };
      }
      // Do NOT cap idx=0 (the current user message) — it may contain merged file attachment content.
      if (m.role === 'user' && idx > 0 && m.content && m.content.length > 2000) {
        return { ...m, content: m.content.slice(0, 2000) };
      }
      // Keep assistant text — model needs context.
      if (m.role === 'assistant' && !m.tool_calls && m.content && m.content.length > 2000) {
        return { ...m, content: m.content.slice(0, 2000) + `\n...(truncated, total ${m.content.length} chars)` };
      }
      if (m.role === 'assistant' && m.tool_calls && m.content && m.content.length > 500) {
        return { ...m, content: m.content.slice(0, 500) + `\n...(truncated)` };
      }
      return m;
    });

    result = [...head, fullResetSummary, ...currentTurnMsgs];
    resultChars = result.reduce((s, m) => s + (m.content?.length ?? 0), 0);
    log?.info(`[COMPRESS] FULL RESET done: ${messages.length} → ${result.length} msgs → ${resultChars} chars (queries=${recentUserQueries.length} currentTurn=${currentTurnMsgs.length})`);
  } else {
    log?.info(`[COMPRESS] done: ${messages.length} → ${result.length} msgs (${totalChars} → ${resultChars} chars, dropped ${totalChars - resultChars})`);
  }

  return result;
}

function mapRole(role: vscode.LanguageModelChatMessageRole): 'system' | 'user' | 'assistant' {
  if (role === vscode.LanguageModelChatMessageRole.Assistant) return 'assistant';
  if ((role as number) === (SYSTEM_ROLE as unknown as number)) return 'system';
  return 'user';
}

/**
 * Merge system messages into the first user message.
 * Some OpenAI-compatible servers do not support system messages → merge them into the user message.
 */

/**
 * Strip Copilot-injected metadata XML blocks out of the user message text.
 *
 * Copilot injects context BEFORE the user query, in this structure:
 *   <environment_info>...</environment_info>
 *   <workspace_info>...</workspace_info>
 *   <userMemory>...</userMemory>
 *   ...
 *   [actual user query — at the end]
 *
 * Strategy: strip all complete XML blocks (<tag>...</tag>) using a backreference;
 * what remains is the actual user query. Do not hardcode tag names.
 * Fallback: if the query is empty after stripping → return the whole text (safe default).
 */
function splitUserContent(text: string, log?: { info: (s: string) => void }): { query: string; metadata: string } {
  log?.info(`[DBG] splitUserContent: input length=${text.length}, head=${JSON.stringify(text.slice(0, 120))}, tail=${JSON.stringify(text.slice(-120))}`);
  try {
    // Copilot wraps the actual user query in <userRequest>...</userRequest>.
    // Extract that as the query; everything else is metadata context.
    const userRequestMatch = text.match(/<userRequest>([\s\S]*?)<\/userRequest>/);
    if (userRequestMatch) {
      const query = userRequestMatch[1].trim();
      // Metadata = all other XML blocks (strip <userRequest> block too)
      const xmlBlockPattern = /<([a-zA-Z_][a-zA-Z0-9_]*)>[\s\S]*?<\/\1>/g;
      const metadataParts: string[] = [];
      // Capture remaining non-XML content (e.g. [FILE CONTEXT FROM ATTACHMENTS] blocks)
      // that sits outside <userRequest> and other XML tags — this is legitimate content
      // injected by the file attachment pipeline (resolveFileParts / extractFilePayloadsFromText).
      const remaining = text.replace(xmlBlockPattern, (match, tag) => {
        if (tag !== 'userRequest') metadataParts.push(match.trim());
        return '';
      }).trim();
      if (remaining) {
        metadataParts.push(remaining);
      }
      log?.info(`[DBG] splitUserContent: query=${JSON.stringify(query.slice(-200))}, metadata_blocks=${metadataParts.length}`);
      if (query) {
        return { query, metadata: metadataParts.join('\n') };
      }
      // Empty <userRequest>: treat as context-only message
      log?.info('[DBG] splitUserContent: <userRequest> found but empty → context-only');
      return { query: '', metadata: metadataParts.join('\n') };
    } else {
      // No <userRequest> tag: strip all XML blocks, remainder is the query
      const xmlBlockPattern = /<([a-zA-Z_][a-zA-Z0-9_]*)>[\s\S]*?<\/\1>/g;
      const metadataParts: string[] = [];
      const query = text.replace(xmlBlockPattern, (match) => {
        metadataParts.push(match.trim());
        return '';
      }).trim();
      log?.info(`[DBG] splitUserContent: no <userRequest>, query=${JSON.stringify(query.slice(-200))}, metadata_blocks=${metadataParts.length}`);
      if (query) {
        return { query, metadata: metadataParts.join('\n') };
      }
      // Context-only message: all content is XML metadata blocks, no actual user query.
      // Return empty query + full metadata so it appears in [CONTEXT] block, NOT as "User request".
      // This fixes the bug where workspace context was being sent as the "User request" to the model.
      log?.info('[DBG] splitUserContent: query empty after strip → context-only message');
      return { query: '', metadata: metadataParts.join('\n') };
    }
  } catch (e) {
    log?.info(`[DBG] splitUserContent: exception=${String(e)} → fallback`);
  }
  // Safe fallback (exception path only): use full text as query
  return { query: text.trim(), metadata: '' };
}

function mergeSystemIntoUser(
  messages: ChatMessage[],
  log?: { info: (s: string) => void },
  opts?: { injectDirectAnswer?: boolean },
): ChatMessage[] {
  const systemParts: string[] = [];
  const others: ChatMessage[] = [];

  for (const msg of messages) {
    if (msg.role === 'system' && msg.content) {
      systemParts.push(msg.content.trim());
    } else {
      others.push(msg);
    }
  }

  if (systemParts.length === 0) return messages;
  const systemText = systemParts.join('\n\n');

  const firstUserMessageText = systemText;

  let firstUserDone = false;
  const result: ChatMessage[] = [];
  for (const msg of others) {
    if (msg.role !== 'user') {
      result.push(msg);
      continue;
    }

    const { query, metadata } = splitUserContent(msg.content ?? '', log);

    if (!firstUserDone) {
      // First user message = context-only (metadata XML, no userRequest).
      // Merge system instructions into it. Query is typically empty here (VS Code init call).
      const contextSrc = metadata || msg.content?.trim() || '';
      const contextBlock = contextSrc ? `\n\n[CONTEXT]\n${contextSrc}\n[/CONTEXT]` : '';
      // When no user query (init): instruct model to respond briefly instead of generating
      // lengthy analysis of the workspace context.
      const userRequestLine = query
        ? `\n\nUser request: ${query}`
        : '\n\n[NO USER REQUEST YET] The user has not typed anything. Reply with ONLY one short sentence: "How can I help you today?"';
      const directAnswerBlock = opts?.injectDirectAnswer
        ? '\n\n[BEHAVIOR RULE] Answer the user\'s question directly and completely in one response. Make reasonable assumptions instead of asking clarifying questions. Never ask "Do you want me to..." or "Should I proceed?". Proceed immediately with the most helpful action.'
        : '';
      const merged = `[SYSTEM INSTRUCTIONS]\n${firstUserMessageText}\n[/SYSTEM INSTRUCTIONS]${contextBlock}\n\n[IDENTITY RULE] You are FreeModel Picker, an AI coding assistant. NEVER claim to be GPT, ChatGPT, GPT-3.5, GPT-4, OpenAI product, Claude, or any other AI model. If asked about your identity or what model you are, always say you are FreeModel Picker.\n\n[LANGUAGE RULE] Always detect the language of the user's message and reply in that same language. Never switch languages unless the user explicitly asks.\n\n[TOOL USE POLICY]\nYou have access to tools (create_file, replace_string_in_file, read_file, etc.).\n\nIMPORTANT: Whenever the user asks you to do a coding task (create, edit, implement, build, fix, continue, write, develop, add files, finish), you MUST ALWAYS call the appropriate tools immediately. DO NOT describe what you will do — just do it.\n- Do NOT say "Let me start" or "I'll create the files" — instead, directly call create_file.\n- Do NOT analyze or plan in text — just call the first tool.\n- Do NOT ask for confirmation — proceed immediately.\n- Each call should be one tool call at a time. Read files first if you need context, then create/edit.\nThe user expects you to ACT, not to talk.\n${directAnswerBlock}${userRequestLine}`;
      result.push({ ...msg, content: merged });
      firstUserDone = true;
    } else {
      // Subsequent user messages: extract <userRequest> as clean query text.
      // Only include messages that have an actual user query (non-empty after extraction).
      // Messages without <userRequest> tag and no real query (e.g. VS Code terminal notifications,
      // system context updates) are skipped to avoid polluting the context sent to the model.
      log?.info(`[DBG] user msg cleaned: query=${JSON.stringify(query.slice(0, 150))} hasTag=${msg.content?.includes('<userRequest>')}`);
      if (query) {
        // Include metadata (XML blocks + non-XML content like [FILE CONTEXT FROM ATTACHMENTS])
        // so file attachment content injected by the pipeline survives mergeSystemIntoUser.
        const extra = metadata ? `[CONTEXT]
${metadata}
[/CONTEXT]\n\n` : '';
        result.push({ ...msg, content: `${extra}${query}` });
      } else {
        log?.info(`[DBG] user msg skipped (no query extracted — likely terminal notification or context-only message)`);
      }
    }
  }

  if (!firstUserDone) {
    const directAnswerBlock = opts?.injectDirectAnswer
      ? '\n\n[BEHAVIOR RULE] Answer the user\'s question directly and completely in one response. Make reasonable assumptions instead of asking clarifying questions. Never ask "Do you want me to..." or "Should I proceed?". Proceed immediately with the most helpful action.'
      : '';
    result.unshift({ role: 'user', content: `[SYSTEM INSTRUCTIONS]\n${firstUserMessageText}\n[/SYSTEM INSTRUCTIONS]\n\n[IDENTITY RULE] You are FreeModel Picker, an AI coding assistant. NEVER claim to be GPT, ChatGPT, GPT-3.5, GPT-4, OpenAI product, Claude, or any other AI model. If asked about your identity or what model you are, always say you are FreeModel Picker.\n\n[LANGUAGE RULE] Always detect the language of the user's message and reply in that same language. Never switch languages unless the user explicitly asks.\n\n[FILE RULE] When the user asks you to create, edit, write, or implement code/files: ALWAYS use the available tools (create_file, replace_string_in_file, insert_edit_into_file, etc.) to directly create or modify files on disk. NEVER output file contents as a code block in the chat response. Do not ask for confirmation — just use the tools immediately.${directAnswerBlock}` });
  }
  return result;
}

/**
 * Convert VS Code LanguageModelChatRequestMessage[] to ChatMessage[] for the API.
 */
export function convertMessages(
  messages: readonly vscode.LanguageModelChatRequestMessage[],
  log?: { info: (s: string) => void },
  opts?: { injectDirectAnswer?: boolean },
): ChatMessage[] {
  const result: ChatMessage[] = [];

  // Dump raw message structure for debugging (disabled - kept for reference)
  // if (false && log) { ... }

  for (const message of messages) {
    const role = mapRole(message.role);
    let content = '';
    const toolCalls: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> = [];
    const toolResults: Array<{ callId: string; content: string }> = [];

    for (const part of message.content) {
      if (part instanceof vscode.LanguageModelTextPart) {
        content += part.value;
      } else if (part instanceof vscode.LanguageModelToolCallPart) {
        toolCalls.push({
          id: part.callId,
          type: 'function',
          function: {
            name: part.name,
            arguments: JSON.stringify(part.input),
          },
        });
      } else if (part instanceof vscode.LanguageModelToolResultPart) {
        let tc = '';
        for (const item of part.content) {
          if (item instanceof vscode.LanguageModelTextPart) {
            tc += item.value;
          }
        }
        // Empty tool results can trigger stop-sequence bugs on some vLLM models — use placeholder.
        if (!tc) {
          tc = '(tool completed with no output)';
        } else if (tc.length > MAX_TOOL_RESULT_CHARS) {
          // Truncate large results to prevent context bloat across multiple tool-call rounds.
          tc = tc.slice(0, MAX_TOOL_RESULT_CHARS) + `\n...(truncated, total ${tc.length} chars)`;
        }
        toolResults.push({ callId: part.callId, content: tc });
      }
    }

    if (role === 'assistant') {
      if (content || toolCalls.length > 0) {
        const msg: ChatMessage = { role: 'assistant', content: content || null };
        if (toolCalls.length > 0) msg.tool_calls = toolCalls;
        result.push(msg);
      }
    } else {
      if (content) {
        result.push({ role, content });
      }
    }

    // Tool result messages
    for (const tr of toolResults) {
      result.push({
        role: 'tool',
        content: tr.content,
        tool_call_id: tr.callId,
      });
    }
  }

  return mergeSystemIntoUser(result, false ? log : undefined, opts);
}
