/**
 * LLM Probe — sends a test request to each LLM endpoint and measures performance.
 *
 * Each probe consists of:
 * 1. Send a request with the test prompt
 * 2. Measure time-to-first-token (TTFT), total time, tokens/s
 * 3. Parse the response to get the content
 * 4. Compute the quality score
 * 5. Return LlmProbeResult
 */

import { LlmEntry, LlmProbeResult } from './types.js';
import { getCredentials } from './secrets.js';

/** Default headers for all requests. */
const DEFAULT_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
};

/**
 * Resolve authentication headers for a given LLM entry.
 */
async function resolveAuthHeaders(
  entry: LlmEntry,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...DEFAULT_HEADERS, ...entry.extraHeaders };

  if (entry.auth.method === 'none') {
    return headers;
  }

  const credential = await getCredentials(entry.auth.source);

  if (!credential) {
    // If no credential found but auth is required, return empty — probe will fail gracefully
    return headers;
  }

  const headerName = entry.auth.headerName ?? 'Authorization';
  const headerPrefix = entry.auth.headerPrefix ?? 'Bearer ';

  if (entry.auth.method === 'header') {
    // 'header': set header directly (e.g., x-goog-api-key)
    headers[headerName] = credential;
  } else if (entry.auth.method === 'query-param') {
    // 'query-param': credential added to URL later — do NOT set any auth header
    // to avoid confusing the server (e.g., Gemini returns 400 if unexpected headers)
  } else {
    // 'api-key' or 'bearer-token'
    headers[headerName] = `${headerPrefix}${credential}`;
  }

  return headers;
}

/**
 * If the entry uses query-param auth, append the credential as URL query parameter.
 */
export function appendAuthQueryParam(url: string, entry: LlmEntry): string {
  if (entry.auth.method !== 'query-param') return url;
  const paramName = entry.auth.headerName ?? 'key';
  return url;
}

/**
 * Parse the response from an OpenAI-compatible chat completions endpoint.
 * Handles various response formats:
 * - Standard OpenAI: { choices: [{ message: { content: "..." } }] }
 * - Empty content (some free models return content as empty string): treat as failure
 * - Some proxies return content in delta instead of message
 * - Some models return response in different field paths
 */
function parseResponse(
  json: unknown,
): { content: string | null; tokensOut: number } | null {
  const data = json as Record<string, unknown>;
  const choices = data?.choices as Array<Record<string, unknown>> | undefined;
  if (!choices || choices.length === 0) {
    // Some models return response directly at top level
    const responseText = data?.response as string | undefined;
    if (responseText) return { content: responseText, tokensOut: Math.ceil(responseText.length / 4) };
    return null;
  }

  const choice = choices[0];
  const message = choice?.message as Record<string, unknown> | undefined;
  const delta = choice?.delta as Record<string, unknown> | undefined;

  // Try message.content (standard), then delta.content (stream), then top-level text
  let content: string | null = null;
  if (message?.content !== undefined && message?.content !== null) {
    content = String(message.content);
  } else if (delta?.content !== undefined && delta?.content !== null) {
    content = String(delta.content);
  } else if (choice?.text !== undefined && choice?.text !== null) {
    content = String(choice.text);
  }

  // If content is empty string, treat as no content (model returned empty response)
  if (content !== null && content.trim().length === 0) {
    content = null;
  }

  // Estimate tokens from usage if available, else from content length
  const usage = data?.usage as Record<string, unknown> | undefined;
  const tokensOut = usage
    ? ((usage?.completion_tokens as number) ?? Math.ceil((content?.length ?? 0) / 4))
    : Math.ceil((content?.length ?? 0) / 4);

  return { content, tokensOut };
}

/**
 * Estimate quality of a response based on length and content heuristics.
 *
 * Scoring factors:
 * - Non-empty content: +0.3
 * - Content length >= 50 chars (meaningful): +0.2
 * - Contains code-like content (backticks, function, etc.): +0.2
 * - Contains reasoning (explanation, because, etc.): +0.2
 * - No error/gibberish indicators: +0.1
 */
