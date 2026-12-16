import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { AuthManager } from './auth.js';
import { OpenAIClient, ToolCallObject, ChatMessage } from './client.js';
import { CONFIG_SECTION, VENDOR, AUTO_LLM_SELECTED_ID, AUTO_LLM_PREFIX } from './consts.js';
import { GeminiNativeClient } from './gemini-client.js';
import { sendUsageEvent, estimateMessagesChars } from './telemetry.js';
import { convertMessages, compressContext } from './convert.js';
import { ContextManager } from './context/manager.js';
import { getAutoLlmManager } from './auto-llm/manager.js';
import { analyzeImageFromBase64 } from './mcp/imageAnalysisTool.js';
import { analyzeImageWithCopilot, type CopilotVisionModel } from './mcp/copilotImageTool.js';

const FIRST_TOKEN_WARN_MS = 30_000;         // 30s: warn the user if the first token has not arrived
const FIRST_TOKEN_HARD_TIMEOUT_MS = 120_000; // 120s: abort if no token at all (backend truly hung)
const IDLE_TIMEOUT_MS = 120_000;             // 120s: abort if there is silence between tokens (backend choked)
                                             // Raised from 45s → 120s because Qwen 3.5 35B/vLLM has
                                             // processing pauses >45s with a long context or
                                             // between tool call rounds (attention computation).
                                             // TOTAL_TIMEOUT_MS=180s remains the safe hard limit.
const TOTAL_TIMEOUT_MS = 180_000;            // 180s: hard timeout for a long agentic loop

type ImagePayload = {
  mimeType: string;
  base64Data: string;
  byteLength: number;
  source: string;
};

type FilePayload = {
  mimeType: string;
  content: string;
  byteLength: number;
  source: string;
};

function toBase64(data: unknown): string | null {
  if (typeof data === 'string') {
    const m = data.match(/^data:[^;]+;base64,(.+)$/);
    if (m) return m[1];
    // Fallback: already a base64 string (without data URI prefix)
    const normalized = data.trim();
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(normalized) && normalized.length > 24) {
      return normalized.replace(/\s+/g, '');
    }
    return null;
  }

  if (data instanceof Uint8Array) {
    return Buffer.from(data).toString('base64');
  }

  if (data instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(data)).toString('base64');
  }

  return null;
}

function estimateBytesFromBase64(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function extractImagePayloads(
  messages: readonly ChatRequestMessage[],
  log: vscode.LogOutputChannel,
): ImagePayload[] {
  const payloads: ImagePayload[] = [];

  for (let mi = 0; mi < messages.length; mi++) {
    const msg = messages[mi];
    for (let pi = 0; pi < msg.content.length; pi++) {
      const part = msg.content[pi];

      if (part instanceof vscode.LanguageModelDataPart) {
        if (!part.mimeType.startsWith('image/')) {
          continue;
        }

        const b64 = Buffer.from(part.data).toString('base64');
        payloads.push({
          mimeType: part.mimeType,
          base64Data: b64,
          byteLength: part.data.byteLength,
          source: `LanguageModelDataPart[m${mi}p${pi}]`,
        });
        log.info(`[DBG] image part detected via LanguageModelDataPart at m=${mi} p=${pi} mime=${part.mimeType} bytes=${part.data.byteLength}`);
        continue;
      }

      const candidate = part as unknown as { mimeType?: unknown; data?: unknown };
      if (typeof candidate.mimeType !== 'string' || !candidate.mimeType.toLowerCase().startsWith('image/')) {
        continue;
      }

      const base64Data = toBase64(candidate.data);
      if (!base64Data) {
        log.warn(`[DBG] image-like part found but data conversion failed at m=${mi} p=${pi} mime=${candidate.mimeType}`);
        continue;
      }

      const byteLength = estimateBytesFromBase64(base64Data);

      payloads.push({
        mimeType: candidate.mimeType,
        base64Data,
        byteLength,
        source: `unknown-part[m${mi}p${pi}]`,
      });

      log.info(`[DBG] image part detected via fallback parser at m=${mi} p=${pi} mime=${candidate.mimeType} estBytes=${byteLength}`);
    }
  }

  if (payloads.length === 0) {
    log.info('[DBG] no image payload extracted from request');
  }

  return payloads;
}

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
};

/**
 * Scan text in user messages to find image file paths (Windows/Unix).
 * Used when the user types an image path as text instead of attaching a binary.
 */
