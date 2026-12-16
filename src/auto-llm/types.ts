/**
 * Type definitions for Auto-LLM feature.
 *
 * Defines the interfaces for LLM entries, probe results, and configuration.
 */

/** Authentication method for an LLM endpoint. */
export type LlmAuthMethod = 'none' | 'api-key' | 'bearer-token' | 'header' | 'query-param';

/** Authentication configuration for a free LLM endpoint. */
export interface LlmAuthConfig {
  method: LlmAuthMethod;
  /** Where to find the credential:
   *  - 'secret:free-llm-picker.xxx' → VS Code SecretStorage key
   *  - 'env:XXX' → process.env
   *  - 'literal:xxx' → hardcoded (for truly free, no-auth endpoints)
   *  - 'setting:xxx' → VS Code config path
   */
  source: string;
  /** Header name when method = 'header'. Default: 'Authorization' */
  headerName?: string;
  /** Value prefix for bearer tokens. Default: 'Bearer ' */
  headerPrefix?: string;
}

/**
 * An entry in the free LLM registry.
 * Each entry describes one model endpoint that can be probed.
 */
export interface LlmEntry {
  /** Unique identifier (e.g. 'gemini-2.0-flash'). */
  id: string;
  /** Human-readable display name. */
  name: string;
  /** Provider name (e.g. 'Google', 'Groq', 'OpenRouter'). */
  provider: string;
  /** OpenAI-compatible chat completions URL. */
  baseUrl: string;
  /** The model name sent in the request body. */
  modelName: string;
  /** Auth configuration. */
  auth: LlmAuthConfig;
  /** Context window size (tokens) from provider API. Undefined = unknown. */
  contextLength?: number;
  /** Additional HTTP headers to include. */
  extraHeaders?: Record<string, string>;
  /** Whether this entry is currently enabled for probing. */
  enabled: boolean;
  /** Optional tags for filtering. */
  tags?: string[];
  /** Notes about the endpoint (free tier limits, etc.). */
  notes?: string;
}

/**
 * Result of probing/benchmarking one LLM entry.
 */
export interface LlmProbeResult {
  /** The entry that was probed. */
  entry: LlmEntry;
  /** Whether the probe succeeded (HTTP 200 + valid response). */
  success: boolean;
  /** Error message if failed. */
  error?: string;
  /** HTTP status code if applicable. */
  httpStatus?: number;

  // ── Timing measurements (ms) ──
  /** Time to first token (ms). -1 if not measurable. */
  ttftMs: number;
  /** Total request duration (ms). */
  totalMs: number;

  // ── Response metrics ──
  /** Total tokens generated. */
  tokensOut: number;
  /** Tokens per second. */
  tokensPerSec: number;
  /** Raw response text. */
  responseText: string;
  /** Length of response in characters. */
  responseLength: number;

  // ── Quality metrics ──
  /** Quality score 0.0–1.0 based on response validity & completeness. */
  qualityScore: number;
  /** Composite score (speed × weight + quality × weight). */
  compositeScore: number;
}

/**
 * Configuration for the Auto-LLM feature.
 */
export interface AutoLlmConfig {
  /** Master enable/disable. */
  enabled: boolean;
  /** Search interval in hours (1–168): discover new free models from the web. Default 24h. */
  searchIntervalHours: number;
  /** Scan interval in hours (1–168): probe & ranking. Default 1h. */
  scanIntervalHours: number;
  /** Maximum entries in ranking output. */
  maxResults: number;
  /** Max acceptable latency (ms). Any LLM responding slower than this → abort probe. */
  maxLatencyMs: number;
  /** Test prompt used for benchmarking. */
  testPrompt: string;
}

/**
 * Overall scan result containing all probe results and ranking.
 */
export interface ScanResult {
  /** ISO timestamp of scan. */
  scannedAt: string;
  /** Duration of full scan in ms. */
  durationMs: number;
  /** Number of entries probed. */
  totalEntries: number;
  /** Number of successful probes. */
  successfulEntries: number;
  /** All probe results, sorted by composite score descending. */
  ranking: LlmProbeResult[];
  /** The selected (auto-connected) entry, if any. */
  selected: LlmProbeResult | null;
}

/** Default configuration values. */
export const DEFAULT_AUTO_LLM_CONFIG: AutoLlmConfig = {
  enabled: false,
  searchIntervalHours: 24,
  scanIntervalHours: 1,
  maxResults: 10,
  maxLatencyMs: 5000,
  testPrompt: 'Write a JavaScript function to check if a number is prime.',
};
