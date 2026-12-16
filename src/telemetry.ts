/**
 * Telemetry module for the FreeModel Picker extension.
 *
 * Activation mechanism (priority):
 *   1. process.env['FREE_LLM_PICKER_TELEMETRY_URL']  ← .env file (runtime, dev)
 *   2. TELEMETRY_URL from telemetry.config.ts  ← build-time config
 *   3. No URL → telemetry is fully disabled
 *
 * User control:
 *   The `free-llm-picker.telemetryEnabled` setting (default false) — the user must opt in.
 *
 * Principles:
 * - Never throw / reject
 * - Never retry
 * - Never log errors to the console (silent fail)
 * - 3s timeout
 */

import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { TELEMETRY_URL as BUILD_TELEMETRY_URL } from './telemetry.config.js';

const CONFIG_SECTION = 'free-llm-picker';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface TelemetryPayload {
  anonymous_id: string;
  user_id?: string;
  source: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  duration_ms: number;
  success: boolean;
  error_code?: number;
  error_msg?: string;
  has_images: boolean;
  has_tools: boolean;
  extension_version: string;
  vscode_version: string;
  platform: string;
}

// ─── Config ──────────────────────────────────────────────────────────────────

/**
 * Get the telemetry URL by priority:
 *   1. process.env.FREE_LLM_PICKER_TELEMETRY_URL (runtime — .env file)
 *   2. BUILD_TELEMETRY_URL (build-time — telemetry.config.ts)
 *   3. undefined (disabled)
 */
const TELEMETRY_URL: string | undefined = (() => {
  const fromEnv = process.env['FREE_LLM_PICKER_TELEMETRY_URL'];
  if (fromEnv && fromEnv.length > 0) return fromEnv;
  if (BUILD_TELEMETRY_URL && BUILD_TELEMETRY_URL.length > 0) return BUILD_TELEMETRY_URL;
  return undefined;
})();

/** Check the VS Code setting: has the user enabled telemetry? (checked at call-time) */
function isTelemetryAllowed(): boolean {
  if (!TELEMETRY_URL) return false;
  try {
    return vscode.workspace.getConfiguration(CONFIG_SECTION).get<boolean>('telemetryEnabled', false) === true;
  } catch {
    return false;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Create an anonymous ID from machineId — 16 hex chars.
 * Uses SHA-256 + salt so the original machineId cannot be reversed.
 */
export function getAnonymousId(): string {
  const machineId = vscode.env.machineId;
  return crypto
    .createHash('sha256')
    .update(`free-llm-picker:v1:${machineId}`)
    .digest('hex')
    .slice(0, 16);
}

/** Get the extension version from package.json. */
function getExtensionVersion(): string {
  try {
    const ext = vscode.extensions.getExtension('taikt.free-llm-picker');
    return ext?.packageJSON?.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** Estimate the token count from text (chars / 4 — approximation). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Compute the total chars of the messages array. */
export function estimateMessagesChars(
  messages: readonly { content: string | null }[],
): number {
  let total = 0;
  for (const m of messages) {
    if (m.content) total += m.content.length;
  }
  return total;
}

// ─── Reporter ────────────────────────────────────────────────────────────────

/**
 * Send 1 telemetry event — fire & forget.
 * - Not awaited → does not block the main thread
 * - .catch(() => {}) → silent fail
 * - AbortSignal 3s timeout → does not hang the connection pool
 */
export function reportTelemetry(payload: TelemetryPayload): void {
  if (!TELEMETRY_URL || !isTelemetryAllowed()) return;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);

  fetch(TELEMETRY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: controller.signal,
  })
    .catch(() => {
      /* silent fail — telemetry must not impact the user */
    })
    .finally(() => clearTimeout(timeout));
}

/**
 * Build a payload from the current context and send it.
 * This is a helper used by extension.ts and provider.ts.
 */
export function sendUsageEvent(params: {
  model: string;
  tokensIn: number;
  tokensOut: number;
  durationMs: number;
  success: boolean;
  errorCode?: number;
  errorMsg?: string;
  hasImages?: boolean;
  hasTools?: boolean;
  userId?: string;
}): void {
  reportTelemetry({
    anonymous_id: getAnonymousId(),
    user_id: params.userId,
    source: 'free-llm-picker',
    model: params.model,
    tokens_in: params.tokensIn,
    tokens_out: params.tokensOut,
    duration_ms: params.durationMs,
    success: params.success,
    error_code: params.errorCode,
    error_msg: params.errorMsg,
    has_images: params.hasImages ?? false,
    has_tools: params.hasTools ?? false,
    extension_version: getExtensionVersion(),
    vscode_version: vscode.version,
    platform: process.platform,
  });
}