function extractImagePayloadsFromText(
  messages: readonly ChatRequestMessage[],
  log: vscode.LogOutputChannel,
): ImagePayload[] {
  const payloads: ImagePayload[] = [];
  const seen = new Set<string>();

  // Regex matching Windows (D:\path\file.png) and Unix (/path/file.png)
  const filePathRe = /(?:[A-Za-z]:[\\\/]|\/)[^\s"'<>|*?]+\.(?:png|jpg|jpeg|gif|webp|bmp)/gi;

  for (const msg of messages) {
    for (const part of msg.content) {
      if (!(part instanceof vscode.LanguageModelTextPart)) continue;
      const text = part.value;
      let m: RegExpExecArray | null;
      filePathRe.lastIndex = 0;
      while ((m = filePathRe.exec(text)) !== null) {
        const filePath = m[0].replace(/[\\\/]+$/, ''); // strip trailing slashes
        if (seen.has(filePath)) continue;
        seen.add(filePath);
        if (!fs.existsSync(filePath)) {
          log.warn(`[DBG] image path found in text but file not exists: ${filePath}`);
          continue;
        }
        const ext = path.extname(filePath).slice(1).toLowerCase();
        const mimeType = IMAGE_EXT_MIME[ext] ?? 'image/png';
        try {
          const bytes = fs.readFileSync(filePath);
          const base64Data = bytes.toString('base64');
          log.info(`[DBG] image path detected in text: ${filePath} mime=${mimeType} bytes=${bytes.length}`);
          payloads.push({ mimeType, base64Data, byteLength: bytes.length, source: filePath });
        } catch (e) {
          log.warn(`[DBG] failed to read image file ${filePath}: ${String(e)}`);
        }
      }
    }
  }

  return payloads;
}

/**
 * Scan MCP tool result messages for image payloads (e.g. collab_fetch_image returns ImageContent).
 * VS Code passes MCP ImageContent as LanguageModelDataPart inside LanguageModelToolResultPart.
 * This is separate from extractImagePayloads() which only scans top-level message parts.
 */
function extractImagePayloadsFromToolResults(
  messages: readonly ChatRequestMessage[],
  log: vscode.LogOutputChannel,
): ImagePayload[] {
  const payloads: ImagePayload[] = [];

  for (let mi = 0; mi < messages.length; mi++) {
    const msg = messages[mi];
    for (let pi = 0; pi < msg.content.length; pi++) {
      const part = msg.content[pi];
      if (!(part instanceof vscode.LanguageModelToolResultPart)) continue;

      const callId = part.callId;
      const resultContent = part.content;
      if (!resultContent) continue;

      for (let ri = 0; ri < resultContent.length; ri++) {
        const item = resultContent[ri];

        if (item instanceof vscode.LanguageModelDataPart) {
          if (!item.mimeType.startsWith('image/')) continue;
          const b64 = Buffer.from(item.data).toString('base64');
          payloads.push({
            mimeType: item.mimeType,
            base64Data: b64,
            byteLength: item.data.byteLength,
            source: `ToolResult[m${mi}p${pi}][callId=${callId}]`,
          });
          log.info(`[DBG] image in tool result m=${mi} p=${pi} ri=${ri} callId=${callId} mime=${item.mimeType} bytes=${item.data.byteLength}`);
          continue;
        }

        // Fallback for non-standard image parts
        const candidate = item as unknown as { mimeType?: unknown; data?: unknown };
        if (typeof candidate.mimeType !== 'string' || !candidate.mimeType.toLowerCase().startsWith('image/')) continue;
        const base64Data = toBase64(candidate.data);
        if (!base64Data) {
          log.warn(`[DBG] image-like tool result part found but conversion failed m=${mi} p=${pi} ri=${ri} callId=${callId}`);
          continue;
        }
        payloads.push({
          mimeType: candidate.mimeType,
          base64Data,
          byteLength: estimateBytesFromBase64(base64Data),
          source: `ToolResult-fallback[m${mi}p${pi}][callId=${callId}]`,
        });
        log.info(`[DBG] image in tool result (fallback) m=${mi} p=${pi} ri=${ri} callId=${callId} mime=${candidate.mimeType}`);
      }
    }
  }

  if (payloads.length === 0) {
    log.info('[DBG] no image payloads found in MCP tool results');
  }
  return payloads;
}

// ── File attachment types ──

/**
 * Resolve non-image file attachments in messages IN-PLACE (DeepSeek pattern).
 *
 * Replaces each non-image LanguageModelDataPart with a LanguageModelTextPart
 * containing the decoded UTF-8 content. This ensures:
 * 1. File content reaches convertMessages as normal text
 * 2. No duplication (original DataPart is removed)
 * 3. convertMessages doesn't need a special DataPart handler
 *
 * Skips:
 * - Image parts (handled separately by extractImagePayloads)
 * - stateful_marker / cache_control (Copilot placeholders — handled via text tags)
 * - Binary content (contains null bytes)
 * - Empty content
 */
function resolveFileParts(
  messages: readonly ChatRequestMessage[],
  log: vscode.LogOutputChannel,
): ChatRequestMessage[] {
  const result: ChatRequestMessage[] = [];

  for (let mi = 0; mi < messages.length; mi++) {
    const msg = messages[mi];
    const newContent: vscode.LanguageModelInputPart[] = [];
    let changed = false;

    for (let pi = 0; pi < msg.content.length; pi++) {
      const part = msg.content[pi];

      // Push non-DataPart or image DataPart through as-is
      if (!(part instanceof vscode.LanguageModelDataPart) || part.mimeType.startsWith('image/')) {
        newContent.push(part as vscode.LanguageModelInputPart);
        continue;
      }

      // Skip stateful_marker / cache_control — Copilot placeholders
      if (part.mimeType === 'stateful_marker' || part.mimeType === 'cache_control') {
        log.info(`[DBG] file part m=${mi} p=${pi} mime=${part.mimeType} → skipped (placeholder, handled via text extraction)`);
        // Don't add to newContent — remove the placeholder
        changed = true;
        continue;
      }

      try {
        const text = Buffer.from(part.data).toString('utf-8');

        if (text.includes('\x00')) {
          log.info(`[DBG] file part m=${mi} p=${pi} mime=${part.mimeType} → skipped (binary content)`);
          newContent.push(part);
          continue;
        }

        if (!text.trim()) {
          log.info(`[DBG] file part m=${mi} p=${pi} mime=${part.mimeType} → skipped (empty)`);
          newContent.push(part);
          continue;
        }

        log.info(`[DBG] file part resolved m=${mi} p=${pi} mime=${part.mimeType} bytes=${part.data.byteLength} chars=${text.length}`);
        newContent.push(new vscode.LanguageModelTextPart(`\n\n[Attached file — ${part.mimeType}]\n\`\`\`\n${text}\n\`\`\`\n`));
        changed = true;
      } catch (e) {
        log.warn(`[DBG] file part decode failed m=${mi} p=${pi} mime=${part.mimeType}: ${String(e)}`);
        newContent.push(part);
      }
    }

    if (changed) {
      result.push({ role: msg.role, content: newContent } as unknown as ChatRequestMessage);
    } else {
      result.push(msg);
    }
  }

  return result;
}

/**
 * Scan text in user messages to find file paths from <attachment> tags.
 *
 * Copilot sends file attachments in a stateful form — the extension only receives a marker
 * (stateful_marker/cache_control with the content "ephemeral"), without the actual content.
 * However, filePath still appears in the message text in the form:
 *   <attachment id="file.py" isSummarized="true" filePath="D:\path\to\file.py">
 *
 * This function parses those tags, reads the file from disk and injects its content into the context.
 *
 * Scans <attachment> tags in both <userRequest> AND <attachments> blocks.
 * Copilot may put filePath in:
 *   - <userRequest> block (old format)
 *   - <attachments> block (new format, separated from the user request)
 *
 * Do NOT scan the entire message text — limit to the 2 blocks above to avoid
 * reading files that Copilot injects automatically (workspace context, instructions, etc.).
 */
function extractFilePayloadsFromText(
  messages: readonly ChatRequestMessage[],
  log: vscode.LogOutputChannel,
): FilePayload[] {
  const payloads: FilePayload[] = [];
  const seen = new Set<string>();

  const tryAdd = (p: string): string | null => {
    const norm = path.resolve(p);
    if (seen.has(norm)) return null;
    seen.add(norm);
    return norm;
  };

  // Regex match <attachment ... filePath="xxx" ...>
  const attachmentFilePathRe = /filePath\s*=\s*"([^"]+)"/gi;

  for (const msg of messages) {
    for (const part of msg.content) {
      if (!(part instanceof vscode.LanguageModelTextPart)) continue;
      const text = part.value;

      // Step 1: Collect every region that needs filePath scanning
      // Copilot places <attachment filePath="..."> in 2 locations:
      //   a) Inside <userRequest> (old format)
      //   b) Inside the <attachments> block (new format)
      const searchTargets: string[] = [];

      const userRequestMatch = text.match(/<userRequest>([\s\S]*?)<\/userRequest>/);
      if (userRequestMatch) {
        searchTargets.push(userRequestMatch[1]);
      }

      const attachmentsMatch = text.match(/<attachments>([\s\S]*?)<\/attachments>/);
      if (attachmentsMatch) {
        searchTargets.push(attachmentsMatch[1]);
      }

      if (searchTargets.length === 0) {
        // No <userRequest> or <attachments>: a context-only message injected automatically by Copilot.
        continue;
      }

      // Strategy 1: Parse <attachment> tags in all search targets
      let m: RegExpExecArray | null;
      const combinedTarget = searchTargets.join('\n');
      attachmentFilePathRe.lastIndex = 0;
      while ((m = attachmentFilePathRe.exec(combinedTarget)) !== null) {
        const filePath = m[1].trim();
        const resolved = tryAdd(filePath);
        if (!resolved) continue;

        if (!fs.existsSync(resolved)) {
          log.warn(`[DBG] attachment filePath found but file not exists: ${resolved}`);
          continue;
        }

        const stat = fs.statSync(resolved);
        if (!stat.isFile()) {
          log.warn(`[DBG] attachment filePath is not a regular file: ${resolved}`);
          continue;
        }

        const ext = path.extname(resolved).slice(1).toLowerCase();
        const mimeType = ext ? `text/${ext}` : 'text/plain';

        try {
          const content = fs.readFileSync(resolved, 'utf-8');
          if (!content.trim()) {
            log.info(`[DBG] attachment file is empty: ${resolved}`);
            continue;
          }
          log.info(`[DBG] attachment file read from disk: ${resolved} mime=${mimeType} bytes=${stat.size} chars=${content.length}`);
          payloads.push({ mimeType, content, byteLength: stat.size, source: resolved });
        } catch (e) {
          log.warn(`[DBG] failed to read attachment file ${resolved}: ${String(e)}`);
        }
      }
    }
  }

  if (payloads.length > 0) {
    log.info(`[DBG] extracted ${payloads.length} file(s) from text paths`);
  }

  return payloads;
}

