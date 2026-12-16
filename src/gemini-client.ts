/**
 * Gemini Native Client — connects directly to the Gemini API.
 *
 * Gemini has specific requirements for tool calling (thought_signature).
 * This client converts the message format and handles thought_signature.
 *
 * Native API: https://ai.google.dev/api/generate-content
 * Base URL: https://generativelanguage.googleapis.com/v1beta/models/{model}
 */

import { type ChatMessage, type ToolCallObject, type ChatRequest, type StreamCallbacks, type ClientLogger } from './client.js';

// ─── Gemini-specific types ───────────────────────────────────────

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

type GeminiPart = GeminiTextPart | GeminiFunctionCallPart | GeminiFunctionResponsePart;

interface GeminiTextPart { text: string; }
interface GeminiFunctionCallPart {
  functionCall: { name: string; args: Record<string, unknown>; id?: string };
  thoughtSignature?: string;
}
interface GeminiFunctionResponsePart {
  functionResponse: { name: string; response: Record<string, unknown> };
}

interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: [{ text: string }] };
  tools?: Array<{
    functionDeclarations: Array<{
      name: string;
      description?: string;
      parameters?: Record<string, unknown>;
    }>;
  }>;
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    topP?: number;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
      role?: string;
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

// ─── Thought Signature Tracker ────────────────────────────────────

/**
 * Manages thought_signatures across the conversation.
 * Each time Gemini returns a functionCall with a thought_signature,
 * we store it to send back along with the function result.
 */
class ThoughtSignatureTracker {
  private _signatures = new Map<string, string>();

  /** Store the thought_signature for a function call (key = callId). */
  set(callId: string, signature: string): void {
    this._signatures.set(callId, signature);
  }

  /** Get the thought_signature for a function call. */
  get(callId: string): string | undefined {
    return this._signatures.get(callId);
  }

  /** Remove a used signature. */
  delete(callId: string): void {
    this._signatures.delete(callId);
  }

  /** Get all signatures to inject into the request. */
  getAllForRequest(): string[] {
    return Array.from(this._signatures.values());
  }

  clear(): void {
    this._signatures.clear();
  }
}

// ─── Helpers ──────────────────────────────────────────────────────

/** Convert OpenAI-format messages → Gemini contents. */
function toGeminiContents(
  messages: ChatMessage[],
  thoughtTracker?: ThoughtSignatureTracker,
): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') continue; // Gemini uses systemInstruction separately

    if (msg.role === 'user') {
      contents.push({
        role: 'user',
        parts: [{ text: msg.content ?? '' }],
      });
    } else if (msg.role === 'assistant') {
      const parts: GeminiPart[] = [];

      // Add text content
      if (msg.content) {
        parts.push({ text: msg.content });
      }

      // Add tool calls
      if (msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          const fnCall: GeminiFunctionCallPart = {
            functionCall: {
              name: tc.function.name,
              args: JSON.parse(tc.function.arguments),
            },
          };
          // Inject thoughtSignature (camelCase, part level) — required by newer Gemini models
          // Field name: "thoughtSignature" (camelCase, capital S), at part level, not inside functionCall
          let sig = thoughtTracker?.get(tc.id);
          if (!sig) {
            const allSigs = thoughtTracker?.getAllForRequest() ?? [];
            if (allSigs.length > 0) {
              sig = allSigs[allSigs.length - 1];
            }
          }
          if (sig) {
            (fnCall as unknown as Record<string, unknown>).thoughtSignature = sig;
          }
          parts.push(fnCall);
        }
      }

      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
    } else if (msg.role === 'tool') {
      // Tool result → functionResponse
      const toolCallId = msg.tool_call_id;
      if (!toolCallId) continue;

      let responseData: Record<string, unknown>;
      try {
        responseData = msg.content ? JSON.parse(msg.content) : { result: msg.content ?? '' };
      } catch {
        responseData = { result: msg.content ?? '' };
      }

      const fnName = msg.name ?? 'unknown';
      contents.push({
        role: 'user', // Gemini uses 'user' role for function responses
        parts: [{
          functionResponse: {
            name: fnName,
            response: responseData,
          },
        }],
      });
    }
  }

  return contents;
}

/** Parse Gemini response → tool calls + thought_signatures. */
function parseGeminiResponse(
  data: GeminiResponse,
  thoughtTracker: ThoughtSignatureTracker,
): { content: string | null; toolCalls: ToolCallObject[] } {
  let content: string | null = null;
  const toolCalls: ToolCallObject[] = [];

  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts;

  if (!parts) return { content: null, toolCalls: [] };

  for (const part of parts) {
    if ('text' in part && part.text) {
      content = (content ?? '') + part.text;
    }

    if ('functionCall' in part && part.functionCall) {
      const fnCall = part.functionCall;
      const callId = `call_${Math.random().toString(36).slice(2, 10)}`;
      toolCalls.push({
        id: callId,
        type: 'function',
        function: {
          name: fnCall.name,
          arguments: JSON.stringify(fnCall.args),
        },
      });

      // Store thought_signature for later use (DEBUG only — not injected into the request)
      // Gemini 3.1 Flash Lite returns thoughtSignature (camelCase) at part level
      const partAny = part as unknown as Record<string, unknown>;
      const fnSig = partAny.thoughtSignature as string | undefined;
      if (fnSig) {
        thoughtTracker.set(callId, fnSig);
      }
    }

    if ('functionResponse' in part) {
      // skip — this is incoming function result, not needed here
    }
  }

  return { content, toolCalls };
}

