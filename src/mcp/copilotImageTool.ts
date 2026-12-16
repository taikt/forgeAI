import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

/**
 * Image Analysis using GitHub Copilot API (OpenAI-compatible, vision-capable models).
 *
 * Flow (same as wiki/llm/providers/copilot_provider.py):
 *  1. Get GitHub OAuth token via VS Code authentication API
 *  2. Exchange → short-lived Copilot API token (~30 min)
 *  3. POST to https://api.individual.githubcopilot.com/chat/completions
 *     with image_url content block (data URL, base64 encoded)
 *
 * Supported models: gpt-5-mini, gpt-5.4-mini
 * Note: GPT-5 models require Copilot Enterprise subscription.
 * Personal/Individual Copilot accounts should use Gemini provider instead.
 * No separate API key required — uses the user's existing GitHub Copilot subscription.
 */

export type CopilotVisionModel = 'gpt-5-mini' | 'gpt-5.4-mini';

export const COPILOT_VISION_MODELS: CopilotVisionModel[] = [
  'gpt-5-mini',
  'gpt-5.4-mini',
];

// ── GitHub / Copilot constants (same as wiki copilot_provider.py) ──────────
const COPILOT_TOKEN_URL = 'https://api.github.com/copilot_internal/v2/token';
const DEFAULT_COPILOT_BASE_URL = 'https://api.individual.githubcopilot.com';
const EDITOR_VERSION = 'vscode/1.96.2';
const USER_AGENT = 'GitHubCopilotChat/0.26.7';
const GITHUB_API_VERSION = '2025-04-01';
const DEFAULT_MAX_TOKENS = 1000;

type Logger = { info: (s: string) => void; warn: (s: string) => void };

// ── Token cache (in-memory, refreshed every ~25 min) ─────────────────────────
let _cachedToken: string | null = null;
let _cachedBaseUrl: string = DEFAULT_COPILOT_BASE_URL;
let _tokenExpiresAtMs: number = 0;

function _parseBaseUrlFromToken(token: string): string {
  const m = token.match(/(?:^|;)\s*proxy-ep=([^;\s]+)/i);
  if (!m) return DEFAULT_COPILOT_BASE_URL;
  let ep = m[1].trim();
  if (!ep.startsWith('http://') && !ep.startsWith('https://')) ep = `https://${ep}`;
  try {
    const u = new URL(ep);
    // Convert proxy.* → api.* (e.g. proxy.business.githubcopilot.com → api.business.githubcopilot.com)
    const host = u.hostname.replace(/^proxy\./i, 'api.');
    return `https://${host}`;
  } catch {
    return DEFAULT_COPILOT_BASE_URL;
  }
}

