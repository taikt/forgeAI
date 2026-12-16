/**
 * SSE HTTP client for OpenAI-compatible APIs.
 *
 * Supports:
 * - Custom headers (X-Model, X-Title)
 * - Tool calls use the OpenAI structured format; an XML parser is kept as a fallback
 * - SSE streams may contain raw control chars inside JSON string values
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCallObject[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCallObject {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  max_tokens?: number;
  temperature?: number;
  tools?: object[];
  /** vLLM/Qwen3: passed directly in the request body to control thinking mode.
   *  Example: { enable_thinking: false } to disable reasoning tokens. */
  chat_template_kwargs?: Record<string, unknown>;
}

interface NonStreamResponse {
  choices?: Array<{
    message: {
      content?: string | null;
      reasoning?: string | null;      // DSv4-Pro: final answer may be here when content=null
      tool_calls?: ToolCallObject[];
    };
    finish_reason?: string;
  }>;
}

export interface StreamCallbacks {
  onContent: (text: string) => void;
  onToolCall: (tc: ToolCallObject) => void;
  onDone: () => void;
  onError: (err: Error) => void;
}

export interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

/**
 * Fix raw control chars (LF/CR/TAB) inside JSON string values of an SSE stream.
 * Some servers emit raw \x0a inside JSON — which makes the SSE parser split incorrectly.
 */
function fixControlCharsInSseLine(line: string): string {
  // Only fix inside JSON data lines
  if (!line.startsWith('data: ')) return line;
  const json = line.slice(6);
  let result = '';
  let inStr = false;
  let escapeNext = false;
  for (let i = 0; i < json.length; i++) {
    const ch = json[i];
    const code = json.charCodeAt(i);
    if (escapeNext) {
      result += ch;
      escapeNext = false;
    } else if (ch === '\\' && inStr) {
      result += ch;
      escapeNext = true;
    } else if (ch === '"') {
      inStr = !inStr;
      result += ch;
    } else if (inStr && code <= 0x1f) {
      // Escape control char
      if (code === 0x0a) result += '\\n';
      else if (code === 0x0d) result += '\\r';
      else if (code === 0x09) result += '\\t';
      // else drop
    } else {
      result += ch;
    }
  }
  return 'data: ' + result;
}

/**
 * Parse XML-style tool calls from text content (fallback for proxies that do not emit the OpenAI format).
 * Supports 2 formats:
 *   1. <function=tool_name><parameter=key>value</parameter></function>
 *   2. <invoke name="tool_name"><parameter name="key">value</parameter></invoke>  (Copilot format)
 */
export function parseXmlToolCalls(text: string): ToolCallObject[] {
  const result: ToolCallObject[] = [];
  
  // Format 1: <function=tool_name>...</function>
  const fnRe = /<function=(\w+)>([\s\S]*?)<\/function>/g;
  const paramRe = /<parameter=(\w+)>([\s\S]*?)<\/parameter>/g;
  let fnMatch: RegExpExecArray | null;
  while ((fnMatch = fnRe.exec(text)) !== null) {
    const name = fnMatch[1];
    const body = fnMatch[2];
    const params: Record<string, unknown> = {};
    let pMatch: RegExpExecArray | null;
    paramRe.lastIndex = 0;
    while ((pMatch = paramRe.exec(body)) !== null) {
      const raw = pMatch[2].trim();
      try { params[pMatch[1]] = JSON.parse(raw); }
      catch { params[pMatch[1]] = raw; }
    }
    result.push({
      id: `call_${Math.random().toString(36).slice(2, 10)}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(params) },
    });
  }

  // Format 2: <invoke name="tool_name"><parameter name="key">value</parameter></invoke>
  const invokeRe = /<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
  const namedParamRe = /<parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/parameter>/g;
  let invokeMatch: RegExpExecArray | null;
  while ((invokeMatch = invokeRe.exec(text)) !== null) {
    const name = invokeMatch[1];
    const body = invokeMatch[2];
    const params: Record<string, unknown> = {};
    let pMatch: RegExpExecArray | null;
    namedParamRe.lastIndex = 0;
    while ((pMatch = namedParamRe.exec(body)) !== null) {
      const raw = pMatch[2].trim();
      try { params[pMatch[1]] = JSON.parse(raw); }
      catch { params[pMatch[1]] = raw; }
    }
    result.push({
      id: `call_${Math.random().toString(36).slice(2, 10)}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(params) },
    });
  }

  return result;
}

/**
 * Lightweight SSE streaming client — no external dependencies.
 */