// ─── Gemini Native Client ─────────────────────────────────────────

export class GeminiNativeClient {
  private static _thoughtTracker = new ThoughtSignatureTracker();
  private _log?: ClientLogger;

  constructor(
    private readonly apiKey: string,
    log?: ClientLogger,
  ) {
    this._log = log;
  }

  /**
   * Main streaming method — replaces OpenAIClient.streamChatCompletion.
   */
  async streamChatCompletion(
    request: ChatRequest,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    _reqId?: string,
    _t0?: number,
  ): Promise<void> {
    const t0 = _t0 ?? Date.now();
    const model = request.model || 'gemini-2.5-flash';
    // Use non-streaming to avoid multi-line JSON array parsing errors from the stream
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`;

    const geminiContents = toGeminiContents(request.messages, GeminiNativeClient._thoughtTracker);
    const systemMsg = request.messages.find(m => m.role === 'system');

    const geminiReq: GeminiRequest = {
      contents: geminiContents,
      generationConfig: {
        temperature: request.temperature ?? 0.7,
        maxOutputTokens: request.max_tokens ?? 8192,
        topP: 0.95,
      },
    };

    // System instruction (Gemini uses a separate field)
    if (systemMsg?.content) {
      geminiReq.systemInstruction = { parts: [{ text: systemMsg.content }] };
    }

    // Convert tools to Gemini format
    if (request.tools && request.tools.length > 0) {
      geminiReq.tools = [{
        functionDeclarations: (request.tools as Array<Record<string, unknown>>).map((t) => {
          const fn = (t?.function as Record<string, unknown>) ?? {};
          return {
            name: (t?.name as string) || (fn?.name as string) || 'unknown',
            description: (t?.description as string) || (fn?.description as string) || undefined,
            parameters: (t?.inputSchema as Record<string, unknown>) || (t?.parameters as Record<string, unknown>) || undefined,
          };
        }),
      }];
    }

    this._log?.info(`  Gemini API request: model=${model} contents=${geminiContents.length} tools=${geminiReq.tools?.length ?? 0}`);

    // Send request
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiReq),
        signal,
      });
    } catch (err) {
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    this._log?.info(`  headers received  status=${response.status}  elapsed=${Date.now() - t0}ms`);

    if (!response.ok) {
      let msg = `Gemini API error (${response.status})`;
      try {
        const body = await response.text();
        try {
          const parsed = JSON.parse(body);
          msg += ': ' + JSON.stringify(parsed);
        } catch {
          msg += ': ' + body.slice(0, 300);
        }
      } catch { /* ignore */ }
      callbacks.onError(new Error(msg));
      return;
    }

    // Parse non-streaming JSON response
    if (!response.body) {
      callbacks.onError(new Error('No response body'));
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let firstByte = true;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        if (firstByte) {
          this._log?.info(`  first byte  elapsed=${Date.now() - t0}ms  bytes=${value?.byteLength ?? 0}`);
          firstByte = false;
        }
        buffer += decoder.decode(value, { stream: true });
      }

      // Parse the full JSON response
      let json: GeminiResponse;
      try {
        // Gemini generateContent returns a single JSON object (not array)
        // Response structure: { "candidates": [...], "usageMetadata": {...} }
        json = JSON.parse(buffer) as GeminiResponse;
      } catch {
        this._log?.info(`  [DBG] failed to parse response: ${buffer.slice(0, 200)}`);
        callbacks.onError(new Error('Failed to parse Gemini response'));
        return;
      }

      const { content, toolCalls } = parseGeminiResponse(json, GeminiNativeClient._thoughtTracker);

      this._log?.info(`  [DBG] parsed: contentLen=${(content ?? '').length} tools=${toolCalls.length} finish=${json?.candidates?.[0]?.finishReason ?? '?'}`);

      if (content) {
        this._log?.info(`  ⚡ response  elapsed=${Date.now() - t0}ms  len=${content.length}  text="${content.slice(0, 80)}"`);
        callbacks.onContent(content);
      } else {
        this._log?.info(`  ⚡ no text content  elapsed=${Date.now() - t0}ms`);
      }

      for (const tc of toolCalls) {
        callbacks.onToolCall(tc);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        callbacks.onDone();
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    this._log?.info(`  ✅ done  total=${Date.now() - t0}ms`);
    callbacks.onDone();
  }
}