function estimateQuality(responseText: string): number {
  if (!responseText || responseText.trim().length === 0) return 0;

  let score = 0;
  const text = responseText.trim();

  // Non-empty content
  if (text.length > 0) score += 0.3;

  // Meaningful length
  if (text.length >= 50) score += 0.2;
  else if (text.length >= 20) score += 0.1;

  // Contains code (likely a coding response)
  if (text.includes('```') || text.includes('function') || text.includes('const ') || text.includes('=>')) {
    score += 0.2;
  }

  // Contains reasoning
  if (
    text.includes('because') ||
    text.includes('therefore') ||
    text.includes('explanation') ||
    text.includes('first') ||
    text.includes('then') ||
    text.includes('algorithm')
  ) {
    score += 0.2;
  }

  // No gibberish
  if (text.length > 20 && !/^[A-Z\s]+$/.test(text) && !/\/(?:\\\\|){20,}/.test(text)) {
    score += 0.1;
  }

  return Math.min(score, 1.0);
}

/**
 * Compute composite score — combines quality + speed.
 *
 * Formula:
 *   quality × 0.85 + speedScore × 0.15
 *   speedScore = log10(tok/s + 1) / 2  → log scale, does not penalize slow models harshly
 *   - 1 tok/s  → 0.15
 *   - 10 tok/s → 0.52
 *   - 100+     → 1.0
 */
function computeCompositeScore(
  _ttftMs: number,
  _totalMs: number,
  qualityScore: number,
  _maxLatencyMs: number,
  tokensPerSec: number,
): number {
  // Speed score: log scale so slow models (6 tok/s) are not penalized too harshly
  const speedScore = Math.min(1, Math.log10(Math.max(tokensPerSec, 0.1) + 1) / 2);
  // Quality accounts for 85%, speed 15%
  return qualityScore * 0.85 + speedScore * 0.15;
}

/**
 * Probe a single LLM endpoint.
 *
 * Sends the test prompt, measures timing, and returns a structured result.
 */