export interface ClientLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export class OpenAIClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly defaultHeaders: Record<string, string>,
    private readonly log?: ClientLogger,
  ) {}

  /**
   * Non-streaming request — used when the server does not support SSE streaming.
   */
  async chatCompletion(
    request: ChatRequest,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;

    let response: Response;
    try {
      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...this.defaultHeaders,
      };
      if (this.apiKey) {
        authHeaders['Authorization'] = `Bearer ${this.apiKey}`;
      }
      response = await fetch(url, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ...request, stream: false }),
        signal,
      });
    } catch (err) {
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    if (!response.ok) {
      let msg = `API error (${response.status})`;
      try {
        const bodyText = await response.text();
        const parsed = JSON.parse(bodyText);
        msg += ': ' + (parsed.error?.message || parsed.message || bodyText);
      } catch { /* ignore */ }
      callbacks.onError(new Error(msg));
      return;
    }

    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (err) {
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    let parsed: NonStreamResponse;
    try {
      parsed = JSON.parse(bodyText) as NonStreamResponse;
    } catch {
      callbacks.onError(new Error('Failed to parse API response: ' + bodyText.slice(0, 200)));
      return;
    }

    const content = parsed.choices?.[0]?.message?.content
      || parsed.choices?.[0]?.message?.reasoning  // DSv4-Pro fallback: reasoning = final answer
      || null;
    if (content) {
      // Check for XML tool calls in the response
      const xmlCalls = parseXmlToolCalls(content);
      if (xmlCalls.length > 0) {
        for (const tc of xmlCalls) {
          callbacks.onToolCall(tc);
        }
      } else {
        callbacks.onContent(content);
      }
    }

    const toolCalls = parsed.choices?.[0]?.message?.tool_calls;
    if (toolCalls) {
      for (const tc of toolCalls) {
        callbacks.onToolCall(tc);
      }
    }

    callbacks.onDone();
  }

  async streamChatCompletion(
    request: ChatRequest,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    reqId?: string,
    t0?: number,
  ): Promise<void> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const _t0 = t0 ?? Date.now();
    const _id = reqId ?? 'req';

    let response: Response;
    try {
      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...this.defaultHeaders,
      };
      if (this.apiKey) {
        authHeaders['Authorization'] = `Bearer ${this.apiKey}`;
      }
      response = await fetch(url, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(request),
        signal,
      });
    } catch (err) {
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    this.log?.info(`  headers received  status=${response.status}  elapsed=${Date.now() - _t0}ms  id=${_id}`);

    if (!response.ok) {
      let msg = `API error (${response.status})`;
      try {
        const body = await response.text();
        const parsed = JSON.parse(body);
        msg += ': ' + (parsed.error?.message || parsed.message || body);
      } catch { /* ignore */ }
      callbacks.onError(new Error(msg));
      return;
    }

    if (!response.body) {
      callbacks.onError(new Error('No response body'));
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Accumulate tool call deltas by index
    const pendingTcs = new Map<number, PendingToolCall>();
    // XML look-ahead buffer — detects both formats:
    //   Format 1: <function=tool_name>...</function>
    //   Format 2: <invoke name="tool_name">...</invoke>  (Copilot format)
    const XML_FUNCTION_LOOKAHEAD = '<function=';
    const XML_INVOKE_LOOKAHEAD = '<invoke';
    const XML_LOOKAHEAD_THRESHOLD = Math.max(XML_FUNCTION_LOOKAHEAD.length, XML_INVOKE_LOOKAHEAD.length) + 4;
    let lookAhead: string[] = [];
    let lookAheadLen = 0;
    let xmlTriggered = false;
    let xmlUnsent: string[] = [];
    let chunkCount = 0;
    let firstByteMs = -1;
    // Fallback: some Qwen/vLLM responses emit delta.reasoning (thinking tokens) instead of content.
    // If no delta.content arrives → use reasoningBuffer as the final answer.
    let reasoningBuffer = '';
    let contentEmitted = false;

    let streamError: Error | undefined;

    try {
      while (true) {
        if (signal?.aborted) {
          // Signal was aborted (timeout or user cancel).
          // Call onDone() so the provider resolves the promise and does not hang Copilot Chat.
          callbacks.onDone();
          return;
        }

        let readResult: { done: boolean; value?: Uint8Array };
        try {
          readResult = await reader.read();
        } catch (readErr) {
          // reader.read() throws when the signal aborts (AbortError) or on a network error.
          const err = readErr instanceof Error ? readErr : new Error(String(readErr));
          streamError = err;
          break; // exit the loop → reach finally → call onError
        }
        const { done, value } = readResult;
        if (done) break;

        chunkCount++;
        if (firstByteMs < 0) {
          firstByteMs = Date.now() - _t0;
          this.log?.info(`  first SSE byte  elapsed=${firstByteMs}ms  bytes=${value!.byteLength}  id=${_id}`);
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = fixControlCharsInSseLine(rawLine.trimEnd());
          if (!line || line.startsWith(':')) continue;

          if (line === 'data: [DONE]') {
            // Flush accumulated XML tool calls
            if (xmlTriggered && xmlUnsent.length > 0) {
              const fullText = xmlUnsent.join('');
              for (const tc of parseXmlToolCalls(fullText)) {
                callbacks.onToolCall(tc);
              }
            } else if (lookAhead.length > 0) {
              // Flush remaining look-ahead as content
              callbacks.onContent(lookAhead.join(''));
              contentEmitted = true;
            }
            // Fallback: if the model returned the answer only in delta.reasoning, use it.
            if (!xmlTriggered && !contentEmitted && reasoningBuffer) {
              callbacks.onContent(reasoningBuffer);
            }
            // Flush standard OpenAI tool calls
            for (const tc of pendingTcs.values()) {
              callbacks.onToolCall({
                id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
                type: 'function',
                function: { name: tc.name, arguments: tc.arguments },
              });
            }
            callbacks.onDone();
            return;
          }

          if (!line.startsWith('data: ')) continue;

          let chunk: StreamChunk;
          try {
            chunk = JSON.parse(line.slice(6)) as StreamChunk;
          } catch {
            continue; // skip malformed
          }

          const choice = chunk.choices?.[0];
          if (!choice) continue;

          const delta = choice.delta;

          // Accumulate reasoning/thinking tokens as fallback.
          // Some vLLM/proxy configs emit the final answer in delta.reasoning with delta.content = null.
          // If there is no delta.content → fall back to the reasoning buffer at [DONE].
          if (delta.reasoning || delta.reasoning_content) {
            reasoningBuffer += delta.reasoning ?? delta.reasoning_content ?? '';
          }

          // Handle text content
          if (delta.content) {
            contentEmitted = true;
            if (!xmlTriggered) {
              lookAhead.push(delta.content);
              lookAheadLen += delta.content.length;

              if (lookAheadLen >= XML_LOOKAHEAD_THRESHOLD) {
                const buffered = lookAhead.join('');
                if (buffered.includes(XML_FUNCTION_LOOKAHEAD) || buffered.includes(XML_INVOKE_LOOKAHEAD)) {
                  xmlTriggered = true;
                  xmlUnsent.push(buffered);
                  lookAhead = [];
                  lookAheadLen = 0;
                } else {
                  // Safe to emit all but last chunk
                  const emit = lookAhead.slice(0, -1).join('');
                  if (emit) callbacks.onContent(emit);
                  lookAhead = lookAhead.slice(-1);
                  lookAheadLen = lookAhead[0]?.length ?? 0;
                }
              }
            } else {
              xmlUnsent.push(delta.content);
            }
          }

          // Handle standard OpenAI tool call deltas
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!pendingTcs.has(idx)) {
                pendingTcs.set(idx, { id: '', name: '', arguments: '' });
              }
              const pending = pendingTcs.get(idx)!;
              if (tc.id) pending.id += tc.id;
              if (tc.function?.name) pending.name += tc.function.name;
              if (tc.function?.arguments) pending.arguments += tc.function.arguments;
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
      this.log?.info(`  stream closed  chunks=${chunkCount}  firstByte=${firstByteMs}ms  elapsed=${Date.now() - _t0}ms  id=${_id}`);
    }

    // If the stream ended due to an error (network/timeout), call onError instead of onDone.
    if (streamError) {
      callbacks.onError(streamError);
      return;
    }

    // Stream closed normally (done=true) without a data:[DONE] frame.
    // Flush any buffered content and complete — mirrors DeepSeek client behavior.
    if (xmlTriggered && xmlUnsent.length > 0) {
      const fullText = xmlUnsent.join('');
      for (const tc of parseXmlToolCalls(fullText)) {
        callbacks.onToolCall(tc);
      }
    } else if (lookAhead.length > 0) {
      callbacks.onContent(lookAhead.join(''));
      contentEmitted = true;
    }
    // Fallback: if the model returned the answer only in delta.reasoning, use it.
    if (!xmlTriggered && !contentEmitted && reasoningBuffer) {
      callbacks.onContent(reasoningBuffer);
    }
    for (const tc of pendingTcs.values()) {
      callbacks.onToolCall({
        id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
        type: 'function',
        function: { name: tc.name, arguments: tc.arguments },
      });
    }
    callbacks.onDone();
  }
}

// ---- Type helpers ----

interface StreamChunk {
  choices?: Array<{
    delta: {
      content?: string;
      reasoning?: string;       // DSv4-Pro thinking tokens (consumed silently)
      reasoning_content?: string; // alternate field name from some proxies
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string;
  }>;
}