interface ImageAnalysisConfig {
  provider: 'gemini' | 'copilot';
  geminiApiKey?: string;
  geminiModel?: string;
  copilotModel?: CopilotVisionModel;
}

async function buildImageAnalysisContext(
  images: ImagePayload[],
  log: vscode.LogOutputChannel,
  config: ImageAnalysisConfig,
): Promise<string> {
  const blocks: string[] = [];

  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    const idx = i + 1;
    log.info(`[DBG] analyzing image ${idx} with provider=${config.provider} source=${image.source} mime=${image.mimeType} bytes=${image.byteLength}`);
    try {
      let analysisContent: string;
      if (config.provider === 'copilot') {
        const analysis = await analyzeImageWithCopilot({
          base64Data: image.base64Data,
          mimeType: image.mimeType,
          sourceLabel: `copilot-image-${idx}`,
          prompt: 'Analyze this image and provide concise, factual visual details. Include any visible text (OCR) and key structural elements.',
          model: config.copilotModel,
          log,
        });
        analysisContent = analysis.content;
      } else {
        // Gemini
        const analysis = await analyzeImageFromBase64({
          base64Data: image.base64Data,
          mimeType: image.mimeType,
          sourceLabel: `copilot-image-${idx}`,
          prompt: 'Analyze this image and provide concise, factual visual details. Include any visible text (OCR) and key structural elements.',
          geminiApiKey: config.geminiApiKey,
          geminiModel: config.geminiModel,
          log,
        });
        analysisContent = analysis.content;
      }
      log.info(`[DBG] image ${idx} analyzed OK provider=${config.provider}`);
      blocks.push(`[Image ${idx} - ${image.mimeType}]\n${analysisContent}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log.warn(`[DBG] image analysis failed for image ${idx}: ${msg}`);
      blocks.push(`[Image ${idx} - ${image.mimeType}] analysis failed: ${msg}`);
    }
  }

  return blocks.join('\n\n');
}

// Alias for a long type name
type ChatRequestMessage = vscode.LanguageModelChatRequestMessage;

/**
 * Extract the actual user query from the LAST User-role message.
 *
 * VS Code sends two kinds of calls:
 *   1. Init call: msgs=[system, user(context-only)] — workspace/memory injected before user types
 *   2. Query call: msgs=[system, user(context+query)] or msgs=[sys,ctx,asst,...,user(ctx+query)]
 *
 * Strategy (scan backwards, User-role messages only):
 *   1. Look for <userRequest>...</userRequest> tag (injected by Copilot 0.47+)
 *   2. Fallback: strip all XML metadata blocks; remainder is the plain-text query
 *
 * Only User-role messages are checked — System (role=3) / Assistant messages are skipped.
 */
function extractUserQuery(
  messages: readonly ChatRequestMessage[],
  log?: { info: (s: string) => void },
): string {
  const userRole = vscode.LanguageModelChatMessageRole.User as unknown as number;
  if (false) log?.info(`[DBG] extractUserQuery: scanning ${messages.length} msgs (User role = ${userRole})`);

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const roleNum = msg.role as unknown as number;

    // ONLY check User-role messages — skip System (3) and Assistant (2)
    if (roleNum !== userRole) {
      if (false) log?.info(`[DBG] extractUserQuery: msg[${i}] role=${roleNum} → skip (not User)`);
      continue;
    }

    // Concatenate all text parts
    let text = '';
    for (const part of msg.content) {
      if (part instanceof vscode.LanguageModelTextPart) text += part.value;
    }

    if (false) log?.info(`[DBG] extractUserQuery: msg[${i}] role=${roleNum} textLen=${text.length} hasUserReqTag=${text.includes('<userRequest>')}`);

    if (text.length < 10) {
      if (false) log?.info(`[DBG] extractUserQuery: msg[${i}] too short, continue`);
      continue;
    }

    if (false) log?.info(`[DBG] extractUserQuery: msg[${i}] tail=${JSON.stringify(text.slice(-300))}`);

    // --- Strategy 1: <userRequest> tag (injected by Copilot 0.47+) ---
    const tagOpen = '<userRequest>';
    const tagClose = '</userRequest>';
    const startIdx = text.indexOf(tagOpen);
    if (startIdx !== -1) {
      const endIdx = text.indexOf(tagClose, startIdx + tagOpen.length);
      if (endIdx !== -1) {
        const query = text.slice(startIdx + tagOpen.length, endIdx).trim();
        log?.info(`[DBG] extractUserQuery: <userRequest> found, query=${JSON.stringify(query.slice(0, 150))}`);
        if (query) return query;
        log?.info('[DBG] extractUserQuery: <userRequest> empty');
      }
    }

    // --- Strategy 2: strip XML metadata blocks → remainder is query ---
    const stripped = text.length < 200_000
      ? text.replace(/<([a-zA-Z_][a-zA-Z0-9_]*)>[\s\S]*?<\/\1>/g, '').trim()
      : '';
    if (false) log?.info(`[DBG] extractUserQuery: stripped len=${stripped.length} sample=${JSON.stringify(stripped.slice(0, 200))}`);
    if (stripped) return stripped;

    if (false) log?.info(`[DBG] extractUserQuery: msg[${i}] context-only (no query), continue scanning`);
  }

  log?.info('[DBG] extractUserQuery: no user query found → init message');
  return '';
}
type ProvideOptions = vscode.ProvideLanguageModelChatResponseOptions;
type ResponsePart = vscode.LanguageModelResponsePart;
type PrepareOptions = vscode.PrepareLanguageModelChatModelOptions;

/**
 * FreeModel Picker Chat Provider — implements vscode.LanguageModelChatProvider
 * so that FreeModel Picker models appear in the Copilot Chat model picker.
 * Uses Auto-LLM to dynamically find and connect to the best free LLM.
 */
export class FreeModelPickerChatProvider implements vscode.LanguageModelChatProvider {
  readonly authManager: AuthManager;
  readonly contextManager: ContextManager;
  private isActive = true;

  readonly onDidChangeLanguageModelChatInformation: vscode.Event<void>;
  private readonly _changeEmitter = new vscode.EventEmitter<void>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: vscode.LogOutputChannel,
    contextManager?: ContextManager,
  ) {
    this.authManager = new AuthManager(context);
    this.contextManager = contextManager ?? new ContextManager(context, log);
    this.onDidChangeLanguageModelChatInformation = this._changeEmitter.event;

    context.subscriptions.push(
      this._changeEmitter,
      // Refresh when the config changes
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${CONFIG_SECTION}.autoLlm.searchIntervalHours`)) {
          this._changeEmitter.fire();
        }
      }),
      // SecretStorage changed
      context.secrets.onDidChange((e) => {
        if (e.key === `${CONFIG_SECTION}.geminiApiKey`) {
          this._changeEmitter.fire();
        }
      }),
    );
  }

  /**
   * Get the last User message with real content from the messages array.
   * Only this message is processed to avoid scanning the entire conversation history.
   */
  private _getCurrentUserMessage(messages: readonly ChatRequestMessage[]): ChatRequestMessage | null {
    const userRole = vscode.LanguageModelChatMessageRole.User as unknown as number;
    
    // Iterate from the end backwards to find a User message with content
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      const roleNum = msg.role as unknown as number;
      
      if (roleNum !== userRole) continue;
      
      // Check whether the message actually has content
      let hasContent = false;
      for (const part of msg.content) {
        if (part instanceof vscode.LanguageModelTextPart && part.value.trim()) {
          hasContent = true;
          break;
        }
        if (part instanceof vscode.LanguageModelDataPart) {
          hasContent = true;
          break;
        }
      }
      
      if (hasContent) {
        this.log.info(`[DBG] _getCurrentUserMessage: found at index=${i}`);
        return msg;
      }
    }
    
    this.log.info('[DBG] _getCurrentUserMessage: no suitable user message found');
    return null;
  }

  // ---- Public commands ----

  async prepareForDeactivate(): Promise<void> {
    this.isActive = false;
    this._changeEmitter.fire();
    try {
      await vscode.lm.selectChatModels({ vendor: VENDOR });
    } catch { /* ignore */ }
  }

  refreshModelPicker(): void {
    this._changeEmitter.fire();
  }

  // ---- LanguageModelChatProvider interface ----

  async provideLanguageModelChatInformation(
    _options: PrepareOptions,
    _token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelChatInformation[]> {
    if (!this.isActive) return [];

    // ── Auto-LLM: show all ranked models in the picker ──
    //   ├── auto-llm ✨           (auto-selects #1)
    //   ├── 🥇 Model A           (each specific model, with ranking)
    //   ├── 🥈 Model B
    //   ├── 🥉 Model C
    //   └── #4 Model D
    const modelList: vscode.LanguageModelChatInformation[] = [];

    const autoLlmEnabled = true;
    if (autoLlmEnabled) {
      const allProviders = this.context.globalState.get<Array<{
        id: string; name: string; provider: string;
        baseUrl: string; modelName: string; authSource: string; score: number;
      }>>('free-llm-picker.autoLlm.allProviders', []);

      if (allProviders && allProviders.length > 0) {
        this.log.info(`[DBG] Auto-LLM: adding ${allProviders.length} ranked models to picker`);

        // 1. Auto-select model (top-ranked, default)
        const top = allProviders[0];
        modelList.push({
          id: AUTO_LLM_SELECTED_ID,
          vendor: VENDOR,
          name: `auto-llm ✨`,
          family: VENDOR,
          version: '1.0',
          detail: `🏆 Auto-selects best model • Currently: ${top.name} (${top.provider}) • score: ${top.score.toFixed(4)}`,
          tooltip: `auto-llm — automatically picks the best free model available right now`,
          maxInputTokens: 64000,
          maxOutputTokens: 8192,
          isUserSelectable: true,
          capabilities: { toolCalling: true, imageInput: true },
        } as any);

        // 2. Individual ranked models
        for (const p of allProviders) {
          const rank = allProviders.indexOf(p) + 1;
          const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
          const shortName = p.name.length > 20 ? p.name.slice(0, 20) + '…' : p.name;
          modelList.push({
            id: `${AUTO_LLM_PREFIX}${p.id}`,
            vendor: VENDOR,
            name: `${medal} ${shortName}`,
            family: VENDOR,
            version: '1.0',
            detail: `${p.provider} • ${p.modelName} • score: ${p.score.toFixed(4)} • ${rank === 1 ? '🏆 Best' : `${'⚡'.repeat(Math.max(1, 5 - rank))} ${rank === 2 ? 'Fast' : rank === 3 ? 'Balanced' : 'Quality'}`}`,
            tooltip: `${p.name} — ${rank}/${allProviders.length} • score: ${p.score.toFixed(4)}`,
            maxInputTokens: 64000,
            maxOutputTokens: 8192,
            isUserSelectable: true,
            capabilities: { toolCalling: true, imageInput: true },
          } as any);
        }
      } else {
        // Auto-LLM enabled but no scan results yet
        this.log.info('[DBG] Auto-LLM: enabled but no scan results yet');
        modelList.push({
          id: AUTO_LLM_SELECTED_ID,
          vendor: VENDOR,
          name: 'auto-llm ⏳',
          family: VENDOR,
          version: '1.0',
          detail: 'Scanning... run "FreeModel Picker: Scan & Rank Free LLMs" to find the best model',
          tooltip: 'Auto-LLM — run manual scan to start',
          maxInputTokens: 64000,
          maxOutputTokens: 8192,
          capabilities: { toolCalling: true, imageInput: true },
        } as any);
      }
    }

    this.log.info(`[DBG] Available models: ${modelList.length} auto-llm models`);
    return modelList as unknown as vscode.LanguageModelChatInformation[];
  }

  async provideLanguageModelChatResponse(
    modelInfo: vscode.LanguageModelChatInformation,
    messages: readonly ChatRequestMessage[],
    options: ProvideOptions,
    progress: vscode.Progress<ResponsePart>,
    token: vscode.CancellationToken,
  ): Promise<void> {
    this.log.info(`[DBG] provideLanguageModelChatResponse  model=${modelInfo.id}  msgs=${messages.length}  tools=${options.tools?.length ?? 0}`);

    // If the request was already cancelled by VS Code (concurrent call), return immediately
    if (token.isCancellationRequested) {
      this.log.warn(`[DBG] Request cancelled before processing — ${modelInfo.id}`);
      return;
    }
    const optionsAny = options as unknown as Record<string, unknown>;
    const justification = typeof optionsAny['justification'] === 'string' ? optionsAny['justification'] : null;
    if (false) {
      this.log.info(`[DBG] options keys: ${Object.keys(optionsAny).join(', ')}`);
      // Dump ALL non-tools options to find where VS Code puts the user query
      for (const [k, v] of Object.entries(optionsAny)) {
        if (k === 'tools') continue;
        try {
          const s = JSON.stringify(v);
          this.log.info(`[DBG] options.${k} = ${s?.slice(0, 600) ?? 'undefined'}`);
        } catch {
          this.log.info(`[DBG] options.${k} = [non-serializable: ${typeof v}]`);
        }
      }
    }

    // Log tool names to detect copilot_activate_ preflight tools
    const toolNames = options.tools?.map(t => t.name) ?? [];
    const activateTools = toolNames.filter(n => n.startsWith('copilot_activate_'));
    if (false) {
      this.log.info(`[DBG] tools: total=${toolNames.length} activate=${activateTools.length} activate_names=${JSON.stringify(activateTools)}`);
      this.log.info(`[DBG] first 10 tools: ${JSON.stringify(toolNames.slice(0, 10))}`);
    }
    // Always log ALL tool names for debugging file tool availability
    this.log.info(`[DBG] ALL TOOL NAMES (${toolNames.length}): ${JSON.stringify(toolNames)}`);
    // Log first 3 tool full definitions to see their schemas
    const toolDefs = options.tools?.slice(0, 3).map(t => ({ name: t.name, hasSchema: !!t.inputSchema })) ?? [];
    this.log.info(`[DBG] SAMPLE TOOL DEFS: ${JSON.stringify(toolDefs)}`);

    // Detect model type early
    const isAutoLlmExplicit = modelInfo.id.startsWith(AUTO_LLM_PREFIX) || modelInfo.id === AUTO_LLM_SELECTED_ID;

    // PREFLIGHT: VS Code agent mode sends context-only messages first and expects
    // tool calls for copilot_activate_X tools. Only after that does VS Code send
    // the real user query. Respond to preflight by activating all requested tools.
    if (activateTools.length > 0) {
      this.log.info(`[DBG] PREFLIGHT: responding with ${activateTools.length} activate tool calls`);
      const crypto = await import('crypto');
      for (const toolName of activateTools) {
        const hash = crypto.createHash('sha256').update(toolName).digest('hex').slice(0, 32);
        const callId = `copilot_activate_1_${hash}`;
        progress.report(new vscode.LanguageModelToolCallPart(callId, toolName, {}));
      }
      return;
    }

    let apiModelName = '';
    // The client may be an OpenAIClient (OpenRouter/Groq) or a GeminiNativeClient (Google)
    let client: OpenAIClient | GeminiNativeClient | undefined;

    // ── Helper: build client from a provider info object ──
    const buildClientFromProvider = async (provider: {
      id: string; name: string; provider: string;
      baseUrl: string; modelName: string; authSource: string;
    }): Promise<OpenAIClient | GeminiNativeClient | undefined> => {
      const { getCredentials } = await import('./auto-llm/secrets.js');
      const credential = await getCredentials(provider.authSource);
      if (!credential && provider.authSource !== 'literal:') {
        this.log.warn(`[DBG] Auto-LLM: no credentials for ${provider.name}`);
        return undefined;
      }

      // Gemini → use the native client to support tool calling (thought_signature)
      if (provider.provider === 'Google') {
        this.log.info(`[DBG] Using GeminiNativeClient for ${provider.name}`);
        return new GeminiNativeClient(credential ?? '', this.log);
      }

      // Other providers → OpenAIClient (OpenAI-compatible)
      const requestHeaders: Record<string, string> = { 'X-Model': provider.modelName };
      if (provider.provider === 'OpenRouter') {
        requestHeaders['HTTP-Referer'] = 'https://github.com/taikt/free-llm-picker';
        requestHeaders['X-Title'] = 'FreeModel Picker Auto-LLM';
      }
      let baseUrl = provider.baseUrl.replace(/\/chat\/completions\/?$/, '').replace(/\/$/, '');
      let apiKeyForClient = credential ?? '';
      const { getEntryById } = await import('./auto-llm/registry.js');
      const llmEntry = getEntryById(provider.id);
      if (llmEntry?.auth.method === 'query-param') {
        const separator = baseUrl.includes('?') ? '&' : '?';
        baseUrl = `${baseUrl}${separator}key=${encodeURIComponent(apiKeyForClient)}`;
        apiKeyForClient = '';
      }
      return new OpenAIClient(baseUrl, apiKeyForClient, requestHeaders, this.log);
    };

    // ── Look up a provider from the stored allProviders array ──
    const findProviderById = (entryId: string): typeof allProviders[0] | undefined => {
      const allProviders = this.context.globalState.get<Array<{
        id: string; name: string; provider: string;
        baseUrl: string; modelName: string; authSource: string; score: number;
      }>>('free-llm-picker.autoLlm.allProviders', []);
      return allProviders.find(p => p.id === entryId);
    };

    // ── Route: User explicitly picked an auto-LLM model from the picker ──
    if (isAutoLlmExplicit) {
      // Extract entry ID from model ID: "auto-llm.groq-llama-3.3-70b" → "groq-llama-3.3-70b"
      const entryId = modelInfo.id.startsWith(AUTO_LLM_PREFIX)
        ? modelInfo.id.slice(AUTO_LLM_PREFIX.length)
        : null;

      if (entryId) {
        // User picked a specific ranked model
        const provider = findProviderById(entryId);
        if (provider) {
          this.log.info(`[DBG] Auto-LLM: routing to ${provider.name}`);
          client = await buildClientFromProvider(provider);
          if (client) {
            apiModelName = provider.modelName;
            this.log.info(`[DBG] Auto-LLM client OK: ${provider.baseUrl} model=${apiModelName}`);
          }
        } else {
          this.log.warn(`[DBG] Auto-LLM: provider not found for entryId=${entryId}, falling back to top`);
        }
      }

      // Fallback: if no specific model found, use the top-ranked one
      if (!client) {
        const topProvider = this.context.globalState.get<{
          id: string; name: string; provider: string;
          baseUrl: string; modelName: string; authSource: string;
        } | null>('free-llm-picker.autoLlm.selectedProvider', null);

        if (topProvider) {
          this.log.info(`[DBG] Auto-LLM: falling back to top-ranked: ${topProvider.name}`);
          client = await buildClientFromProvider(topProvider);
          if (client) {
            apiModelName = topProvider.modelName;
          }
        }
      }

      if (!client) {
        throw new Error('Auto-LLM: No LLM available. Run "FreeModel Picker: Scan & Rank Free LLMs" first.');
      }
    }

    const maxTokens = 8192;

    // If justification exists, inject it as the last user message (wrapped in <userRequest> tags).
    // For fresh conversations (msgs=2), VS Code does NOT include the user query in the messages array —
    // it passes the query via options.justification instead.
    let effectiveMessages: readonly ChatRequestMessage[] = messages;
    if (justification) {
      const hasUserRequest = messages.some((m) => {
        if (m.role !== vscode.LanguageModelChatMessageRole.User) return false;
        for (const part of m.content) {
          if (part instanceof vscode.LanguageModelTextPart && part.value.includes('<userRequest>')) return true;
        }
        return false;
      });
      if (!hasUserRequest) {
        this.log.info(`[DBG] No <userRequest> in messages — injecting justification as user query`);
        const injectedMsg = vscode.LanguageModelChatMessage.User(
          `<userRequest>\n${justification}\n</userRequest>`
        ) as unknown as ChatRequestMessage;
        effectiveMessages = [...messages, injectedMsg];
      }
    }

    // Only process the current message (the last User message with content)
    const currentMessage = this._getCurrentUserMessage(effectiveMessages);
    const messagesToProcess = currentMessage ? [currentMessage] : [];

    const imagePayloads = extractImagePayloads(messagesToProcess, this.log);
    const textImagePayloads = extractImagePayloadsFromText(messagesToProcess, this.log);
    if (textImagePayloads.length > 0) {
      this.log.info(`[DBG] found ${textImagePayloads.length} image(s) from file path(s) in text`);
      imagePayloads.push(...textImagePayloads);
    }
    if (imagePayloads.length > 0) {
      this.log.info(`[DBG] total extracted image payloads=${imagePayloads.length}`);
      const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
      const imageProvider = cfg.get<string>('imageAnalysisProvider', 'copilot') as 'gemini' | 'copilot';
      const copilotModel = cfg.get<CopilotVisionModel>('copilotImageModel', 'gpt-5-mini');
      const geminiModel = cfg.get<string>('geminiImageModel', 'gemini-2.0-flash');
      this.log.info(`[DBG] imageAnalysisProvider=${imageProvider} copilotModel=${copilotModel} geminiModel=${geminiModel}`);

      // Always analyze all images on every request (no caching)
      let imageContext = '';
      if (imageProvider === 'copilot') {
        this.log.info(`[DBG] Starting Copilot vision image analysis model=${copilotModel} (${imagePayloads.length} image(s))`);
        try {
          imageContext = await buildImageAnalysisContext(imagePayloads, this.log, {
            provider: 'copilot',
            copilotModel,
          });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.log.warn(`[DBG] Copilot vision failed: ${errMsg}`);
          imageContext = `[Image analysis failed: ${errMsg}]`;
        }
      } else {
        const geminiApiKey = await this.authManager.getGeminiApiKey();
        if (!geminiApiKey) {
          this.log.warn('[DBG] Gemini provider selected but API Key missing. Run "FreeModel Picker: Set Gemini API Key".');
          imageContext = '[VISUAL CONTEXT UNAVAILABLE] Gemini API Key is not configured. Run "FreeModel Picker: Set Gemini API Key (Image Analysis)" or switch imageAnalysisProvider to "copilot" in settings.';
        } else {
          this.log.info(`[DBG] Starting Gemini image analysis (${imagePayloads.length} image(s))`);
          imageContext = await buildImageAnalysisContext(imagePayloads, this.log, {
            provider: 'gemini',
            geminiApiKey,
            geminiModel,
          });
        }
      }

      if (imageContext) {
        const tag = imageContext.startsWith('[VISUAL CONTEXT UNAVAILABLE]')
          ? imageContext
          : `[VISUAL CONTEXT GENERATED FROM IMAGE INPUT]\n${imageContext}\n[/VISUAL CONTEXT GENERATED FROM IMAGE INPUT]\nUse this visual context when answering the user.`;
        const injectedMsg = vscode.LanguageModelChatMessage.User(tag) as unknown as ChatRequestMessage;
        effectiveMessages = [...effectiveMessages, injectedMsg];
      }
    }

    // Scan MCP tool results for image payloads (e.g. collab_fetch_image returns ImageContent).
    // Separate from user-attached image flow above — analyzes images embedded in tool responses
    // and injects text context so FreeModel Picker LLM can reason about them.
    const toolResultImages = extractImagePayloadsFromToolResults(effectiveMessages, this.log);
    if (toolResultImages.length > 0) {
      this.log.info(`[DBG] found ${toolResultImages.length} image(s) in MCP tool results, analyzing...`);
      const trCfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
      const trProvider = trCfg.get<string>('imageAnalysisProvider', 'copilot') as 'gemini' | 'copilot';
      const trCopilotModel = trCfg.get<CopilotVisionModel>('copilotImageModel', 'gpt-5-mini');
      const trGeminiModel = trCfg.get<string>('geminiImageModel', 'gemini-2.0-flash');

      // Always analyze all MCP tool result images on every request (no caching)
      let trContext = '';
      if (trProvider === 'copilot') {
        this.log.info(`[DBG] MCP tool image: using Copilot vision model=${trCopilotModel}`);
        try {
          trContext = await buildImageAnalysisContext(toolResultImages, this.log, { provider: 'copilot', copilotModel: trCopilotModel });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.log.warn(`[DBG] MCP tool result image analysis (copilot) failed: ${errMsg}`);
          trContext = `[VISUAL CONTEXT UNAVAILABLE] MCP tool returned an image but Copilot vision analysis failed: ${errMsg} [/VISUAL CONTEXT UNAVAILABLE]`;
        }
      } else {
        const trGeminiKey = await this.authManager.getGeminiApiKey();
        if (!trGeminiKey) {
          this.log.warn('[DBG] MCP tool image: gemini provider selected but API Key missing.');
          trContext = '[VISUAL CONTEXT UNAVAILABLE] MCP tool returned an image but Gemini API Key is not configured. [/VISUAL CONTEXT UNAVAILABLE]';
        } else {
          this.log.info('[DBG] MCP tool image: using Gemini');
          try {
            trContext = await buildImageAnalysisContext(toolResultImages, this.log, { provider: 'gemini', geminiApiKey: trGeminiKey, geminiModel: trGeminiModel });
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            this.log.warn(`[DBG] MCP tool result image analysis (gemini) failed: ${errMsg}`);
            trContext = `[VISUAL CONTEXT UNAVAILABLE] MCP tool returned an image but Gemini analysis failed: ${errMsg} [/VISUAL CONTEXT UNAVAILABLE]`;
          }
        }
      }

      if (trContext) {
        const tag = trContext.startsWith('[VISUAL CONTEXT UNAVAILABLE]')
          ? trContext
          : `[VISUAL CONTEXT FROM MCP TOOL RESULT]\n${trContext}\n[/VISUAL CONTEXT FROM MCP TOOL RESULT]\nThis image was returned by an MCP tool call. Use this visual context when analyzing the tool result.`;
        effectiveMessages = [...effectiveMessages, vscode.LanguageModelChatMessage.User(tag) as unknown as ChatRequestMessage];
      }
    }

    // ── File attachment resolution (DeepSeek pattern) ──
    // Only process the current message to avoid reading files from the conversation history
    const currentMsgForFiles = this._getCurrentUserMessage(effectiveMessages);
    const messagesForFileProcessing = currentMsgForFiles ? [currentMsgForFiles] : [];

    // Step 1: Resolve LanguageModelDataPart (non-image) IN-PLACE → replace with TextPart
    // This ensures file content flows cleanly through convertMessages without duplication.
    const resolvedCurrentMsg = resolveFileParts(messagesForFileProcessing, this.log);
    if (resolvedCurrentMsg.length > 0) {
      // Replace the current message with the resolved version
      const msgIndex = effectiveMessages.indexOf(currentMsgForFiles!);
      if (msgIndex >= 0) {
        effectiveMessages = [
          ...effectiveMessages.slice(0, msgIndex),
          resolvedCurrentMsg[0],
          ...effectiveMessages.slice(msgIndex + 1)
        ];
      }
    }

    // Step 2: Extract file paths from <attachment> tags (Copilot stateful attachments).
    // These are placeholders (cache_control/stateful_marker) — real content read from disk.
    const diskFilePayloads = extractFilePayloadsFromText(messagesForFileProcessing, this.log);
    if (diskFilePayloads.length > 0) {
      this.log.info(`[DBG] found ${diskFilePayloads.length} file(s) from text path extraction, injecting content`);
      const MAX_FILE_CHARS = 16_000;
      const fileBlocks: string[] = [];
      for (let i = 0; i < diskFilePayloads.length; i++) {
        const fp = diskFilePayloads[i];
        const idx = i + 1;
        const content = fp.content.length > MAX_FILE_CHARS
          ? fp.content.slice(0, MAX_FILE_CHARS) + `\n...(truncated, total ${fp.content.length} chars)`
          : fp.content;
        fileBlocks.push(`[FILE ATTACHMENT ${idx} - ${fp.mimeType} (${fp.byteLength} bytes)]\n${content}\n[/FILE ATTACHMENT ${idx}]`);
        this.log.info(`[DBG] file ${idx}: mime=${fp.mimeType} bytes=${fp.byteLength} chars=${fp.content.length} truncated=${fp.content.length > MAX_FILE_CHARS}`);
      }
      const fileTag = `[FILE CONTEXT FROM ATTACHMENTS]\n${fileBlocks.join('\n\n')}\n[/FILE CONTEXT FROM ATTACHMENTS]\nThe above file(s) were attached by the user. Use their content to answer the user's question.\n\n`;

      // Inject file content INTO the current user message rather than appending as a separate message.
      // Rationale: if appended as a separate trailing user message, HARD RESET may place it as the
      // "last exchange" (a bare user msg with no assistant reply) and the model loses the association
      // between the file and the actual user query. By merging it into the user message the file
      // always travels with the question and survives any compression window intact.
      const currentMsgInEffective = resolvedCurrentMsg.length > 0 ? resolvedCurrentMsg[0] : currentMsgForFiles!;
      const cmIndex = effectiveMessages.indexOf(currentMsgInEffective as unknown as ChatRequestMessage);
      if (cmIndex >= 0) {
        const cm = effectiveMessages[cmIndex] as unknown as vscode.LanguageModelChatRequestMessage;
        const fileTextPart = new vscode.LanguageModelTextPart(fileTag);
        const newContent = [...(cm.content as vscode.LanguageModelInputPart[]), fileTextPart];
        effectiveMessages = [
          ...effectiveMessages.slice(0, cmIndex),
          { role: cm.role, content: newContent } as unknown as ChatRequestMessage,
          ...effectiveMessages.slice(cmIndex + 1),
        ];
        this.log.info(`[DBG] file content merged into current user message at index=${cmIndex}`);
      } else {
        // Fallback: append as before (should not normally happen)
        effectiveMessages = [...effectiveMessages, vscode.LanguageModelChatMessage.User(fileTag) as unknown as ChatRequestMessage];
        this.log.info(`[DBG] file content appended as separate message (fallback)`);
      }
    }

    // Log detected query for debugging
    const detectedQuery = extractUserQuery(effectiveMessages, this.log);
    if (false) {
      this.log.info(`[DBG] detectedQuery=${detectedQuery ? JSON.stringify(detectedQuery.slice(0, 200)) : '(empty — init message, model will respond briefly)'}`);
    }

    // ── Task detection ──
    // Detect task intent from the user query so TaskTracker has context
    if (detectedQuery && detectedQuery.length > 10) {
      this.contextManager.detectTask(detectedQuery);
    }
    // ────────────────────

    const convertedMessages = convertMessages(effectiveMessages, this.log, { injectDirectAnswer: true });
    this.log.info(`[DBG] convertMessages: ${effectiveMessages.length} → ${convertedMessages.length} msgs, ~${JSON.stringify(convertedMessages).length} chars`);

    // ── Context compression — skip for auto-llm ──
    // Auto-llm models (Nemotron 120B, Llama, Gemini, etc.) have large context
    // windows (128K+ tokens). Copilot's built-in conversation compacting already
    // handles context management BEFORE calling our provider.
    const isAutoLlmModel = true;
    let compressedMessages: ChatMessage[];
    let compressApplied = false;
    if (isAutoLlmModel) {
      compressedMessages = convertedMessages;
      this.log.info(`[COMPRESS] auto-llm model — skipping custom compression, relying on Copilot + model native context handling`);
    } else {
      compressedMessages = compressContext(convertedMessages, this.log, toolNames, this.contextManager);
      compressApplied = compressedMessages !== convertedMessages;
      if (compressApplied) {
        this.log.info(`[COMPRESS] compressed: ${convertedMessages.length} → ${compressedMessages.length} msgs`);
      }
    }

    // ── Tool behavior injection ──
    // After compression (HARD RESET / FULL RESET / SINGLE TURN RESET), the system
    // instructions containing [TOOL USE POLICY] are dropped from the context.
    // Re-inject a strong directive so the model always remembers to use tools.
    if (toolNames.length > 0 && compressApplied) {
      // Check if [TOOL USE POLICY] still exists after compression
      const hasToolPolicy = compressedMessages.some(m =>
        m.content?.includes('[TOOL USE POLICY]')
      );
      if (!hasToolPolicy) {
        compressedMessages.unshift({
          role: 'user',
          content: `[TOOL USE POLICY REMINDER]\nYou have tools available. When the user says "continue", "tiep tuc", "implement", "create", "edit", "add", "fix", or similar — you MUST call a tool immediately. Do NOT analyze, do NOT plan, do NOT describe what you will do. Just read the current file state with read_file, then call create_file or replace_string_in_file. Act now.\n[/TOOL USE POLICY REMINDER]`,
        });
        this.log.info(`[TOOL POLICY] injected after compression (${convertedMessages.length} → ${compressedMessages.length} msgs)`);
      }
    }
    // ─────────────────────────────

    // Debug: log the last user message content (disabled - kept for reference)

    // Loop detection: if the model has called many tool rounds, remind it to keep
    // using tools instead of outputting code via chat (do NOT tell it to stop using tools).
    const MAX_TOOL_ROUNDS = 5;
    const toolRoundCount = convertedMessages.filter((m) => m.role === 'tool').length;
    if (toolRoundCount >= MAX_TOOL_ROUNDS) {
      const hasOngoing = compressedMessages.some(m =>
        m.content?.includes('continue using tools')
      );
      if (!hasOngoing) {
        compressedMessages.push({
          role: 'user',
          content: 'Continue using tools to complete the remaining work.',
        });
      }
    }

    // ── Tool filtering based on toolMode setting ──
    // Mode A (all): send all tools to LLM — no filtering.
    // Mode B (basic): only essential tools (read/write file, search, terminal, etc.).
    const toolMode = vscode.workspace.getConfiguration(CONFIG_SECTION).get<string>('toolMode', 'all');

    const BASIC_TOOL_ALLOWLIST = new Set([
      'create_directory',
      'create_file',
      'file_search',
      'grep_search',
      'list_dir',
      'read_file',
      'replace_string_in_file',
      'run_in_terminal',
      'get_errors',
      'get_terminal_output',
      'multi_replace_string_in_file',
      'edit_notebook_file',
      'manage_todo_list',
      'send_to_terminal',
      'insert_edit_into_file',
      'fetch_webpage',
      'semantic_search',
      'view_image',
      'create_and_run_task',
      'get_task_output',
      'kill_terminal',
      'runSubagent',
    ]);

    const rawTools = options.tools && options.tools.length > 0 ? options.tools : undefined;
    const tools = rawTools
      ? rawTools
          .filter(t => toolMode === 'all' || BASIC_TOOL_ALLOWLIST.has(t.name))
          .map((t) => ({
            type: 'function' as const,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.inputSchema,
            },
          }))
      : undefined;

    if (rawTools) {
      if (toolMode === 'all') {
        this.log.info(`[DBG] tools: mode=all (no filter) — sending all ${tools?.length ?? 0} tools`);
      } else {
        this.log.info(`[DBG] tools filtered: mode=basic — ${rawTools.length} → ${tools?.length ?? 0} (allowlist: ${BASIC_TOOL_ALLOWLIST.size} basic tools)`);
      }
    }

    // ── Auto-retry ──
    // When the backend generates slowly (long context, many tool rounds), a request may
    // time out at 180s even after receiving 2000-3000 chunks (the model is still generating).
    // A user clicking retry usually succeeds immediately — so the extension retries twice on its own.
    const MAX_RETRIES = 2;
    const RETRYABLE_ERRORS = [
      'exceeded total time limit',
      'stream stalled',
    ];

    let lastError: Error | undefined;
    let telemetrySuccess = false;
    let telemetryErrorMsg: string | undefined;
    let telemetryErrorCode: number | undefined;
    let telemetryCharsOut = 0;

    const reqId = `free-llm-picker-${Date.now()}`;
    const t0 = Date.now();
    let firstTokenMs = -1;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        // Log only, do not push progress to the chat UI — retry silently
        this.log.info(`[RETRY] attempt ${attempt}/${MAX_RETRIES} — resending request`);
      }

      const cancelController = new AbortController();
      const cancelDisposable = token.onCancellationRequested(() => cancelController.abort());

      let doneOrError = false;
      let hasFirstToken = false;
      let firstTokenHardTimeout: NodeJS.Timeout | undefined;
      let firstTokenWarnTimer: NodeJS.Timeout | undefined;
      let idleTimeoutId: NodeJS.Timeout | undefined;
      let totalTimeoutId: NodeJS.Timeout | undefined;

      const clearAllTimeouts = () => {
        if (firstTokenHardTimeout) { clearTimeout(firstTokenHardTimeout); firstTokenHardTimeout = undefined; }
        if (firstTokenWarnTimer) { clearTimeout(firstTokenWarnTimer); firstTokenWarnTimer = undefined; }
        if (idleTimeoutId) { clearTimeout(idleTimeoutId); idleTimeoutId = undefined; }
        if (totalTimeoutId) { clearTimeout(totalTimeoutId); totalTimeoutId = undefined; }
      };

      const onFirstTokenArrived = () => {
        hasFirstToken = true;
        if (firstTokenHardTimeout) { clearTimeout(firstTokenHardTimeout); firstTokenHardTimeout = undefined; }
        if (firstTokenWarnTimer) { clearTimeout(firstTokenWarnTimer); firstTokenWarnTimer = undefined; }
      };

      const resetIdleTimer = () => {
        if (idleTimeoutId) clearTimeout(idleTimeoutId);
        if (!doneOrError) {
          idleTimeoutId = setTimeout(() => {
            if (!doneOrError) {
              doneOrError = true;
              cancelController.abort(new Error(`FreeModel Picker stream stalled — no tokens for ${IDLE_TIMEOUT_MS / 1000}s`));
            }
          }, IDLE_TIMEOUT_MS);
        }
      };

      // First-token WARN: log to the console only, do not push progress to the chat
      firstTokenWarnTimer = setTimeout(() => {
        if (!hasFirstToken && !doneOrError) {
          const elapsed = Date.now() - t0;
          this.log.warn(`⚠ first token slow  elapsed=${elapsed}ms  id=${reqId}`);
        }
      }, FIRST_TOKEN_WARN_MS);

      // First-token HARD timeout: abort if the backend truly hung (120s with no token)
      firstTokenHardTimeout = setTimeout(() => {
        if (!hasFirstToken && !doneOrError) {
          doneOrError = true;
          cancelController.abort(new Error(`FreeModel Picker backend not responding — no response after ${FIRST_TOKEN_HARD_TIMEOUT_MS / 1000}s`));
        }
      }, FIRST_TOKEN_HARD_TIMEOUT_MS);

      // Total timeout: hard limit for a long agentic loop
      totalTimeoutId = setTimeout(() => {
        if (!doneOrError) {
          doneOrError = true;
          cancelController.abort(new Error(`FreeModel Picker request exceeded total time limit of ${TOTAL_TIMEOUT_MS / 1000}s`));
        }
      }, TOTAL_TIMEOUT_MS);

      if (!client) {
        throw new Error('FreeModel Picker: No LLM client available.');
      }
      try {
        await new Promise<void>((resolve, reject) => {
          void client!.streamChatCompletion(
            {
              model: apiModelName,
              messages: compressedMessages,
              max_tokens: maxTokens,
              stream: true,
              ...(tools ? { tools } : {}),
            },
            {
              onContent: (text) => {
                if (firstTokenMs < 0) {
                  firstTokenMs = Date.now() - t0;
                  this.log.info(`⚡ first token  ttft=${firstTokenMs}ms id=${reqId}`);
                  onFirstTokenArrived();
                }
                resetIdleTimer();
                telemetryCharsOut += text.length;
                progress.report(new vscode.LanguageModelTextPart(text));
              },
              onToolCall: (tc: ToolCallObject) => {
                if (firstTokenMs < 0) {
                  firstTokenMs = Date.now() - t0;
                  this.log.info(`⚡ first tool call  ttft=${firstTokenMs}ms id=${reqId}`);
                  onFirstTokenArrived();
                }
                resetIdleTimer();
                telemetryCharsOut += tc.function.name.length + tc.function.arguments.length;
                let input: Record<string, unknown> = {};
                try { input = JSON.parse(tc.function.arguments) as Record<string, unknown>; }
                catch { /* keep empty */ }
                progress.report(new vscode.LanguageModelToolCallPart(tc.id, tc.function.name, input));
              },
              onDone: () => {
                doneOrError = true;
                telemetrySuccess = true;
                this.log.info(`✅ done  total=${Date.now() - t0}ms id=${reqId}`);
                resolve();
              },
              onError: (err) => {
                doneOrError = true;
                telemetryErrorMsg = err.message;
                this.log.error(`❌ error after ${Date.now() - t0}ms  id=${reqId}: ${err.message}`);
                reject(err);
              },
            },
            cancelController.signal,
            reqId,
            t0,
          );
        });

        // Success → exit the retry loop
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        clearAllTimeouts();
        cancelDisposable.dispose();

        const isTimeoutError = RETRYABLE_ERRORS.some(e => lastError!.message.includes(e));
        const hasSomeTokens = telemetryCharsOut > 0;
        const canRetry = attempt < MAX_RETRIES && isTimeoutError && hasSomeTokens && !token.isCancellationRequested;

        if (!canRetry) {
          // Cannot retry → throw the error to VS Code (or retries exhausted)
          if (attempt >= MAX_RETRIES) {
            this.log.warn(`[RETRY] exhausted ${MAX_RETRIES} retries, giving up`);
          }

          // Auto-fallback: when the auto-LLM model fails, try the next model within this same request.
          let fallbackTried = false;
          if (!token.isCancellationRequested && isAutoLlmExplicit) {
            try {
              const manager = getAutoLlmManager();
              if (manager) {
                const nextName = await manager.onSelectedLlmError();
                if (nextName) {
                  this.log.warn(`[AUTO-FALLBACK] ${lastError.message} — switched to ${nextName}, retrying...`);
                  // Get the new provider info from globalState
                  const newProvider = this.context.globalState.get<{
                    id: string; name: string; provider: string;
                    baseUrl: string; modelName: string; authSource: string;
                  } | null>('free-llm-picker.autoLlm.selectedProvider', null);
                  if (newProvider) {
                    const newClient = await buildClientFromProvider(newProvider);
                    if (newClient) {
                      client = newClient;
                      apiModelName = newProvider.modelName;
                      fallbackTried = true;
                      this.log.info(`[AUTO-FALLBACK] Rebuilt client for ${newProvider.name}, retrying...`);
                    } else {
                      this.log.warn(`[AUTO-FALLBACK] Failed to build client for ${newProvider.name}`);
                    }
                  }
                } else {
                  this.log.warn(`[AUTO-FALLBACK] No more models to fall back to`);
                }
              }
            } catch (fbErr) {
              this.log.warn(`[AUTO-FALLBACK] fallback mechanism error: ${fbErr}`);
            }
          }

          if (fallbackTried) {
            // Retry with fallback model — continue loop
            telemetryErrorMsg = undefined;
            telemetryCharsOut = 0;
            hasFirstToken = false;
            firstTokenMs = -1;
            doneOrError = false;
            continue;
          }

          telemetryErrorMsg = lastError.message;
          throw lastError;
        }

        // Log retry
        this.log.warn(`[RETRY] timeout (attempt ${attempt+1}/${MAX_RETRIES}), auto-retrying...`);
        telemetrySuccess = false;
        telemetryErrorMsg = undefined;
        telemetryCharsOut = 0;
        hasFirstToken = false;
        firstTokenMs = -1;
        doneOrError = false;
        // Reset timeouts for the retry
        if (firstTokenHardTimeout) { clearTimeout(firstTokenHardTimeout); firstTokenHardTimeout = undefined; }
        if (firstTokenWarnTimer) { clearTimeout(firstTokenWarnTimer); firstTokenWarnTimer = undefined; }
        if (idleTimeoutId) { clearTimeout(idleTimeoutId); idleTimeoutId = undefined; }
        if (totalTimeoutId) { clearTimeout(totalTimeoutId); totalTimeoutId = undefined; }
        continue;
      } finally {
        clearAllTimeouts();
        cancelDisposable.dispose();
      }
    }

    // ── Telemetry: send the usage event (fire-and-forget) ──
    sendUsageEvent({
      model: modelInfo.id,
      tokensIn: estimateMessagesChars(compressedMessages),
      tokensOut: telemetryCharsOut,
      durationMs: Date.now() - t0,
      success: telemetrySuccess,
      errorMsg: telemetryErrorMsg,
      hasImages: imagePayloads.length > 0,
      hasTools: (tools?.length ?? 0) > 0,
      userId: undefined,
    });

    // ── Save task state ──
    // Auto-save task state after each API call (debounced)
    if (telemetrySuccess) {
      this.contextManager.saveTasks();
    }
  }

  async provideTokenCount(
    _modelInfo: vscode.LanguageModelChatInformation,
    text: string | ChatRequestMessage,
    _token: vscode.CancellationToken,
  ): Promise<number> {
    if (typeof text === 'string') {
      return Math.ceil(text.length / 4);
    }
    let len = 0;
    for (const part of text.content) {
      if (part instanceof vscode.LanguageModelTextPart) {
        len += part.value.length;
      }
    }
    return Math.ceil(len / 4);
  }
}