export async function probeLlmEndpoint(
  entry: LlmEntry,
  testPrompt: string,
  maxLatencyMs: number,
  signal?: AbortSignal,
): Promise<LlmProbeResult> {
  const t0 = performance.now();
  const result: LlmProbeResult = {
    entry,
    success: false,
    ttftMs: -1,
    totalMs: 0,
    tokensOut: 0,
    tokensPerSec: 0,
    responseText: '',
    responseLength: 0,
    qualityScore: 0,
    compositeScore: 0,
  };

  // Pre-check: skip immediately if auth is required but no credential available
  if (entry.auth.method !== 'none') {
    const cred = await getCredentials(entry.auth.source);
    if (!cred) {
      result.error = `Skipped — API key not configured (source: ${entry.auth.source})`;
      result.totalMs = performance.now() - t0;
      return result;
    }
  }

  // Build headers
  let headers: Record<string, string>;
  try {
    headers = await resolveAuthHeaders(entry);
  } catch (err) {
    result.error = `Auth resolution failed: ${err instanceof Error ? err.message : String(err)}`;
    result.totalMs = performance.now() - t0;
    return result;
  }

  // Build request
  const body = JSON.stringify({
    model: entry.modelName,
    messages: [
      { role: 'user', content: testPrompt },
    ],
    max_tokens: 256,
    temperature: 0.7,
    stream: false, // non-streaming for consistent measurement
  });

  // Handle query-param auth: append credential to URL
  let requestUrl = entry.baseUrl;
  if (entry.auth.method === 'query-param') {
    const paramName = entry.auth.headerName ?? 'key';
    const credential = await getCredentials(entry.auth.source);
    if (credential) {
      const separator = requestUrl.includes('?') ? '&' : '?';
      requestUrl = `${requestUrl}${separator}${paramName}=${encodeURIComponent(credential)}`;
    }
  }

  // ── Per-probe timeout: precisely honor maxLatencyMs ──
  // If the model responds slower than this threshold → abort immediately, skip to the next model
  // Timeout = maxLatencyMs (setting), minimum 3s, maximum 30s
  const probeTimeoutMs = Math.min(Math.max(maxLatencyMs, 3_000), 30_000);

  // Use AbortController + setTimeout to abort only the fetch request (connection + headers),
  // without affecting the subsequent reading of the response body.
  // Reason: AbortSignal.timeout() aborts both the request and body reading, causing the error
  // "Failed to read response body: The operation was aborted" for slow model responses.
  const probeController = new AbortController();
  const probeTimeoutId = setTimeout(() => probeController.abort(), probeTimeoutMs);

  // Send request
  let response: Response;
  try {
    const fetchPromise = fetch(requestUrl, {
      method: 'POST',
      headers,
      body,
      signal: probeController.signal,
    });
    response = await fetchPromise;
  } catch (err) {
    clearTimeout(probeTimeoutId);
    // Per-probe timeout: controller abort makes fetch throw AbortError
    if (err instanceof Error && err.name === 'AbortError') {
      if (signal?.aborted) {
        // Scan-level cancel — by the user or scan timeout
        const abortErr = new Error('Scan cancelled by user');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      // Per-probe timeout: fetch was aborted because it exceeded the time limit
      result.error = `⏱ Timeout after ${(probeTimeoutMs / 1000).toFixed(1)}s`;
      result.totalMs = performance.now() - t0;
      return result;
    }
    // Network error (DNS, connection refused, etc.)
    result.error = `Request failed: ${err instanceof Error ? err.message : String(err)}`;
    result.totalMs = performance.now() - t0;
    return result;
  } finally {
    // Clear the timeout as soon as response headers arrive — don't let the timeout abort body reading
    clearTimeout(probeTimeoutId);
  }

  result.httpStatus = response.status;

  if (!response.ok) {
    if (response.status === 0 && signal?.aborted) {
      const abortErr = new Error('Scan cancelled by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    let msg = `HTTP ${response.status}`;
    try {
      const bodyText = await response.text();
      const parsed = JSON.parse(bodyText) as Record<string, unknown>;
      const errorObj = parsed?.error as Record<string, unknown> | undefined;
      msg += ': ' + (errorObj?.message ?? bodyText.slice(0, 200));
    } catch {
      msg += `: ${response.statusText}`;
    }
    result.error = msg;
    result.totalMs = performance.now() - t0;
    return result;
  }

  // Parse response
  let bodyText: string;
  try {
    bodyText = await response.text();
    if (signal?.aborted) {
      const abortErr = new Error('Scan cancelled by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    result.error = `Failed to read response body: ${err instanceof Error ? err.message : String(err)}`;
    result.totalMs = performance.now() - t0;
    return result;
  }

  const tParse = performance.now();

  let parsed: ReturnType<typeof parseResponse>;
  try {
    parsed = parseResponse(JSON.parse(bodyText));
  } catch {
    result.error = `Failed to parse JSON response: ${bodyText.slice(0, 200)}`;
    result.totalMs = tParse - t0;
    return result;
  }

  if (!parsed || !parsed.content) {
    result.error = 'Empty or invalid response (no content)';
    result.totalMs = tParse - t0;
    return result;
  }

  const tEnd = performance.now();

  // Populate result
  result.success = true;
  result.ttftMs = -1; // non-streaming: can't measure TTFT precisely
  result.totalMs = tEnd - t0;
  result.tokensOut = parsed.tokensOut;
  result.tokensPerSec = parsed.tokensOut > 0 && result.totalMs > 0
    ? (parsed.tokensOut / (result.totalMs / 1000))
    : 0;
  result.responseText = parsed.content;
  result.responseLength = parsed.content.length;

  // Heuristic quality from the probe response
  const heuristicQuality = estimateQuality(parsed.content);

  // Enrich with model specs (params, context window, coding benchmarks)
  const { enrichQualityScore } = await import('./models.js');
  result.qualityScore = enrichQualityScore(entry.modelName, heuristicQuality, entry.contextLength);

  result.compositeScore = computeCompositeScore(
    result.ttftMs,
    result.totalMs,
    result.qualityScore,
    maxLatencyMs,
    result.tokensPerSec,
  );

  return result;
}

/**
 * Probe multiple LLM endpoints in parallel (with concurrency limit).
 *
 * @param entries - LLM entries to probe
 * @param testPrompt - Test prompt
 * @param maxLatencyMs - Max acceptable latency
 * @param concurrency - Max concurrent requests (default: 3)
 * @param signal - Optional abort signal
 * @param onProgress - Optional callback: (current, total, entryName) => void
 */
export async function probeMultiple(
  entries: LlmEntry[],
  testPrompt: string,
  maxLatencyMs: number,
  concurrency = 3,
  signal?: AbortSignal,
  onProgress?: (current: number, total: number, entryName: string) => void,
): Promise<LlmProbeResult[]> {
  const results: LlmProbeResult[] = [];
  const queue = [...entries];
  let completed = 0;
  const total = queue.length;

  async function worker(): Promise<void> {
    while (queue.length > 0) {
      const entry = queue.shift()!;
      const idx = completed + 1;
      onProgress?.(idx, total, entry.name);
      const probeResult = await probeLlmEndpoint(entry, testPrompt, maxLatencyMs, signal);
      results.push(probeResult);
      completed++;
    }
  }

  const workers: Promise<void>[] = [];
  const workerCount = Math.min(concurrency, entries.length);
  for (let i = 0; i < workerCount; i++) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return results;
}