async function _exchangeForCopilotToken(githubToken: string, log?: Logger): Promise<void> {
  log?.info(`[CopilotImg] Exchanging GitHub token for Copilot API token...`);

  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'api.github.com',
        path: '/copilot_internal/v2/token',
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${githubToken}`,
          'Editor-Version': EDITOR_VERSION,
          'User-Agent': USER_AGENT,
          'X-Github-Api-Version': GITHUB_API_VERSION,
          'Accept': 'application/json',
        },
        timeout: 15000,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
        res.on('end', () => {
          if (!res.statusCode || res.statusCode >= 300) {
            reject(new Error(`Copilot token exchange failed: HTTP ${res.statusCode} - ${data.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch {
            reject(new Error(`Copilot token exchange: invalid JSON: ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Copilot token exchange timed out'));
    });
    req.end();
  });

  const token = result.token as string | undefined;
  if (!token) throw new Error(`Copilot token exchange: missing 'token' in response`);

  const expiresRaw = result.expires_at as number | undefined;
  let expiresAtMs: number;
  if (typeof expiresRaw === 'number' && expiresRaw > 0) {
    expiresAtMs = expiresRaw < 1e11 ? expiresRaw * 1000 : expiresRaw;
  } else {
    expiresAtMs = (Date.now() + 30 * 60 * 1000);
  }

  _cachedToken = token;
  _cachedBaseUrl = _parseBaseUrlFromToken(token);
  _tokenExpiresAtMs = expiresAtMs;

  log?.info(`[CopilotImg] Copilot API token obtained. base_url=${_cachedBaseUrl}`);
}

async function _ensureFreshToken(log?: Logger): Promise<string> {
  const nowMs = Date.now();
  if (_cachedToken && _tokenExpiresAtMs - nowMs > 5 * 60 * 1000) {
    return _cachedToken;
  }

  // Get GitHub OAuth token via VS Code authentication
  let session: vscode.AuthenticationSession | undefined;
  try {
    session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: false });
  } catch {
    // If silent auth fails, try with createIfNone
  }
  if (!session) {
    try {
      session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: true });
    } catch (e) {
      throw new Error(`Cannot get GitHub session for Copilot image analysis: ${String(e)}`);
    }
  }
  if (!session) {
    throw new Error('GitHub authentication required. Please sign in to GitHub in VS Code to use Copilot image analysis.');
  }

  await _exchangeForCopilotToken(session.accessToken, log);
  return _cachedToken!;
}

async function _callCopilotVision(
  base64Data: string,
  mimeType: string,
  prompt: string,
  model: CopilotVisionModel,
  log?: Logger,
): Promise<string> {
  const apiToken = await _ensureFreshToken(log);
  const dataUrl = `data:${mimeType};base64,${base64Data}`;
  const base64Bytes = Math.ceil(base64Data.length * 3 / 4);

  const payload = {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: dataUrl, detail: 'auto' },
          },
        ],
      },
    ],
    max_tokens: DEFAULT_MAX_TOKENS,
    stream: false,
  };

  const bodyStr = JSON.stringify(payload);
  const baseUrl = new URL(_cachedBaseUrl);
  const apiPath = '/chat/completions';

  log?.info(`[CopilotImg] → POST ${_cachedBaseUrl}${apiPath}  model=${model}  mime=${mimeType}  imageBytes≈${base64Bytes}`);
  const t0 = Date.now();

  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const req = https.request(
      {
        hostname: baseUrl.hostname,
        path: apiPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiToken}`,
          'Editor-Version': EDITOR_VERSION,
          'User-Agent': USER_AGENT,
          'Openai-Intent': 'conversation-edits',
          'Content-Length': Buffer.byteLength(bodyStr),
        },
        timeout: 60000,
      },
      (res) => {
        log?.info(`[CopilotImg] ← HTTP ${res.statusCode}  elapsed=${Date.now() - t0}ms`);
        let data = '';
        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
        res.on('end', () => {
          // If token expired (401), invalidate cache so next call re-exchanges
          if (res.statusCode === 401) {
            _cachedToken = null;
            _tokenExpiresAtMs = 0;
            reject(new Error('Copilot API token expired (401). Will retry on next call.'));
            return;
          }
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch {
            reject(new Error(`Copilot API invalid JSON: ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on('error', (err) => {
      log?.warn(`[CopilotImg] ✗ request error after ${Date.now() - t0}ms: ${(err as Error).message}`);
      reject(err);
    });
    req.on('timeout', () => {
      log?.warn(`[CopilotImg] ✗ timed out after ${Date.now() - t0}ms`);
      req.destroy();
      reject(new Error('Copilot API request timed out'));
    });
    req.write(bodyStr);
    req.end();
  });

  // Check for API error
  const error = result.error as Record<string, unknown> | undefined;
  if (error) {
    const msg = `Copilot API error: ${error.message ?? JSON.stringify(error)}`;
    log?.warn(`[CopilotImg] ✗ ${msg}`);
    throw new Error(msg);
  }

  // Extract content
  const choices = result.choices as Array<{ message?: { content?: string | null } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (!content) {
    const detail = JSON.stringify(result).slice(0, 300);
    log?.warn(`[CopilotImg] ✗ no content in response — ${detail}`);
    throw new Error(`No content from Copilot API. Response: ${detail}`);
  }

  log?.info(`[CopilotImg] ✓ done  elapsed=${Date.now() - t0}ms  textLen=${content.length}  model=${model}`);
  return content;
}

// ── Public API ─────────────────────────────────────────────────────────────────

export interface CopilotImageAnalysisInput {
  base64Data: string;
  mimeType: string;
  prompt?: string;
  sourceLabel?: string;
  model?: CopilotVisionModel;
  log?: Logger;
}

export interface CopilotImageAnalysisResult {
  content: string;
  metadata: {
    model: CopilotVisionModel;
    sourceLabel: string;
  };
}

/**
 * Analyze an image using GitHub Copilot vision API.
 * Uses VS Code's built-in GitHub authentication — no extra API key needed.
 */
export async function analyzeImageWithCopilot(
  input: CopilotImageAnalysisInput,
): Promise<CopilotImageAnalysisResult> {
  const {
    base64Data,
    mimeType,
    sourceLabel = 'image',
    model = 'gpt-5-mini',
    log,
    prompt = 'Analyze this image and provide concise, factual visual details. Include any visible text (OCR) and key structural elements.',
  } = input;

  const content = await _callCopilotVision(base64Data, mimeType, prompt, model, log);

  return {
    content,
    metadata: { model, sourceLabel },
  };
}

/** Invalidate the cached Copilot token (e.g. when user switches GitHub account). */
export function invalidateCopilotTokenCache(): void {
  _cachedToken = null;
  _tokenExpiresAtMs = 0;
}
